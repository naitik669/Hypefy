import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  PanResponder,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import * as Haptics from "expo-haptics";
import { Minus, MoreHorizontal, Play, Plus } from "lucide-react-native";
import type { Session } from "@supabase/supabase-js";
import { tolerate } from "@hypefy/core/query";
import { STRIP_HOLD_MS, coverChoices, moveItem, removalMayDelete, type BoardEntry } from "@hypefy/core/showcase-board";
import {
  addBoardItems,
  deleteBoard,
  removeBoardItem,
  renameBoard,
  saveBoardOrder,
  setBoardCover,
  setBoardStyle,
} from "@hypefy/core/showcase-edit";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { UPLOAD_QUALITY, fitWithin } from "@hypefy/core/upload-size";
import { hashOf, type Render } from "@/create/photo-prep";
import { COVER_EDGE, COVER_WORDS, uploadCover } from "@/showcase/cover";
import { ShareIcon } from "@/glyphs";
import { PHOSPHOR_PATHS, PHOSPHOR_VIEW_BOX } from "@/phosphor-paths";
import { supabase } from "@/supabase";
import { SettingsHeader } from "@/settings/Header";
import { base, family, palette } from "@/theme";
import { boardLink, gridCount, gridHero, loadBoardGrid, type BoardGrid } from "@/showcase/boards";
import {
  EDIT_WORDS,
  addOptions,
  loadAddable,
  nextPosition,
  phoneRelease,
  storedOrder,
  tileAt,
  type Addable,
  type TileGrid,
} from "@/showcase/edit";
import { AddSheet, CoverSheet, MenuSheet, RenameSheet, type MenuChoice } from "@/showcase/OwnerSheets";
import { siteOrigin } from "@/site";

/**
 * A Showcase as a page: the web's /showcase/[id]/grid (ShowcaseGrid.tsx)
 * for someone looking at it. The cover (h-44, radius 22) with the title and
 * "@name · 3 Shows" over a dark fade, Play all and Share, then every item
 * three across at 3:4 with 4px gaps. A tile plays the board from that item.
 *
 * Forced differences, by platform:
 * - A video with no still draws the Showcase glyph, where the web decodes
 *   its first frame (a video player per tile here; ShowcaseRail says why).
 * - Share opens the phone's share sheet with the board's link, where the
 *   web uses the browser's (or copies the link).
 *
 * The owner's side (21 Dec 2026), as the web's: ⋯ opens Rename, Rearrange
 * or remove, Add Shows and Delete Showcase (src/showcase/OwnerSheets.tsx);
 * holding a tile, or Rearrange, puts the grid into edit mode: the header
 * says Done, every tile rocks and shows its minus, a finger drags a tile
 * through the others, and a dashed + adds. Done saves the order (core's
 * showcase-edit, the web's own writes). Edit cover picks a still from the
 * board or a photo, or goes back to the first item, and sets the colour
 * and emoji (src/showcase/cover.ts for the photo).
 *
 * Forced by the platform: the web's toasts are a line under the cover
 * (the phone has no toast), and its confirm dialogs are the system's.
 */

/** The phone's release, signed with the session's token (media/release.ts says why). */
const release = phoneRelease({
  fetch: (url, init) => fetch(url, init),
  origin: siteOrigin(),
  token: async () =>
    tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session").session?.access_token ?? null,
});

const render: Render = async (uri, size, format, quality) => {
  const context = ImageManipulator.manipulate(uri);
  context.resize(size);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({
    format: format === "png" ? SaveFormat.PNG : SaveFormat.JPEG,
    compress: quality,
  });
  const res = await fetch(saved.uri);
  return res.arrayBuffer();
};

type TileHandlers = { grant(itemId: string, x: number, y: number): void; move(x: number, y: number): void; end(): void };

/**
 * A tile in edit mode. A finger that moves picks it up (a tap is left to the
 * minus); the grid does the rest through `handlers`, read at touch time so
 * the responder made once never holds a stale grid.
 */
function EditTile({
  entry,
  size,
  rotate,
  handlers,
  onRemove,
}: {
  entry: BoardEntry;
  size: { width: number; height: number };
  rotate: Animated.AnimatedInterpolation<string> | null;
  handlers: React.RefObject<TileHandlers | null>;
  onRemove: () => void;
}) {
  const [responder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) + Math.abs(g.dy) > 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (_e, g) => handlers.current?.grant(entry.itemId, g.x0, g.y0),
      onPanResponderMove: (_e, g) => handlers.current?.move(g.moveX, g.moveY),
      onPanResponderRelease: () => handlers.current?.end(),
      onPanResponderTerminate: () => handlers.current?.end(),
    }),
  );
  return (
    <Animated.View
      {...responder.panHandlers}
      style={[styles.tile, size, rotate ? { transform: [{ rotate }] } : null]}
    >
      <Still src={entry.thumb} isVideo={entry.thumbIsVideo} size={22} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Remove from this Showcase"
        onPress={onRemove}
        style={styles.minus}
      >
        <Minus size={16} strokeWidth={3} color="#fff" />
      </Pressable>
    </Animated.View>
  );
}

function Television({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox={PHOSPHOR_VIEW_BOX}>
      {PHOSPHOR_PATHS.Television.fill.map((d) => (
        <Path key={d} d={d} fill={palette.faint} />
      ))}
    </Svg>
  );
}

function Still({ src, isVideo, size }: { src: string; isVideo: boolean; size: number }) {
  return isVideo ? (
    <View style={[StyleSheet.absoluteFill, base.centre]}>
      <Television size={size} />
    </View>
  ) : (
    <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" />
  );
}

export default function ShowcaseGridScreen() {
  const { showcaseId } = useLocalSearchParams<{ showcaseId: string }>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [grid, setGrid] = useState<BoardGrid | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [addable, setAddable] = useState<Addable[]>([]);
  const [entries, setEntries] = useState<BoardEntry[]>([]);
  const [title, setTitle] = useState("");
  const [editing, setEditing] = useState(false);
  const [sheet, setSheet] = useState<null | "menu" | "rename" | "add" | "cover">(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [style, setStyle] = useState<{ color: string | null; emoji: string | null }>({ color: null, emoji: null });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [still, setStill] = useState(false);
  const [jiggle] = useState(() => new Animated.Value(0));
  // The positions as stored, so a save writes only what moved.
  const stored = useRef(new Map<string, number>());
  const entriesRef = useRef<BoardEntry[]>([]);
  const gridBox = useRef<React.ComponentRef<typeof View>>(null);
  const gridAt = useRef({ x: 0, y: 0 });
  const drag = useRef<string | null>(null);
  const handlers = useRef<TileHandlers | null>(null);

  const load = useCallback(async () => {
    const [found, me] = await Promise.all([
      loadBoardGrid(supabase as never, String(showcaseId)),
      supabase.auth.getUser(),
    ]);
    const owner = !!found && me.data.user?.id === found.userId;
    // What the owner can add is read only for the owner, as on the web.
    const options = owner && found ? await loadAddable(supabase as never, found.userId) : [];
    return { found, owner, options };
  }, [showcaseId]);

  const apply = useCallback((got: Awaited<ReturnType<typeof load>>) => {
    setGrid(got.found);
    setIsOwner(got.owner);
    setAddable(got.options);
    if (got.found) {
      setEntries(got.found.entries);
      setTitle(got.found.title);
      setCoverUrl(got.found.coverUrl);
      setStyle({ color: got.found.color, emoji: got.found.emoji });
      stored.current = new Map(got.found.entries.map((e, i) => [e.itemId, i]));
    }
  }, []);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      try {
        const got = await load();
        if (!dropped) apply(got);
      } catch (e) {
        if (!dropped) setError(e instanceof Error ? e.message : "That didn't load.");
      }
    })();
    return () => {
      dropped = true;
    };
  }, [load, apply]);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  // motion-safe: the jiggle stays off under Reduce motion.
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      if (live) setStill(on);
    });
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setStill);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);

  // The web's showcase-jiggle: rotate -1.2deg to 1.2deg, 0.28s, alternating.
  useEffect(() => {
    if (!editing || still) return;
    jiggle.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(jiggle, { toValue: 1, duration: 280, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(jiggle, { toValue: 0, duration: 280, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [editing, still, jiggle]);

  // grid-cols-3 gap-1 px-1: three across, 4px between and at the sides.
  const tile = Math.floor((width - 8 - 8) / 3);
  const tileGrid: TileGrid = { tile, gap: 4, cols: 3 };

  // Drag to reorder, while editing: the tile under the finger takes the
  // dragged one's place (the web's moveItem on elementFromPoint).
  useEffect(() => {
    handlers.current = {
      grant(itemId) {
        drag.current = itemId;
        gridBox.current?.measureInWindow((x, y) => {
          gridAt.current = { x, y };
        });
      },
      move(x, y) {
        const id = drag.current;
        if (!id) return;
        const list = entriesRef.current;
        const from = list.findIndex((e) => e.itemId === id);
        const to = tileAt(x - gridAt.current.x, y - gridAt.current.y, tileGrid, list.length);
        if (from < 0 || to < 0 || to === from) return;
        const next = moveItem(list, from, to);
        entriesRef.current = next;
        setEntries(next);
      },
      end() {
        drag.current = null;
      },
    };
  });

  function startEditing() {
    void Haptics.selectionAsync().catch(() => {});
    setNote(null);
    setEditing(true);
  }

  async function finishEditing() {
    setEditing(false);
    const order = entries.map((e) => e.itemId);
    setBusy(true);
    const problem = await saveBoardOrder(supabase as never, order, stored.current);
    setBusy(false);
    if (problem) {
      setNote(problem);
      // Back to the order that is really stored.
      setEntries((list) => storedOrder(list, stored.current));
      return;
    }
    stored.current = new Map(order.map((id, i) => [id, i]));
  }

  async function remove(entry: BoardEntry) {
    const problem = await removeBoardItem(supabase as never, release, entry.itemId, entry.ownFile);
    if (problem) {
      setNote(problem);
      return;
    }
    void Haptics.selectionAsync().catch(() => {});
    setEntries((list) => list.filter((e) => e.itemId !== entry.itemId));
    stored.current.delete(entry.itemId);
  }

  function askRemove(entry: BoardEntry) {
    if (!removalMayDelete(entry)) {
      void remove(entry);
      return;
    }
    Alert.alert(EDIT_WORDS.removeTitle, EDIT_WORDS.removeBody, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void remove(entry) },
    ]);
  }

  function askDelete(board: BoardGrid) {
    Alert.alert(`Delete ${title}?`, EDIT_WORDS.deleteBody, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          // An uploaded cover is this board's own file too (the web's list).
          const ownFiles = [...entries.map((e) => e.ownFile), coverUrl];
          const problem = await deleteBoard(supabase as never, release, board.id, ownFiles);
          if (problem) {
            setNote(problem);
            return;
          }
          router.replace("/profile");
        },
      },
    ]);
  }

  function choose(choice: MenuChoice, board: BoardGrid) {
    setSheet(null);
    if (choice === "cover") setSheet("cover");
    else if (choice === "rename") setSheet("rename");
    else if (choice === "add") setSheet("add");
    else if (choice === "rearrange") startEditing();
    else askDelete(board);
  }

  async function pickCover(board: BoardGrid, url: string | null): Promise<string | null> {
    const problem = await setBoardCover(supabase as never, release, board.id, url, coverUrl);
    if (problem) return problem;
    setCoverUrl(url);
    setSheet(null);
    return null;
  }

  async function uploadCoverPhoto(board: BoardGrid): Promise<string | null> {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: false, quality: 1 });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return null;
    if (asset.type === "video") return COVER_WORDS.notPhoto;
    return uploadCover(supabase as never, {
      userId: board.userId,
      photo: async () => ({
        bytes: await render(asset.uri, fitWithin(asset.width, asset.height, COVER_EDGE), "jpeg", UPLOAD_QUALITY),
        hash: await hashOf(asset.uri, render),
      }),
      pick: (url) => pickCover(board, url),
      release,
    });
  }

  async function reload() {
    try {
      apply(await load());
    } catch (e) {
      setNote(e instanceof Error ? e.message : "That didn't load.");
    }
  }

  async function share(board: BoardGrid) {
    try {
      await Share.share({ title: board.title, message: boardLink(board.id), url: boardLink(board.id) });
    } catch {
      /* dismissed */
    }
  }

  if (error || grid === null) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Showcase" />
        <View style={[base.centre, styles.flex]}>
          <Text style={base.title}>{error ? "That didn't load" : "This board isn't here"}</Text>
          <Text style={[base.body, styles.gapText]}>{error ?? "It was deleted, or it's private."}</Text>
        </View>
      </View>
    );
  }
  if (grid === undefined) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Showcase" />
        <View style={[base.centre, styles.flex]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </View>
    );
  }

  const hero = gridHero(coverUrl, entries);
  const size = { width: tile, height: Math.round((tile * 4) / 3) };
  const rotate = editing && !still ? jiggle.interpolate({ inputRange: [0, 1], outputRange: ["-1.2deg", "1.2deg"] }) : null;

  const right = !isOwner ? undefined : editing ? (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={() => void finishEditing()}
      style={[styles.done, busy && styles.doneBusy]}
    >
      <Text style={styles.doneText}>Done</Text>
    </Pressable>
  ) : (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Showcase options"
      onPress={() => setSheet("menu")}
      style={styles.more}
    >
      <MoreHorizontal size={20} color={palette.foreground} />
    </Pressable>
  );

  return (
    <View style={base.screen}>
      <SettingsHeader title="Showcase" right={right} />
      <ScrollView scrollEnabled={!editing} contentContainerStyle={{ paddingBottom: 96 + insets.bottom }}>
        <View style={styles.cover}>
          {hero ? <Still src={hero.src} isVideo={hero.isVideo} size={40} /> : (
            <View style={[StyleSheet.absoluteFill, base.centre]}>
              <Television size={40} />
            </View>
          )}
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <LinearGradient id="boardFade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#000" stopOpacity={0} />
                <Stop offset="0.5" stopColor="#000" stopOpacity={0} />
                <Stop offset="1" stopColor="#000" stopOpacity={0.8} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#boardFade)" />
          </Svg>
          <View style={styles.coverText}>
            <Text style={styles.title} numberOfLines={1}>
              {style.emoji ? `${style.emoji} ` : ""}
              {title}
            </Text>
            <Text style={styles.count}>
              {grid.username ? `@${grid.username} · ` : ""}
              {gridCount(entries)}
            </Text>
          </View>
        </View>

        {note && <Text style={styles.note}>{note}</Text>}

        {!editing && entries.length > 0 && (
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/showcase/${grid.id}`)}
              style={({ pressed }) => [styles.action, styles.play, pressed && styles.pressed]}
            >
              <Play size={16} color={palette.background} fill={palette.background} />
              <Text style={[styles.actionText, { color: palette.background }]}>Play all</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void share(grid)}
              style={({ pressed }) => [styles.action, styles.shareButton, pressed && styles.pressed]}
            >
              <ShareIcon size={16} color={palette.foreground} />
              <Text style={styles.actionText}>Share</Text>
            </Pressable>
          </View>
        )}

        <View ref={gridBox} style={styles.grid}>
          {entries.map((e, i) =>
            editing ? (
              <EditTile
                key={e.itemId}
                entry={e}
                size={size}
                rotate={rotate}
                handlers={handlers}
                onRemove={() => askRemove(e)}
              />
            ) : (
              <Pressable
                key={e.itemId}
                accessibilityRole="button"
                accessibilityLabel={`Play from item ${i + 1}`}
                onPress={() => router.push(`/showcase/${grid.id}?at=${i}`)}
                onLongPress={isOwner ? startEditing : undefined}
                delayLongPress={STRIP_HOLD_MS}
                style={[styles.tile, size]}
              >
                <Still src={e.thumb} isVideo={e.thumbIsVideo} size={22} />
              </Pressable>
            ),
          )}
          {isOwner && editing && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add to this Showcase"
              onPress={() => setSheet("add")}
              style={[styles.addTile, size]}
            >
              <Plus size={26} color={palette.accent} />
            </Pressable>
          )}
        </View>

        {entries.length === 0 && <Text style={styles.empty}>{isOwner ? EDIT_WORDS.menuEmpty : "Nothing here yet."}</Text>}
      </ScrollView>

      {isOwner && (
        <>
          <MenuSheet open={sheet === "menu"} title={title} onClose={() => setSheet(null)} onChoose={(c) => choose(c, grid)} />
          <CoverSheet
            open={sheet === "cover"}
            current={coverUrl}
            choices={coverChoices(entries)}
            style={grid.styling ? style : null}
            onClose={() => setSheet(null)}
            onPick={(url) => pickCover(grid, url)}
            onUpload={() => uploadCoverPhoto(grid)}
            onStyle={async (next) => {
              const problem = await setBoardStyle(supabase as never, grid.id, next);
              if (problem) return problem;
              setStyle(next);
              return null;
            }}
          />
          <RenameSheet
            open={sheet === "rename"}
            initial={title}
            onClose={() => setSheet(null)}
            onSave={async (next) => {
              const problem = await renameBoard(supabase as never, grid.id, next);
              if (problem) return problem;
              setTitle(next.trim());
              setSheet(null);
              return null;
            }}
          />
          <AddSheet
            open={sheet === "add"}
            options={addOptions(addable, entries)}
            onClose={() => setSheet(null)}
            onAdd={async (picks) => {
              const problem = await addBoardItems(supabase as never, grid.id, picks, nextPosition(entries, stored.current));
              if (problem) return problem;
              setSheet(null);
              setEditing(false);
              await reload();
              return null;
            }}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gapText: { marginTop: 10, textAlign: "center", paddingHorizontal: 24 },
  cover: {
    marginHorizontal: 12,
    marginTop: 8,
    height: 176,
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: palette.surface,
  },
  coverText: { position: "absolute", left: 16, right: 16, bottom: 12 },
  title: { color: "#fff", fontSize: 20, fontFamily: family.extrabold },
  count: { color: "rgba(255,255,255,0.75)", fontSize: 12, fontFamily: family.normal },
  actions: { marginHorizontal: 12, marginTop: 12, flexDirection: "row", gap: 8 },
  action: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 14,
    paddingVertical: 10,
  },
  play: { backgroundColor: palette.foreground },
  shareButton: { backgroundColor: palette.elevated, borderWidth: 1, borderColor: palette.border },
  actionText: { color: palette.foreground, fontSize: 14, fontFamily: family.bold },
  pressed: { transform: [{ scale: 0.99 }] },
  grid: { marginTop: 12, paddingHorizontal: 4, flexDirection: "row", flexWrap: "wrap", gap: 4 },
  tile: { borderRadius: 10, overflow: "hidden", backgroundColor: palette.surface },
  note: { marginHorizontal: 12, marginTop: 10, textAlign: "center", color: palette.danger, fontSize: 13, fontFamily: family.semibold },
  done: { borderRadius: 12, backgroundColor: palette.foreground, paddingHorizontal: 14, paddingVertical: 6 },
  doneBusy: { opacity: 0.6 },
  doneText: { color: palette.background, fontSize: 14, fontFamily: family.bold },
  more: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  minus: {
    position: "absolute",
    left: 6,
    top: 6,
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.7)",
    alignItems: "center",
    justifyContent: "center",
  },
  addTile: {
    borderRadius: 10,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: { paddingHorizontal: 24, paddingTop: 32, textAlign: "center", fontSize: 14, color: palette.muted, fontFamily: family.normal },
});
