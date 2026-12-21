import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import Svg, { Path } from "react-native-svg";
import { PHOSPHOR_PATHS, PHOSPHOR_VIEW_BOX } from "@/phosphor-paths";
import { Sheet } from "@/library/Sheet";
import { family, palette } from "@/theme";
import { EDIT_WORDS, type Addable } from "@/showcase/edit";
import { isVideoUrl } from "@hypefy/core/video-mime";
import { Check, ImagePlus } from "lucide-react-native";
import type { BoardEntry } from "@hypefy/core/showcase-board";
import { SHOWCASE_COLORS, SHOWCASE_EMOJI, cleanEmoji } from "@hypefy/core/showcase-style";

/**
 * The owner's sheets on a Showcase's grid page: the web ShowcaseGrid's ⋯
 * menu, RenameSheet and AddSheet (src/components/showcase/ShowcaseGrid.tsx),
 * on the phone's Sheet (src/library/Sheet.tsx). One open at a time: the
 * menu closes before the next opens (Sheet says why).
 *
 * Edit cover (21 Dec 2026): a still from the board, a photo from the
 * gallery (src/showcase/cover.ts), back to "the first item", and the
 * colour and emoji when the database can save them.
 */

function Television({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox={PHOSPHOR_VIEW_BOX}>
      {PHOSPHOR_PATHS.Television.fill.map((d) => (
        <Path key={d} d={d} fill={palette.faint} />
      ))}
    </Svg>
  );
}

function MenuRow({ label, danger = false, onPress }: { label: string; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.menuRow, pressed && styles.menuPressed]}
    >
      <Text style={[styles.menuText, danger && styles.danger]}>{label}</Text>
    </Pressable>
  );
}

export type MenuChoice = "cover" | "rename" | "rearrange" | "add" | "delete";

export function MenuSheet({
  open,
  title,
  onClose,
  onChoose,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onChoose: (choice: MenuChoice) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <View style={styles.menu}>
        <MenuRow label="Edit cover" onPress={() => onChoose("cover")} />
        <MenuRow label="Rename" onPress={() => onChoose("rename")} />
        <MenuRow label="Rearrange or remove" onPress={() => onChoose("rearrange")} />
        <MenuRow label="Add Shows" onPress={() => onChoose("add")} />
        <MenuRow label="Delete Showcase" danger onPress={() => onChoose("delete")} />
      </View>
    </Sheet>
  );
}

export function RenameSheet({
  open,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: string;
  onClose: () => void;
  onSave: (next: string) => Promise<string | null>;
}) {
  const [value, setValue] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const off = saving || !value.trim();
  return (
    <Sheet open={open} onClose={onClose} title="Rename">
      <View style={styles.form}>
        <TextInput
          value={value}
          onChangeText={setValue}
          maxLength={40}
          autoFocus
          style={styles.input}
          placeholderTextColor={palette.faint}
        />
        {problem && <Text style={styles.problem}>{problem}</Text>}
        <Pressable
          accessibilityRole="button"
          disabled={off}
          onPress={async () => {
            setSaving(true);
            setProblem(await onSave(value));
            setSaving(false);
          }}
          style={[styles.save, off && styles.saveOff]}
        >
          {saving ? <ActivityIndicator color={palette.background} /> : <Text style={styles.saveText}>Save</Text>}
        </Pressable>
      </View>
    </Sheet>
  );
}

type Style = { color: string | null; emoji: string | null };

export function CoverSheet({
  open,
  current,
  choices,
  style,
  onClose,
  onPick,
  onUpload,
  onStyle,
}: {
  open: boolean;
  current: string | null;
  choices: BoardEntry[];
  /** The colour and emoji, or null when they can't be saved yet (0229). */
  style: Style | null;
  onClose: () => void;
  onPick: (url: string | null) => Promise<string | null>;
  /** Opens the gallery and makes the photo the cover: null, or the words to show. */
  onUpload: () => Promise<string | null>;
  onStyle: (next: Style) => Promise<string | null>;
}) {
  const { width } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(step: () => Promise<string | null>) {
    setBusy(true);
    setProblem(null);
    setProblem(await step());
    setBusy(false);
  }

  // grid-cols-4 gap-2 inside px-4 of the web's sheet (this one pads 20).
  const tile = Math.floor((width - 40 - 24) / 4);
  const size = { width: tile, height: Math.round((tile * 4) / 3) };

  return (
    <Sheet open={open} onClose={onClose} title="Edit cover">
      <View style={styles.cover}>
        <View style={styles.coverGrid}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void run(onUpload)}
            style={[styles.photo, size]}
          >
            {busy ? <ActivityIndicator color={palette.accent} /> : <ImagePlus size={20} color={palette.accent} />}
            <Text style={styles.photoText}>Photo</Text>
          </Pressable>
          {choices.map((c) => {
            const on = current === c.thumb;
            return (
              <Pressable
                key={c.itemId}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                disabled={busy}
                onPress={() => void run(() => onPick(c.thumb))}
                style={[styles.choice, size]}
              >
                <Image source={{ uri: c.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" />
                {on && (
                  <View style={styles.check}>
                    <Check size={13} strokeWidth={3} color={palette.accentInk} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
        {current && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void run(() => onPick(null))}
            style={styles.firstItem}
          >
            <Text style={styles.firstItemText}>Use the first item instead</Text>
          </Pressable>
        )}
        {style && (
          <>
            <View>
              <Text style={styles.heading}>COLOUR</Text>
              <View style={styles.colours}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="No colour"
                  accessibilityState={{ selected: !style.color }}
                  disabled={busy}
                  onPress={() => void run(() => onStyle({ ...style, color: null }))}
                  style={[styles.swatchBox, !style.color && styles.swatchOn]}
                >
                  <View style={[styles.swatch, styles.noColour]} />
                </Pressable>
                {SHOWCASE_COLORS.map((c) => (
                  <Pressable
                    key={c.key}
                    accessibilityRole="button"
                    accessibilityLabel={c.key}
                    accessibilityState={{ selected: style.color === c.key }}
                    disabled={busy}
                    onPress={() => void run(() => onStyle({ ...style, color: c.key }))}
                    style={[styles.swatchBox, style.color === c.key && styles.swatchOn]}
                  >
                    <View style={[styles.swatch, { backgroundColor: c.hex }]} />
                  </Pressable>
                ))}
              </View>
            </View>
            <View>
              <Text style={styles.heading}>EMOJI</Text>
              <View style={styles.emojis}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: !style.emoji }}
                  disabled={busy}
                  onPress={() => void run(() => onStyle({ ...style, emoji: null }))}
                  style={[styles.none, !style.emoji ? styles.emojiOn : styles.emojiOff]}
                >
                  <Text style={styles.noneText}>None</Text>
                </Pressable>
                {SHOWCASE_EMOJI.map((e) => (
                  <Pressable
                    key={e}
                    accessibilityRole="button"
                    accessibilityState={{ selected: style.emoji === e }}
                    disabled={busy}
                    onPress={() => void run(() => onStyle({ ...style, emoji: cleanEmoji(e) }))}
                    style={[styles.emoji, style.emoji === e ? styles.emojiOn : styles.emojiOff]}
                  >
                    <Text style={styles.emojiText}>{e}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </>
        )}
        {problem && <Text style={styles.problem}>{problem}</Text>}
      </View>
    </Sheet>
  );
}

export function AddSheet({
  open,
  options,
  onClose,
  onAdd,
}: {
  open: boolean;
  options: Addable[];
  onClose: () => void;
  onAdd: (picks: { kind: "show" | "shot"; id: string }[]) => Promise<string | null>;
}) {
  const { width } = useWindowDimensions();
  const [picks, setPicks] = useState<{ kind: "show" | "shot"; id: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const order = useMemo(() => new Map(picks.map((p, i) => [`${p.kind}:${p.id}`, i + 1])), [picks]);

  function toggle(o: Addable) {
    void Haptics.selectionAsync().catch(() => {});
    setPicks((prev) => {
      const at = prev.findIndex((p) => p.kind === o.kind && p.id === o.id);
      return at === -1 ? [...prev, { kind: o.kind, id: o.id }] : prev.filter((_, i) => i !== at);
    });
  }

  // grid-cols-3 gap-1 px-1 inside the sheet's 20px sides.
  const tile = Math.floor((width - 40 - 8 - 8) / 3);
  const off = busy || picks.length === 0;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add to Showcase"
      footer={
        <View>
          {problem && <Text style={[styles.problem, styles.footProblem]}>{problem}</Text>}
          <Pressable
            accessibilityRole="button"
            disabled={off}
            onPress={async () => {
              setBusy(true);
              const failed = await onAdd(picks);
              setProblem(failed);
              setBusy(false);
              if (!failed) setPicks([]);
            }}
            style={[styles.add, off && styles.addOff]}
          >
            {busy ? (
              <ActivityIndicator color={palette.accentInk} />
            ) : (
              <Text style={styles.addText}>{picks.length ? `Add ${picks.length}` : "Add"}</Text>
            )}
          </Pressable>
        </View>
      }
    >
      {options.length === 0 ? (
        <Text style={styles.empty}>{EDIT_WORDS.addEmpty}</Text>
      ) : (
        <View style={styles.grid}>
          {options.map((o) => {
            const n = order.get(`${o.kind}:${o.id}`);
            // A still to draw: the poster, else the media unless it's a clip.
            const still = o.poster ?? (isVideoUrl(o.media) ? null : o.media);
            return (
              <Pressable
                key={`${o.kind}:${o.id}`}
                accessibilityRole="button"
                accessibilityState={{ selected: !!n }}
                onPress={() => toggle(o)}
                style={[styles.tile, { width: tile, height: Math.round((tile * 4) / 3) }]}
              >
                {still ? (
                  <Image source={{ uri: still }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <View style={[StyleSheet.absoluteFill, styles.centre]}>
                    <Television size={22} />
                  </View>
                )}
                {n ? <View pointerEvents="none" style={styles.ring} /> : null}
                <View style={styles.kind}>
                  <Text style={styles.kindText}>{o.kind === "show" ? "Show" : "Shot"}</Text>
                </View>
                {n ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{n}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: "center", justifyContent: "center" },
  cover: { gap: 16, paddingBottom: 24 },
  coverGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  photo: {
    borderRadius: 12,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  photoText: { color: palette.muted, fontSize: 11, fontFamily: family.semibold },
  choice: { borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  check: {
    position: "absolute",
    right: 4,
    top: 4,
    width: 20,
    height: 20,
    borderRadius: 7,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  firstItem: {
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  firstItemText: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  heading: { marginBottom: 8, color: palette.faint, fontSize: 12, fontFamily: family.bold, letterSpacing: 1.2 },
  colours: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  // ring-2 ring-white ring-offset-2 ring-offset-elevated: a 2px white ring
  // 2px outside the 32px swatch, drawn as a 40px box with the swatch inside.
  swatchBox: { width: 40, height: 40, margin: -4, borderRadius: 15, borderWidth: 2, borderColor: "transparent", alignItems: "center", justifyContent: "center" },
  swatchOn: { borderColor: "#fff" },
  swatch: { width: 32, height: 32, borderRadius: 11 },
  noColour: { borderWidth: 2, borderStyle: "dashed", borderColor: palette.border },
  emojis: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  none: { height: 40, borderRadius: 12, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
  noneText: { color: palette.muted, fontSize: 12, fontFamily: family.semibold },
  emoji: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  emojiOn: { backgroundColor: "rgba(255,255,255,0.10)" },
  emojiOff: { backgroundColor: palette.surface },
  emojiText: { fontSize: 18 },
  // The web's rows are px-5 py-3.5 inside an edge-to-edge sheet; this sheet
  // already pads 20px, so the rows bleed back out to the edge.
  menu: { marginHorizontal: -20, paddingBottom: 16 },
  menuRow: { paddingHorizontal: 20, paddingVertical: 14 },
  menuPressed: { backgroundColor: "rgba(255,255,255,0.10)" },
  menuText: { color: palette.foreground, fontSize: 15, fontFamily: family.semibold },
  danger: { color: palette.danger },
  form: { gap: 12, paddingBottom: 20 },
  input: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    color: palette.foreground,
    fontSize: 15,
    fontFamily: family.normal,
  },
  problem: { color: palette.danger, fontSize: 14, fontFamily: family.normal },
  footProblem: { marginBottom: 8 },
  save: { height: 48, borderRadius: 14, backgroundColor: palette.foreground, alignItems: "center", justifyContent: "center" },
  saveOff: { opacity: 0.5 },
  saveText: { color: palette.background, fontSize: 15, fontFamily: family.bold },
  add: { height: 48, borderRadius: 14, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  addOff: { opacity: 0.4 },
  addText: { color: palette.accentInk, fontSize: 15, fontFamily: family.bold },
  empty: { paddingHorizontal: 24, paddingVertical: 32, textAlign: "center", color: palette.muted, fontSize: 14, fontFamily: family.normal },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 4, paddingHorizontal: 4, paddingBottom: 16 },
  tile: { borderRadius: 10, overflow: "hidden", backgroundColor: palette.surface },
  ring: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 10, borderWidth: 2, borderColor: palette.foreground },
  kind: { position: "absolute", left: 6, top: 6, borderRadius: 6, backgroundColor: "rgba(0,0,0,0.6)", paddingHorizontal: 6, paddingVertical: 2 },
  kindText: { color: "#fff", fontSize: 10, fontFamily: family.bold },
  badge: {
    position: "absolute",
    right: 6,
    top: 6,
    width: 24,
    height: 24,
    borderRadius: 8,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: palette.accentInk, fontSize: 12, fontFamily: family.bold },
});
