import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { Bookmark, Check, MoreHorizontal, Plus } from "lucide-react-native";
import { nextFolderColor, type Folder } from "@hypefy/core/folders";
import { listNames } from "@hypefy/core/share-report";
import { FAN_REACH, FAN_TILE, fanItems, fanSpots, type FanItem } from "@hypefy/core/folder-fan";
import { supabase } from "../supabase";
import { toast } from "../ui/toast";
import { Appear } from "../motion/Appear";
import type { Box } from "../nav/HoldButton";
import { FolderArt } from "./FolderArt";
import { FolderEditor } from "./FolderEditor";
import { PickSheet } from "./PickSheet";
import { createPlaylist, words, type FolderDraft } from "./edit";
import { fileExactly, firstSave, forgetFolders, keepFolders, loadFiling, recount, type FilingTarget } from "./filing";
import { deviceFiles } from "../spotlight/files";
import { family, palette } from "../theme";

/** The web's HOLD_MS and SLOP_PX (SaveMenus.tsx). */
const HOLD_MS = 420;
const SLOP = 10;
const LIST_W = 252;
const HINT_W = 256;
/** The hint stands under this much, the list under that, or below the bookmark (the web's placeOver). */
const LIST_TALL = 330;
const HINT_TALL = 150;

type Menu = "list" | "fan" | "hint" | null;

/**
 * Everything a bookmark does beyond filling in: the web's useSaveMenus.
 * A tap saves and drops down your playlists; a hold fans them out to slide
 * into; the very first save explains the hold. Spread `press` on a
 * HoldButton and draw `overlay` in a layer that covers the screen. From a card
 * that is not one, draw `layer` (null while nothing is up) in nav/Above and
 * `editor` where you are.
 *
 * Forced by the platform: "New" opens the Library's own playlist editor,
 * which is the phone's one form for making a playlist. The bottom bar is not
 * dimmed with the page: it is drawn by the tabs, above every screen.
 */
export function useSaveMenus({
  target,
  userId,
  saved,
  setSaved,
  persist,
  onHold,
  say,
  iconSize,
}: {
  target: FilingTarget;
  userId: string | null;
  saved: boolean;
  /** Mark it saved without a request: filing it already saved it. */
  setSaved: (saved: boolean) => void;
  /** Save or unsave it for real; resolves whether that worked. */
  persist: (next: boolean) => Promise<boolean>;
  /** A menu is up, so the page under it must hold still. */
  onHold: (on: boolean) => void;
  say: (text: string, kind?: "success" | "error") => void;
  iconSize: number;
}) {
  const screen = useWindowDimensions();
  const [menu, setMenu] = useState<Menu>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [inside, setInside] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<number | null>(null);
  /** Let go in place: the fan stays, to be tapped. */
  const [tapping, setTapping] = useState(false);
  const [making, setMaking] = useState(false);
  /** "Save it to", opened from the Saved again toast. */
  const [picking, setPicking] = useState(false);
  /**
   * Where it was filed when it was last taken out of the Library, so a
   * second save puts it back there and says so: the web's `removed`.
   */
  const removed = useRef<{ ids: string[]; names: string[] } | null>(null);
  /** The playlists could not be read, which is not having none. */
  const [failed, setFailed] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const load = () => {
    if (!userId) return;
    void loadFiling(supabase as never, userId, target).then((got) => {
      setFailed(!got);
      if (!got) return;
      setFolders(got.folders);
      setInside(got.inside);
    });
  };
  const show = (next: Exclude<Menu, null>) => {
    setMenu(next);
    setActive(null);
    setTapping(false);
    onHold(true);
  };
  const close = () => {
    setMenu(null);
    setActive(null);
    setTapping(false);
    onHold(false);
  };

  /** File it in exactly `next`, after anything still on its way. */
  function file(next: Set<string>, all: Folder[], message?: string) {
    const before = inside;
    const wasSaved = saved;
    const counted = recount(all, before, next);
    setInside(next);
    setFolders(counted);
    if (next.size > 0) setSaved(true);
    queue.current = queue.current.then(async () => {
      if (!(await fileExactly(supabase as never, target, next))) {
        setInside(before);
        setFolders(all);
        if (!wasSaved) setSaved(false);
        say("Couldn't update playlists", "error");
        return;
      }
      if (userId) keepFolders(userId, counted);
      if (message) say(message, "success");
    });
  }

  function toggleFolder(f: Folder) {
    void Haptics.selectionAsync();
    const next = new Set(inside);
    if (next.has(f.id)) next.delete(f.id);
    else next.add(f.id);
    file(next, folders ?? []);
  }

  async function toggleSaved() {
    if (saved) await unsave();
    else await save();
  }

  /** Out of the Library, and out of every playlist with it (a trigger does that). */
  async function unsave(): Promise<boolean> {
    const was = {
      ids: [...inside],
      names: (folders ?? []).filter((f) => inside.has(f.id)).map((f) => f.name),
    };
    if (!(await persist(false))) return false;
    setFolders((all) => all && recount(all, inside, new Set()));
    setInside(new Set());
    forgetFolders();
    removed.current = was;
    toast("Removed from your Library", "plain", {
      label: "Undo",
      detail: was.names.length ? `It was in ${listNames(was.names)}` : undefined,
      run: () => void restore(was),
    });
    return true;
  }

  /** Undo on that: back in the Library, and back in the playlists it left. */
  async function restore(was: { ids: string[]; names: string[] }) {
    if (!(await persist(true))) return;
    removed.current = null;
    if (was.ids.length) file(new Set(was.ids), folders ?? []);
  }

  /**
   * Into the Library. A second save goes back where it was and says so: the
   * bookmark looks the same whether this is its first save or its fifth.
   */
  async function save(): Promise<boolean> {
    const back = removed.current;
    if (!(await persist(true))) return false;
    if (!back) return true;
    removed.current = null;
    if (back.ids.length) file(new Set(back.ids), folders ?? []);
    toast("Saved again", "success", {
      label: "Playlists",
      offer: true,
      detail: back.names.length ? `Back in ${listNames(back.names)}` : undefined,
      run: () => {
        load();
        setPicking(true);
      },
    });
    return true;
  }

  const items = fanItems(folders ?? []);
  const spots = box ? fanSpots(box, items.length, screen) : [];

  function choose(item: FanItem | undefined) {
    close();
    if (!item) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (item.kind === "more") return show("list");
    if (item.kind === "new") return setMaking(true);
    if (inside.has(item.folder.id)) return say(`Already in ${item.folder.name}`);
    file(new Set(inside).add(item.folder.id), folders ?? [], `Saved to ${item.folder.name}`);
  }

  async function make(draft: FolderDraft): Promise<boolean> {
    if (!userId) return false;
    const made = await createPlaylist(supabase as never, userId, draft, folders ?? []);
    if (!made) {
      say("Couldn't make that playlist", "error");
      return false;
    }
    forgetFolders();
    file(new Set(inside).add(made.id), [...(folders ?? []), made], words.made(made.name));
    return true;
  }

  async function tap(button: Box | null) {
    if (!userId) return;
    setBox(button);
    if (!saved) {
      if (!(await save())) return;
      if (await firstSave(deviceFiles)) return show("hint");
    }
    load();
    show("list");
  }

  const press = {
    ms: HOLD_MS,
    slop: SLOP,
    arm: load,
    tap: (button: Box | null) => void tap(button),
    open: (button: Box) => {
      if (!userId || menu || folders === null) return false;
      setBox(button);
      show("fan");
      void Haptics.selectionAsync();
      return true;
    },
    slide: (x: number, y: number) => {
      let near: number | null = null;
      let best = FAN_REACH;
      spots.forEach((s, i) => {
        const d = Math.hypot(x - s.x, y - s.y);
        if (d < best) {
          best = d;
          near = i;
        }
      });
      if (near !== active) {
        setActive(near);
        if (near !== null) void Haptics.selectionAsync();
      }
    },
    drop: (still: boolean) => {
      if (active !== null) choose(items[active]);
      else if (still) setTapping(true);
      else close();
    },
    cancel: close,
  };

  const layer = menu && box && (
    <View pointerEvents={menu === "fan" && !tapping ? "none" : "auto"} style={styles.layer}>
      {menu !== "hint" && <Appear as="veil" style={styles.dim} />}
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={StyleSheet.absoluteFill} />
      {/* The bookmark, lifted above the dim so the menu reads as coming out of it. */}
      <View pointerEvents="none" style={[styles.mark, { left: box.left, top: box.top, width: box.width, height: box.height }]}>
        <Bookmark size={iconSize} color={saved ? palette.accent : "#ffffff"} fill={saved ? palette.accent : "none"} />
      </View>
      {menu === "fan" &&
        items.map((item, i) => (
          <Appear
            key={item.kind === "folder" ? item.folder.id : item.kind}
            as="fan"
            from={{ x: box.left + box.width / 2 - spots[i].x, y: box.top + box.height / 2 - spots[i].y }}
            delay={i * 40}
            style={[styles.spot, { left: spots[i].x - 32, top: spots[i].y - FAN_TILE / 2 }]}
          >
            <FanTile item={item} on={i === active} filed={item.kind === "folder" && inside.has(item.folder.id)} onPress={() => choose(item)} />
          </Appear>
        ))}
      {menu === "list" && (
        <Card box={box} width={LIST_W} tall={LIST_TALL} radius={20} pad={6}>
          <Row
            art={
              <View style={styles.rowIcon}>
                <Bookmark size={16} color={saved ? palette.accent : palette.foreground} fill={saved ? palette.accent : "none"} />
              </View>
            }
            title="Library"
            sub="Everything you keep"
            on={saved}
            onPress={() => void toggleSaved()}
          />
          <View style={styles.rule} />
          <ScrollView style={styles.rows}>
            {folders === null && failed ? (
              <Text style={styles.failed}>Couldn’t load your playlists.</Text>
            ) : folders === null ? (
              <ActivityIndicator color={palette.muted} style={styles.wait} />
            ) : (
              folders.map((f) => (
                <Row
                  key={f.id}
                  art={<FolderArt folder={f} variant="chip" size={36} />}
                  title={`${f.emoji ? `${f.emoji} ` : ""}${f.name}`}
                  sub={String(f.itemCount)}
                  on={inside.has(f.id)}
                  onPress={() => toggleFolder(f)}
                />
              ))
            )}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              close();
              setMaking(true);
            }}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          >
            <View style={styles.newIcon}>
              <Plus size={16} strokeWidth={2.6} color={palette.accent} />
            </View>
            <Text style={[styles.rowTitle, { color: palette.accent }]}>New playlist</Text>
          </Pressable>
        </Card>
      )}
      {menu === "hint" && (
        <Card box={box} width={HINT_W} tall={HINT_TALL} radius={18} pad={14}>
          <View style={styles.hint}>
            <View style={styles.rowIcon}>
              <Bookmark size={17} color={palette.foreground} />
            </View>
            <View style={styles.rowWords}>
              <Text style={styles.hintTitle}>
                Saved<Text style={{ color: palette.accent }}>.</Text> Hold it for folders
              </Text>
              <Text style={styles.hintText}>Hold the bookmark to fan out your folders and slide straight into one.</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" onPress={close} style={styles.gotIt}>
            <Text style={styles.gotItText}>Got it</Text>
          </Pressable>
        </Card>
      )}
    </View>
  );
  const editor = (
    <FolderEditor
      open={making}
      onClose={() => setMaking(false)}
      title="New playlist"
      submitLabel="Make playlist"
      initial={{ name: "", emoji: null, color: nextFolderColor(folders?.length ?? 0) }}
      onSubmit={make}
    />
  );
  const pick = (
    <PickSheet
      open={picking}
      onClose={() => setPicking(false)}
      title="Save it to"
      folders={folders ?? []}
      onPick={(f) => {
        setPicking(false);
        if (inside.has(f.id)) return say(`Already in ${f.name}`);
        file(new Set(inside).add(f.id), folders ?? [], `Saved to ${f.name}`);
      }}
      onNew={() => {
        setPicking(false);
        setMaking(true);
      }}
    />
  );
  const overlay = (
    <>
      {layer}
      {editor}
      {pick}
    </>
  );
  return { press, overlay, layer, editor: (<>{editor}{pick}</>) };
}

/** Over the bookmark when there is room, else under it, with a corner pointing at it: the web's placeOver. */
function Card({ box, width, tall, radius, pad, children }: { box: Box; width: number; tall: number; radius: number; pad: number; children: React.ReactNode }) {
  const screen = useWindowDimensions();
  const right = Math.max(8, screen.width - box.right - 6);
  const pointer = Math.min(width - 22, Math.max(14, screen.width - (box.left + box.width / 2) - right - 6));
  const up = box.top > tall + 24;
  return (
    <Appear as="menu" style={[styles.card, { width, right, borderRadius: radius, padding: pad }, up ? { bottom: screen.height - box.top + 10 } : { top: box.bottom + 10 }]}>
      <View style={[styles.pointer, up ? styles.pointerDown : styles.pointerUp, { right: pointer }]} />
      {children}
    </Appear>
  );
}

function FanTile({ item, on, filed, onPress }: { item: FanItem; on: boolean; filed: boolean; onPress: () => void }) {
  const label = item.kind === "folder" ? item.folder.name : item.kind === "more" ? "More" : "New";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.kind === "folder" ? `Save to ${label}` : item.kind === "more" ? "All playlists" : "New playlist"}
      onPress={onPress}
      style={styles.fanTile}
    >
      <View style={on ? styles.fanOn : undefined}>
        {item.kind === "folder" ? (
          <View style={[styles.fanArt, filed && styles.fanFiled]}>
            <FolderArt folder={item.folder} variant="chip" size={FAN_TILE} />
          </View>
        ) : (
          <View style={[styles.fanBlank, item.kind === "new" && styles.fanNew]}>
            {item.kind === "new" ? <Plus size={20} strokeWidth={2.6} color={palette.accent} /> : <MoreHorizontal size={20} color={palette.foreground} />}
          </View>
        )}
        {filed && (
          <View style={styles.fanCheck}>
            <Check size={11} strokeWidth={3.2} color={palette.accentInk} />
          </View>
        )}
      </View>
      <Text numberOfLines={1} style={[styles.fanName, on && { color: "#ffffff" }, item.kind === "new" && { color: palette.accent }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function Row({ art, title, sub, on, onPress }: { art: React.ReactNode; title: string; sub: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
      {art}
      <View style={styles.rowWords}>
        <Text numberOfLines={1} style={styles.rowTitle}>
          {title}
        </Text>
        <Text style={styles.rowSub}>{sub}</Text>
      </View>
      <View style={[styles.tick, on && styles.tickOn]}>{on && <Check size={12} strokeWidth={3.2} color={palette.accentInk} />}</View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 60 },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0, 0, 0, 0.45)" },
  mark: { position: "absolute", alignItems: "center", justifyContent: "center" },

  spot: { position: "absolute", width: 64 },
  fanTile: { alignItems: "center" },
  fanOn: { transform: [{ translateY: -6 }, { scale: 1.18 }] },
  fanArt: { borderRadius: 14, boxShadow: "0px 10px 22px -8px rgba(0, 0, 0, 0.8)" },
  fanFiled: { boxShadow: "0px 0px 0px 2px #a3e635" },
  fanBlank: { width: FAN_TILE, height: FAN_TILE, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: palette.elevated },
  fanNew: { borderWidth: 2, borderStyle: "dashed", borderColor: "rgba(255, 255, 255, 0.25)", backgroundColor: "rgba(0, 0, 0, 0.6)" },
  fanCheck: { position: "absolute", right: -4, top: -4, width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  fanName: { marginTop: 4, maxWidth: 64, color: "rgba(255, 255, 255, 0.8)", fontFamily: family.bold, fontSize: 10.5 },

  card: { position: "absolute", borderWidth: 1, borderColor: "rgba(255, 255, 255, 0.1)", backgroundColor: palette.elevated, boxShadow: "0px 24px 60px -12px rgba(0, 0, 0, 0.85)" },
  pointer: { position: "absolute", width: 12, height: 12, backgroundColor: palette.elevated, borderColor: "rgba(255, 255, 255, 0.1)", transform: [{ rotate: "45deg" }] },
  pointerDown: { bottom: -6, borderBottomWidth: 1, borderRightWidth: 1 },
  pointerUp: { top: -6, borderTopWidth: 1, borderLeftWidth: 1 },
  rule: { height: 1, marginHorizontal: 8, marginVertical: 4, backgroundColor: "rgba(255, 255, 255, 0.1)" },
  rows: { maxHeight: 216 },
  wait: { paddingVertical: 20 },
  failed: { paddingVertical: 16, textAlign: "center", color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, padding: 8 },
  rowPressed: { backgroundColor: "rgba(255, 255, 255, 0.05)" },
  rowIcon: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255, 255, 255, 0.07)" },
  newIcon: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", borderWidth: 2, borderStyle: "dashed", borderColor: "rgba(255, 255, 255, 0.15)" },
  rowWords: { flex: 1, minWidth: 0 },
  rowTitle: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 13 },
  rowSub: { color: palette.muted, fontFamily: family.normal, fontSize: 11, fontVariant: ["tabular-nums"] },
  tick: { width: 20, height: 20, borderRadius: 6, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "rgba(255, 255, 255, 0.2)" },
  tickOn: { borderWidth: 0, backgroundColor: palette.accent },

  hint: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  hintTitle: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 14 },
  hintText: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: 12, lineHeight: 16.5 },
  gotIt: { marginTop: 10, alignSelf: "flex-end", borderRadius: 10, backgroundColor: palette.accent, paddingHorizontal: 14, paddingVertical: 6 },
  gotItText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 12 },
});
