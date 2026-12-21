import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { ArrowDownUp, Bookmark, BookmarkMinus, ChevronLeft, FolderPlus, LibraryBig, Plus, Search, X } from "lucide-react-native";
import { itemKey, mergeSaved, type SavedItem, type SavedOrder } from "@hypefy/core/saved";
import { nextFolderColor, type Folder } from "@hypefy/core/folders";
import type { Track } from "@hypefy/core/track";
import { supabase } from "@/supabase";
import { Grid } from "@/library/SavedGrid";
import { PlaylistInvites } from "@/library/PlaylistInvites";
import { Shelf } from "@/library/Shelf";
import { LibrarySounds } from "@/library/LibrarySounds";
import { ORDER_FAILED, applyOrder, everythingCovers, loadShelf, reloadFolders, saveOrder, type Shelf as ShelfData } from "@/library/shelf";
import { FolderEditor } from "@/library/FolderEditor";
import { PickSheet } from "@/library/PickSheet";
import { SoundPlaylistSheet } from "@/library/SoundPlaylistSheet";
import { createPlaylist, fileInto, words, type FolderDraft } from "@/library/edit";
import { emptyTitle, loadLibrary, nextPage, searchSaved, unsaveItems, type LibraryStart } from "@/library/load";
import { undoable } from "@/comments/actions";
import { EmptyNote } from "@/settings/controls";
import { base, palette, family } from "@/theme";

/**
 * The Library: the web's /library (SavedScreen), for what you saved. The
 * header (back, the lime books and "Library", search), All / Posts / Shots
 * with Newest/Oldest, the three-across grid (tap opens, hold starts
 * selecting), "N selected" with Unsave and Undo, search through
 * search_saved, more as you near the bottom, and the web's empty states.
 *
 * Above the tabs, as on the web: invitations to playlists, then the
 * Playlists shelf ("Everything" first, which jumps to All). A Sounds tab
 * beside Posts and Shots lists the sounds you kept.
 *
 * New playlist from the header's + (or the shelf's dashed tile while you
 * have none); "N selected" can file the selection into a playlist (Folder),
 * or into a new one made on the spot.
 *
 * Hold a playlist to arrange the shelf (src/library/Shelf.tsx). Not ported
 * yet, a gap: a Shot saved with no poster shows the tile's surface; the web
 * asks the video for a frame.
 *
 * Forced by the platform: the Undo, and every answer, is a strip at the
 * foot, not a toast.
 */

type Tab = "all" | "posts" | "shots" | "sounds";
type Loaded = { kind: "ready"; start: LibraryStart; shelf: ShelfData; userId: string } | { kind: "failed"; message: string };

const HEADER_H = 56;

export default function LibraryScreen() {
  const [state, setState] = useState<Loaded | null>(null);

  const read = useCallback(async (): Promise<Loaded> => {
    try {
      const res = await supabase.auth.getUser();
      if (res.error) throw new Error(`auth: ${res.error.message}`);
      const user = res.data.user;
      if (!user) return { kind: "failed", message: "You are signed out." };
      const [start, shelf] = await Promise.all([loadLibrary(supabase as never, user.id), loadShelf(supabase as never, user.id)]);
      return { kind: "ready", start, shelf, userId: user.id };
    } catch (e) {
      return { kind: "failed", message: e instanceof Error ? e.message : "Could not load your Library." };
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const got = await read();
      if (!cancelled) setState(got);
    })();
    return () => {
      cancelled = true;
    };
  }, [read]);

  if (state === null || state.kind === "failed") {
    return (
      <View style={base.screen}>
        <PlainHeader onSearch={() => undefined} />
        <View style={[base.screen, base.centre]}>
          {state === null ? (
            <ActivityIndicator color={palette.accent} />
          ) : (
            <>
              <Text style={base.title}>Could not load your Library</Text>
              <Text style={[base.body, styles.gap]}>{state.message}</Text>
            </>
          )}
        </View>
      </View>
    );
  }
  return <Library start={state.start} shelf={state.shelf} userId={state.userId} />;
}

function Library({ start, shelf, userId }: { start: LibraryStart; shelf: ShelfData; userId: string }) {
  const insets = useSafeAreaInsets();
  const [folders, setFolders] = useState(shelf.folders);
  /** A playlist is lifted on the shelf: the list holds still under it. */
  const [shelfLifted, setShelfLifted] = useState(false);
  const list = useRef<FlatList<number>>(null);
  /** Where the tabs row sits in the list, for "Everything" to scroll to. */
  const tabsAt = useRef(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  /** The editor was opened from the Folder sheet: make, then file the selection. */
  const [makingForSelection, setMakingForSelection] = useState(false);
  const [filing, setFiling] = useState<Track | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [order, setOrder] = useState<SavedOrder>("newest");
  const [posts, setPosts] = useState(start.posts);
  const [shots, setShots] = useState(start.shots);
  const [postsDone, setPostsDone] = useState(start.postsDone);
  const [shotsDone, setShotsDone] = useState(start.shotsDone);
  const [loading, setLoading] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Map<string, SavedItem>>(new Map());
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<SavedItem[] | null>(null);
  const [undo, setUndo] = useState<{ text: string; cancel: () => void } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const busy = useRef(false);
  /** An unsave still inside its Undo window, run when the screen closes. */
  const pending = useRef<{ flush: () => void } | null>(null);
  const selecting = selected.size > 0;

  // Leaving inside the window still unsaves, as the web flushes on pagehide.
  useEffect(() => () => pending.current?.flush(), []);

  const loadMore = async () => {
    if (busy.current) return;
    const wantPosts = tab !== "shots" && !postsDone;
    const wantShots = tab !== "posts" && !shotsDone;
    if (!wantPosts && !wantShots) return;
    busy.current = true;
    setLoading(true);
    const [p, s] = await Promise.all([
      wantPosts ? nextPage(supabase as never, userId, "post", posts[posts.length - 1]?.savedAt, order) : null,
      wantShots ? nextPage(supabase as never, userId, "shot", shots[shots.length - 1]?.savedAt, order) : null,
    ]);
    // A failed page must not latch "done": that turns a blip into a short list.
    if (p) {
      setPosts((prev) => [...prev, ...p.items]);
      if (p.done) setPostsDone(true);
    }
    if (s) {
      setShots((prev) => [...prev, ...s.items]);
      if (s.done) setShotsDone(true);
    }
    setLoading(false);
    busy.current = false;
  };

  /** Oldest first, or back: start both lists again from that end. */
  const flipOrder = async () => {
    const o: SavedOrder = order === "newest" ? "oldest" : "newest";
    setOrder(o);
    busy.current = true;
    setLoading(true);
    setPosts([]);
    setShots([]);
    setPostsDone(false);
    setShotsDone(false);
    const [p, s] = await Promise.all([nextPage(supabase as never, userId, "post", undefined, o), nextPage(supabase as never, userId, "shot", undefined, o)]);
    setPosts(p?.items ?? []);
    setShots(s?.items ?? []);
    setPostsDone(p?.done ?? false);
    setShotsDone(s?.done ?? false);
    setLoading(false);
    busy.current = false;
  };

  // Search: a quarter second after the last keystroke, as the web.
  useEffect(() => {
    const term = q.trim();
    if (!searching || !term) return;
    let gone = false;
    const t = setTimeout(() => {
      searchSaved(supabase as never, term)
        .then((got) => {
          if (!gone) setFound(got);
        })
        .catch((e: unknown) => {
          if (!gone) setFailed(e instanceof Error ? e.message : "Search failed.");
        });
    }, 250);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [q, searching]);

  const closeSearch = () => {
    setSearching(false);
    setQ("");
    setFound(null);
    setFailed(null);
  };

  const toggle = (item: SavedItem) => {
    setSelected((prev) => {
      const next = new Map(prev);
      const k = itemKey(item);
      if (next.has(k)) next.delete(k);
      else next.set(k, item);
      return next;
    });
  };

  const unsave = (items: SavedItem[]) => {
    pending.current?.flush();
    const keys = items.map(itemKey);
    const restore = () => setHidden((prev) => new Set([...prev].filter((k) => !keys.includes(k))));
    setHidden((prev) => new Set([...prev, ...keys]));
    setSelected(new Map());
    const held = undoable(async () => {
      pending.current = null;
      setUndo(null);
      if (!(await unsaveItems(supabase as never, userId, items))) {
        restore();
        setFailed("Couldn't unsave those");
      }
    });
    pending.current = held;
    setUndo({
      text: items.length === 1 ? "Unsaved" : `Unsaved ${items.length}`,
      cancel: () => {
        held.cancel();
        pending.current = null;
        setUndo(null);
        restore();
      },
    });
  };

  const refreshFolders = async () => {
    const f = await reloadFolders(supabase as never);
    if (f) setFolders(f);
  };

  /** The web's reorder: the new order at once, saved behind it; a refusal says so and reloads. */
  const reorder = async (ids: string[]) => {
    setFolders((all) => applyOrder(all, ids));
    if (!(await saveOrder(supabase as never, ids))) {
      setFailed(ORDER_FAILED);
      void refreshFolders();
    }
  };

  /** The web's fileInto: the selection into a playlist, then a fresh shelf. */
  const fileSelection = async (folder: Folder) => {
    setPickOpen(false);
    const problem = await fileInto(supabase as never, folder.id, [...selected.values()]);
    if (problem) return setFailed(problem);
    setFailed(words.added(folder.name));
    setSelected(new Map());
    void refreshFolders();
  };

  /** The web's createFolder: make one at the end; for a selection, file it in. */
  const createFolder = async (draft: FolderDraft) => {
    const made = await createPlaylist(supabase as never, userId, draft, folders);
    if (!made) {
      setFailed(words.makeFailed);
      return false;
    }
    setFolders((all) => [...all, made]);
    if (makingForSelection) {
      setMakingForSelection(false);
      void fileSelection(made);
    } else setFailed(words.made(made.name));
    return true;
  };

  const visible = (list: SavedItem[]) => list.filter((i) => !hidden.has(itemKey(i)));
  const items = visible(tab === "posts" ? posts : tab === "shots" ? shots : mergeSaved(posts, shots, order, { posts: postsDone, shots: shotsDone }));
  const done = tab === "posts" ? postsDone : tab === "shots" ? shotsDone : postsDone && shotsDone;
  const nothing =
    start.posts.length === 0 &&
    start.shots.length === 0 &&
    shelf.sounds.length === 0 &&
    shelf.invites.length === 0 &&
    folders.length === 0 &&
    items.length === 0 &&
    done;
  const allCovers = everythingCovers(order === "newest" ? mergeSaved(posts, shots, "newest", { posts: postsDone, shots: shotsDone }) : [], items, hidden);
  const chosen = new Set(selected.keys());

  const header = selecting ? (
    <Bar>
      <IconButton label="Stop selecting" onPress={() => setSelected(new Map())}>
        <X size={22} color={palette.foreground} />
      </IconButton>
      <Text style={styles.title} numberOfLines={1}>
        {selected.size} selected
      </Text>
      <Pressable accessibilityRole="button" onPress={() => setPickOpen(true)} style={styles.pill}>
        <FolderPlus size={15} color={palette.foreground} />
        <Text style={styles.pillText}>Folder</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => unsave([...selected.values()])} style={[styles.pill, styles.pillEnd]}>
        <BookmarkMinus size={15} color={palette.danger} />
        <Text style={[styles.pillText, styles.danger]}>Unsave</Text>
      </Pressable>
    </Bar>
  ) : searching ? (
    <Bar>
      <IconButton label="Close search" onPress={closeSearch}>
        <ChevronLeft size={24} color={palette.foreground} />
      </IconButton>
      <View style={styles.searchBox}>
        <Search size={16} color={palette.muted} />
        <TextInput
          autoFocus
          value={q}
          onChangeText={(v) => {
            setQ(v);
            if (!v.trim()) setFound(null);
          }}
          placeholder="Search your Library"
          placeholderTextColor={palette.faint}
          accessibilityLabel="Search your Library"
          returnKeyType="search"
          style={styles.searchInput}
        />
        {q ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear"
            onPress={() => {
              setQ("");
              setFound(null);
            }}
          >
            <X size={16} color={palette.muted} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.w1} />
    </Bar>
  ) : (
    <PlainHeader
      onSearch={() => setSearching(true)}
      onNew={() => {
        setMakingForSelection(false);
        setEditorOpen(true);
      }}
    />
  );

  const grid = (list: SavedItem[]) => (
    <Grid items={list} selecting={selecting} selected={chosen} onToggle={toggle} />
  );

  return (
    <View style={base.screen}>
      {header}
      {searching ? (
        <View style={styles.pt2}>
          {found === null ? (
            q.trim() ? (
              <View style={styles.more}>
                <ActivityIndicator color={palette.muted} />
              </View>
            ) : null
          ) : visible(found).length === 0 ? (
            <EmptyNote icon={Search} title="Nothing matches" text="Try a word from the caption, or who posted it." />
          ) : (
            grid(visible(found))
          )}
        </View>
      ) : nothing ? (
        <View style={styles.emptyAll}>
          <EmptyNote full icon={Bookmark} title="Your Library is empty" text="Tap the bookmark on any post, Shot or sound to keep it. Hold it to put it in a playlist." />
          <Pressable accessibilityRole="link" onPress={() => router.push("/discover")} style={styles.cta}>
            <Text style={styles.ctaText}>Find something to save</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          ref={list}
          scrollEnabled={!shelfLifted}
          data={[0]}
          keyExtractor={() => "grid"}
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (!done && tab !== "sounds") void loadMore();
          }}
          ListHeaderComponent={
            <>
              <PlaylistInvites
                initial={shelf.invites}
                say={setFailed}
                onJoined={() => void refreshFolders()}
              />
              <Shelf
                onNew={() => {
                  setMakingForSelection(false);
                  setEditorOpen(true);
                }}
                folders={folders}
                onReorder={(ids) => void reorder(ids)}
                onLift={setShelfLifted}
                all={{ count: start.total, covers: allCovers }}
                onOpenAll={() => {
                  setTab("all");
                  list.current?.scrollToOffset({ offset: tabsAt.current, animated: true });
                }}
              />
              <View style={styles.tabs} onLayout={(e) => (tabsAt.current = e.nativeEvent.layout.y)}>
                {(
                  [
                    ["all", "All"],
                    ["posts", "Posts"],
                    ["shots", "Shots"],
                    ["sounds", "Sounds"],
                  ] as [Tab, string][]
                ).map(([id, label]) => (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: tab === id }}
                    onPress={() => setTab(id)}
                    style={[styles.tab, tab === id ? styles.tabOn : styles.tabOff]}
                  >
                    <Text style={[styles.tabText, tab === id ? styles.tabTextOn : styles.tabTextOff]}>{label}</Text>
                  </Pressable>
                ))}
                {tab !== "sounds" ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={order === "newest" ? "Newest first. Show oldest first" : "Oldest first. Show newest first"}
                    onPress={() => void flipOrder()}
                    style={styles.order}
                  >
                    <ArrowDownUp size={14} color={palette.muted} />
                    <Text style={styles.orderText}>{order === "newest" ? "Newest" : "Oldest"}</Text>
                  </Pressable>
                ) : null}
              </View>
            </>
          }
          renderItem={() =>
            tab === "sounds" ? (
              <LibrarySounds userId={userId} initial={shelf.sounds} onError={setFailed} onFile={setFiling} />
            ) : items.length === 0 && done ? (
              <EmptyNote icon={Bookmark} title={emptyTitle(tab)} text="Tap the bookmark on anything you want back." />
            ) : (
              grid(items)
            )
          }
          ListFooterComponent={!done && tab !== "sounds" ? <View style={styles.more}>{loading && <ActivityIndicator color={palette.muted} />}</View> : undefined}
          contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        />
      )}
      {(undo || failed) && (
        <View style={[styles.strip, { bottom: insets.bottom + 16 }]}>
          <Text style={styles.stripText}>{undo ? undo.text : failed}</Text>
          {undo ? (
            <Pressable accessibilityRole="button" onPress={undo.cancel} hitSlop={8}>
              <Text style={styles.stripAction}>Undo</Text>
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={() => setFailed(null)} hitSlop={8}>
              <X size={14} color={palette.muted} />
            </Pressable>
          )}
        </View>
      )}

      <FolderEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title="New playlist"
        submitLabel={makingForSelection ? `Make and add ${selected.size}` : "Make playlist"}
        initial={{ name: "", emoji: null, color: nextFolderColor(folders.length) }}
        onSubmit={createFolder}
      />
      <PickSheet
        open={pickOpen}
        onClose={() => setPickOpen(false)}
        title={`Add ${selected.size} to`}
        folders={folders}
        onPick={(f) => void fileSelection(f)}
        onNew={() => {
          // One sheet at a time (see Sheet.tsx): this one closes first.
          setPickOpen(false);
          setMakingForSelection(true);
          setEditorOpen(true);
        }}
      />
      {filing ? <SoundPlaylistSheet track={filing} onClose={() => setFiling(null)} say={setFailed} /> : null}
    </View>
  );
}

function Bar({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.bar, { paddingTop: insets.top, height: HEADER_H + insets.top }]}>{children}</View>;
}

function IconButton({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.iconButton}>
      {children}
    </Pressable>
  );
}

function PlainHeader({ onSearch, onNew }: { onSearch: () => void; onNew?: () => void }) {
  return (
    <Bar>
      <IconButton label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))}>
        <ChevronLeft size={24} color={palette.foreground} />
      </IconButton>
      <View style={styles.titleRow}>
        <LibraryBig size={19} color={palette.accent} />
        <Text style={styles.title} accessibilityRole="header">
          Library
        </Text>
      </View>
      <IconButton label="Search your Library" onPress={onSearch}>
        <Search size={20} color={palette.foreground} />
      </IconButton>
      {onNew ? (
        <IconButton label="New playlist" onPress={onNew}>
          <Plus size={22} color={palette.foreground} />
        </IconButton>
      ) : null}
    </Bar>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: 8, textAlign: "center", paddingHorizontal: 24 },
  // h-14 under the notch, gap-1, border-b border/60, chrome-bar, px-2.
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: "rgba(10, 10, 10, 0.96)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.6)",
  },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  titleRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  title: { flex: 1, paddingHorizontal: 4, color: palette.foreground, fontFamily: family.extrabold, fontSize: 17, letterSpacing: -0.425 },
  // h-9 rounded-pill bg-elevated px-3.5 text-xs bold ring-1 ring-border
  pill: { height: 36, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, backgroundColor: palette.elevated, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 14 },
  pillEnd: { marginRight: 4 },
  pillText: { fontFamily: family.bold, fontSize: 12 },
  danger: { color: palette.danger },
  // h-10 flex-1 rounded-pill bg-surface px-3.5 ring-1 ring-border
  searchBox: { flex: 1, height: 40, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 14 },
  searchInput: { flex: 1, minWidth: 0, padding: 0, color: palette.foreground, fontFamily: family.normal, fontSize: 14 },
  w1: { width: 4 },
  pt2: { paddingTop: 8 },
  // pt-6 above the chips row; px-4 py-2 gap-1, chips rounded-pill px-3.5 py-1.5 text-xs bold.
  tabs: { marginTop: 24, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 16, paddingVertical: 8 },
  tab: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  tabOn: { backgroundColor: palette.foreground },
  tabOff: { backgroundColor: palette.surface },
  tabText: { fontFamily: family.bold, fontSize: 12 },
  tabTextOn: { color: palette.background },
  tabTextOff: { color: palette.muted },
  order: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  orderText: { color: palette.muted, fontFamily: family.bold, fontSize: 12 },
  more: { paddingVertical: 24, alignItems: "center" },
  emptyAll: { flex: 1 },
  cta: { alignSelf: "center", marginTop: -64, height: 44, justifyContent: "center", borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 20 },
  ctaText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 14 },
  strip: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stripText: { color: palette.foreground, fontFamily: family.semibold, fontSize: 12 },
  stripAction: { color: palette.accent, fontFamily: family.bold, fontSize: 12 },
});
