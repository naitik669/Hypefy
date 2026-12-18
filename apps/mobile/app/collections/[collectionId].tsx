import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { ChevronLeft, FolderInput, FolderMinus, FolderOpen, ImageIcon, Pause, Pencil, Play, Plus, X } from "lucide-react-native";
import { folderPaint, nextFolderColor, type Folder } from "@hypefy/core/folders";
import { itemKey, type SavedItem } from "@hypefy/core/saved";
import { loadPlaylistSounds, nextInQueue, removePlaylistSound, type PlaylistSound } from "@hypefy/core/playlists";
import type { Track } from "@hypefy/core/track";
import { supabase } from "@/supabase";
import { preview, usePlayingTrackId } from "@/music/preview";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { FolderArt } from "@/library/FolderArt";
import { Grid } from "@/library/SavedGrid";
import { FolderEditor } from "@/library/FolderEditor";
import { PickSheet } from "@/library/PickSheet";
import { AddPicker } from "@/library/AddPicker";
import { PlaylistPeople } from "@/library/PlaylistPeople";
import { reloadFolders } from "@/library/shelf";
import { createPlaylist, deletePlaylist, fileInto, savePlaylist, setCover, takeOut, words, type FolderDraft } from "@/library/edit";
import { undoable } from "@/comments/actions";
import { SoundRow } from "@/library/SoundRow";
import { PLAYLIST_EMPTY, countLine, loadPlaylist, type PlaylistDb, type PlaylistPage } from "@/library/playlist";
import { base, palette, family } from "@/theme";

/**
 * One playlist: the web's /collections/[collectionId] (FolderScreen) — its
 * tile large, lit from above in its own colour, its name and count, its
 * sounds with "Play sounds" (one after another, stopping at the end), then
 * everything in it, newest in first. Tap a thing to open it.
 *
 * Add fills it from what you saved; Edit (or the pencil) changes its name,
 * emoji and colour, or deletes it (its owner only; what was in it stays
 * saved). Hold anything to select: one picture can be made the cover, and
 * any number moved to another playlist or taken out (with Undo).
 *
 * Under its name, who it is shared with: the owner invites and removes, a
 * member can leave (PlaylistPeople).
 *
 * Forced by the platform: the delete confirmation is the system's Alert,
 * and answers and Undo are a strip at the foot, not toasts.
 *
 * Forced by the platform: the light from above is an SVG radial in the
 * playlist's colour, where the web masks the tile's own CSS gradient.
 */
const db = supabase as unknown as PlaylistDb;

export default function PlaylistScreen() {
  const { collectionId } = useLocalSearchParams<{ collectionId: string }>();
  const [page, setPage] = useState<PlaylistPage | "loading" | "failed">("loading");
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([supabase.auth.getUser(), loadPlaylist(db, String(collectionId))])
      .then(([me, p]) => {
        if (cancelled) return;
        if (me.error || !me.data.user) {
          router.replace("/");
          return;
        }
        setUserId(me.data.user.id);
        // Invited but not answered: back to the Library, where it is answered.
        if (p.kind === "not-member") router.replace("/library");
        else setPage(p);
      })
      .catch(() => {
        if (!cancelled) setPage("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [collectionId]);

  if (page === "loading" || page === "failed" || page.kind !== "ready" || !userId) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Playlist" />
        {page === "loading" || (page !== "failed" && page.kind === "not-member") ? (
          <View style={base.centre}>
            <ActivityIndicator color={palette.muted} />
          </View>
        ) : page === "failed" ? (
          <EmptyNote icon={FolderOpen} title="Couldn't load that playlist" text="Check your connection and try again." />
        ) : (
          <EmptyNote icon={FolderOpen} title="This playlist is gone" text="It was deleted, or it isn't shared with you." />
        )}
      </View>
    );
  }
  return <Playlist page={page} userId={userId} />;
}

function Playlist({ page, userId }: { page: Extract<PlaylistPage, { kind: "ready" }>; userId: string }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { role } = page;
  const owner = role === "owner";
  const [folder, setFolder] = useState(page.folder);
  const [items, setItems] = useState(page.items);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Map<string, SavedItem>>(new Map());
  const [soundCount, setSoundCount] = useState(0);
  const [notice, say] = useNotice();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState(false);
  const [making, setMaking] = useState(false);
  const [others, setOthers] = useState<Folder[]>([]);
  const [undo, setUndo] = useState<{ text: string; cancel: () => void } | null>(null);
  /** A take-out still inside its Undo window, run when the screen closes. */
  const pending = useRef<{ flush: () => void } | null>(null);
  useEffect(() => () => pending.current?.flush(), []);

  const selecting = selected.size > 0;
  const shown = items.filter((i) => !hidden.has(itemKey(i)));
  const paint = folderPaint(folder.color, folder.id);
  const art = { ...folder, covers: shown.slice(0, 4).map((i) => ({ kind: i.kind, thumb: i.thumb, video: i.video })) };
  const hero = Math.min(width * 0.46, 210);
  const total = shown.length + soundCount;
  const only = selected.size === 1 ? [...selected.values()][0] : null;
  const isCover = !!only?.thumb && only.thumb === folder.coverUrl;

  const reload = async () => {
    const got = await loadPlaylist(db, folder.id).catch(() => null);
    if (got?.kind === "ready") setItems(got.items);
  };

  const toggle = (item: SavedItem) =>
    setSelected((prev) => {
      const next = new Map(prev);
      const k = itemKey(item);
      if (next.has(k)) next.delete(k);
      else next.set(k, item);
      return next;
    });

  const save = async (draft: FolderDraft) => {
    const problem = await savePlaylist(db as never, folder.id, draft);
    if (problem) {
      say(problem, "error");
      return false;
    }
    setFolder({ ...folder, ...draft });
    return true;
  };

  const confirmDelete = () => {
    setEditing(false);
    Alert.alert(words.deleteTitle(folder.name), words.deleteBody, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void deletePlaylist(db as never, folder.id).then((problem) => {
            if (problem) say(problem, "error");
            else router.replace("/library");
          }),
      },
    ]);
  };

  const cover = async () => {
    if (!only?.thumb) return;
    const next = isCover ? null : only.thumb;
    const problem = await setCover(db as never, folder.id, next);
    if (problem) return say(problem, "error");
    setFolder({ ...folder, coverUrl: next });
    setSelected(new Map());
    say(words.cover(next !== null));
  };

  const takeOutSelected = () => {
    pending.current?.flush();
    const list = [...selected.values()];
    const keys = list.map(itemKey);
    const unhide = () => setHidden((prev) => new Set([...prev].filter((k) => !keys.includes(k))));
    setHidden((prev) => new Set([...prev, ...keys]));
    setSelected(new Map());
    const held = undoable(async () => {
      pending.current = null;
      setUndo(null);
      const problem = await takeOut(db as never, folder.id, list);
      if (problem) {
        unhide();
        say(problem, "error");
        return;
      }
      setItems((all) => all.filter((i) => !keys.includes(itemKey(i))));
      unhide();
    });
    pending.current = held;
    setUndo({
      text: words.takenOut(list.length),
      cancel: () => {
        held.cancel();
        pending.current = null;
        setUndo(null);
        unhide();
      },
    });
  };

  const openMove = async () => {
    setOthers((await reloadFolders(db as never)) ?? []);
    setMoving(true);
  };

  const moveTo = async (target: Folder) => {
    setMoving(false);
    const list = [...selected.values()];
    const problem = await fileInto(db as never, target.id, list, folder.id);
    if (problem) return say(problem, "error");
    const keys = new Set(list.map(itemKey));
    setItems((all) => all.filter((i) => !keys.has(itemKey(i))));
    setSelected(new Map());
    say(words.moved(target.name));
  };

  const makeAndMove = async (draft: FolderDraft) => {
    const made = await createPlaylist(db as never, userId, draft, others);
    if (!made) {
      say(words.makeFailed, "error");
      return false;
    }
    void moveTo(made);
    return true;
  };

  return (
    <View style={base.screen}>
      {/* Light from above, in the playlist's colour: radial 75% x 70% at the top centre, h-[420px], opacity 60. */}
      <Svg width={width} height={420} style={styles.glow} pointerEvents="none">
        <Defs>
          <RadialGradient id="glow" cx={width / 2} cy={0} fx={width / 2} fy={0} rx={width * 0.75} ry={420 * 0.7} gradientUnits="userSpaceOnUse">
            <Stop offset={0.1} stopColor={`hsl(${paint.from.h}, ${paint.from.s}%, ${paint.from.l}%)`} stopOpacity={1} />
            <Stop offset={0.72} stopColor={`hsl(${paint.to.h}, ${paint.to.s}%, ${paint.to.l}%)`} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={420} fill="url(#glow)" />
      </Svg>

      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 56, paddingBottom: insets.bottom + 40 }}>
        <View style={styles.hero}>
          <FolderArt folder={art} size={hero} variant="hero" />
          <View style={styles.nameRow}>
            {folder.emoji ? <Text style={styles.name}>{folder.emoji}</Text> : null}
            <Text style={[styles.name, styles.shrink]}>{folder.name}</Text>
          </View>
          <Text style={styles.count}>{countLine(total, owner, folder.ownerUsername)}</Text>
          <PlaylistPeople playlistId={folder.id} playlistName={folder.name} role={role} userId={userId} onLeft={() => router.replace("/library")} say={say} />
          <View style={styles.buttons}>
            <Pressable accessibilityRole="button" onPress={() => setAdding(true)} style={styles.add}>
              <Plus size={17} strokeWidth={2.6} color={palette.accentInk} />
              <Text style={styles.addText}>Add</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setEditing(true)} style={styles.edit}>
              <Text style={styles.editText}>Edit</Text>
            </Pressable>
          </View>
        </View>

        <PlaylistSounds playlistId={folder.id} onCount={setSoundCount} say={say} />

        {shown.length === 0 && soundCount === 0 ? (
          <EmptyNote icon={Plus} title={PLAYLIST_EMPTY.title} text={PLAYLIST_EMPTY.text} />
        ) : shown.length === 0 ? null : (
          <Grid items={shown} selecting={selecting} selected={new Set(selected.keys())} onToggle={toggle} />
        )}
      </ScrollView>

      {selecting ? (
        <View style={[styles.header, styles.bar, { paddingTop: insets.top, height: insets.top + 56 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Stop selecting" onPress={() => setSelected(new Map())} style={styles.icon}>
            <X size={22} color={palette.foreground} />
          </Pressable>
          <Text style={styles.selTitle} numberOfLines={1}>
            {selected.size} selected
          </Text>
          {/* Makes the one picture chosen the cover; pressed when it already is, and pressing it then goes back to the newest. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isCover ? "Stop using as cover" : "Use as cover"}
            accessibilityState={{ selected: isCover, disabled: !only?.thumb }}
            disabled={!only?.thumb}
            onPress={() => void cover()}
            style={[styles.pill, isCover && styles.pillOn, !only?.thumb && styles.faded]}
          >
            <ImageIcon size={15} color={isCover ? palette.accent : palette.foreground} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void openMove()} style={styles.pill}>
            <FolderInput size={15} color={palette.foreground} />
            <Text style={styles.pillText}>Move</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Take out of playlist" onPress={takeOutSelected} style={[styles.pill, styles.pillEnd]}>
            <FolderMinus size={15} color={palette.danger} />
          </Pressable>
        </View>
      ) : (
        // No bar: the buttons float on the playlist's light, with their own backing.
        <View style={[styles.header, { paddingTop: insets.top, height: insets.top + 56 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/library"))}
            style={styles.back}
          >
            <ChevronLeft size={24} color={palette.foreground} />
          </Pressable>
          <View style={styles.flex} />
          <Pressable accessibilityRole="button" accessibilityLabel="Edit playlist" onPress={() => setEditing(true)} style={styles.back}>
            <Pencil size={18} color={palette.foreground} />
          </Pressable>
        </View>
      )}

      {undo ? (
        <View style={[styles.strip, { bottom: insets.bottom + 16 }]}>
          <Text style={styles.stripText}>{undo.text}</Text>
          <Pressable accessibilityRole="button" onPress={undo.cancel} hitSlop={8}>
            <Text style={styles.stripAction}>Undo</Text>
          </Pressable>
        </View>
      ) : (
        <NoticeStrip text={notice} bottom={insets.bottom + 16} />
      )}

      <FolderEditor
        open={editing}
        onClose={() => setEditing(false)}
        title="Edit playlist"
        submitLabel="Save"
        initial={{ name: folder.name, emoji: folder.emoji, color: folder.color }}
        preview={art}
        onSubmit={save}
        // Only its owner can delete a playlist; a member leaves it instead.
        onDelete={owner ? confirmDelete : undefined}
      />
      {adding ? (
        <AddPicker
          folderId={folder.id}
          folderName={folder.name}
          userId={userId}
          inFolder={new Set(shown.map(itemKey))}
          say={(t) => say(t, "error")}
          onClose={(changed) => {
            setAdding(false);
            if (changed) void reload();
          }}
        />
      ) : null}
      <PickSheet
        open={moving}
        onClose={() => setMoving(false)}
        title={`Move ${selected.size} to`}
        folders={others}
        exclude={folder.id}
        onPick={(f) => void moveTo(f)}
        onNew={() => {
          // One sheet at a time (see Sheet.tsx): this one closes first.
          setMoving(false);
          setMaking(true);
        }}
      />
      <FolderEditor
        open={making}
        onClose={() => setMaking(false)}
        title="New playlist"
        submitLabel={`Make and move ${selected.size}`}
        initial={{ name: "", emoji: null, color: nextFolderColor(others.length) }}
        onSubmit={makeAndMove}
      />
    </View>
  );
}

/** The web's PlaylistSounds: the sounds, and "Play sounds" through them, stopping at the end. */
function PlaylistSounds({ playlistId, onCount, say }: { playlistId: string; onCount: (n: number) => void; say: (t: string, tone?: "error") => void }) {
  const [sounds, setSounds] = useState<PlaylistSound[] | null>(null);
  const playingId = usePlayingTrackId();
  /** Playing through: the sound the queue last started. Null when it is not. */
  const [queued, setQueued] = useState<string | null>(null);
  const heard = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    void loadPlaylistSounds(supabase as never, playlistId).then((s) => {
      if (!live) return;
      setSounds(s);
      onCount(s.length);
    });
    return () => {
      live = false;
      preview.stop();
    };
    // onCount is the parent's setter; it does not change what is loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playlistId]);

  const tracks = (sounds ?? []).map((s) => s.track);
  const ids = tracks.map((t) => t.id);

  const start = (track: Track) => {
    heard.current = track.id;
    setQueued(track.id);
    preview.ensurePlaying(track, { restart: true });
  };

  // One has stopped. If the queue was on it and it was heard playing, the
  // next one starts; at the end the queue is over.
  useEffect(() => {
    if (!queued) return;
    if (playingId === queued) {
      heard.current = queued;
      return;
    }
    if (playingId !== null || heard.current !== queued) return;
    const nextId = nextInQueue(ids, queued);
    const next = tracks.find((t) => t.id === nextId);
    const t = setTimeout(() => {
      if (next) start(next);
      else setQueued(null);
    }, 0);
    return () => clearTimeout(t);
    // `ids`/`tracks` are rebuilt every render from `sounds`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingId, queued, sounds]);

  const remove = async (track: Track) => {
    const before = sounds;
    setSounds((s) => (s ?? []).filter((x) => x.track.id !== track.id));
    if (!(await removePlaylistSound(supabase as never, playlistId, track.id))) {
      setSounds(before);
      say("Couldn't take that out", "error");
      return;
    }
    onCount((before?.length ?? 1) - 1);
  };

  if (!sounds || sounds.length === 0) return null;
  const through = queued !== null;

  return (
    <View style={styles.sounds}>
      <View style={styles.soundsHead}>
        <Text style={styles.kicker}>SOUNDS</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: through }}
          onPress={() => {
            if (through) {
              setQueued(null);
              preview.stop();
            } else if (tracks[0]) start(tracks[0]);
          }}
          style={styles.playAll}
        >
          {through ? <Pause size={13} color={palette.accentInk} fill={palette.accentInk} /> : <Play size={13} color={palette.accentInk} fill={palette.accentInk} />}
          <Text style={styles.playAllText}>{through ? "Stop" : "Play sounds"}</Text>
        </Pressable>
      </View>
      {tracks.map((t) => (
        <SoundRow
          key={t.id}
          track={t}
          // Started by hand mid-queue: carry on from here.
          onPlay={(track) => {
            if (through) {
              heard.current = null;
              setQueued(track.id);
            }
          }}
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Take ${t.title} out of this playlist`}
              onPress={() => void remove(t)}
              style={styles.x}
            >
              <X size={16} color={palette.faint} />
            </Pressable>
          }
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { position: "absolute", top: 0, left: 0, opacity: 0.6 },
  header: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: 8 },
  // h-10 w-10 rounded-full bg-black/25
  back: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0, 0, 0, 0.25)" },
  // flex-col items-center px-6 pb-6 pt-2 text-center
  hero: { alignItems: "center", paddingHorizontal: 24, paddingBottom: 24, paddingTop: 8 },
  // mt-5 text-[26px] extrabold leading-tight tracking-[-0.02em]
  nameRow: { marginTop: 20, flexDirection: "row", alignItems: "center", gap: 8, maxWidth: "100%" },
  name: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 26, lineHeight: 32, letterSpacing: -0.52, textAlign: "center" },
  shrink: { flexShrink: 1 },
  // mt-1 text-sm tabular-nums text-muted
  count: { marginTop: 4, color: palette.muted, fontFamily: family.normal, fontSize: 14, fontVariant: ["tabular-nums"] },
  sounds: { paddingBottom: 16 },
  soundsHead: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 4 },
  // text-xs bold uppercase tracking-widest text-faint
  kicker: { flex: 1, color: palette.faint, fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2 },
  // h-8 rounded-pill bg-accent px-3.5 text-xs extrabold text-accent-ink
  playAll: { height: 32, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 14 },
  playAllText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 12 },
  x: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1 },
  // mt-4 flex gap-2
  buttons: { marginTop: 16, flexDirection: "row", gap: 8 },
  // h-10 rounded-pill bg-accent px-5 text-sm extrabold
  add: { height: 40, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 20 },
  addText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 14 },
  // h-10 rounded-pill bg-elevated px-5 text-sm bold ring-1 ring-border
  edit: { height: 40, justifyContent: "center", borderRadius: 999, backgroundColor: palette.elevated, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 20 },
  editText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  // selecting: border-b border-border/60 bg-background/90
  bar: { gap: 4, backgroundColor: "rgba(10, 10, 10, 0.9)", borderBottomWidth: 1, borderBottomColor: "rgba(42, 42, 42, 0.6)" },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  selTitle: { flex: 1, paddingHorizontal: 4, color: palette.foreground, fontFamily: family.extrabold, fontSize: 17, fontVariant: ["tabular-nums"] },
  // h-9 rounded-pill bg-elevated px-3 text-xs bold ring-1 ring-border
  pill: { height: 36, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, backgroundColor: palette.elevated, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 12 },
  pillOn: { borderColor: "rgba(163, 230, 53, 0.6)" },
  pillEnd: { marginRight: 4 },
  pillText: { color: palette.foreground, fontFamily: family.bold, fontSize: 12 },
  faded: { opacity: 0.4 },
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
