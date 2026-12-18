import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import Svg, { Defs, LinearGradient, Polygon, Stop } from "react-native-svg";
import { FOLDER_EMOJI, folderColorGroups, folderPaint, type Folder } from "@hypefy/core/folders";
import { Sheet } from "@/library/Sheet";
import { FolderArt } from "@/library/FolderArt";
import { draftName, type FolderDraft } from "@/library/edit";
import { palette, family } from "@/theme";

/**
 * Make a playlist, or change one: the web's FolderEditor — its name, emoji
 * and colour, with the tile redrawn as you choose. `onSubmit` answers true
 * when it worked, which closes the sheet; false keeps what was typed.
 * Given `onDelete`, the sheet also offers to delete it (the caller confirms).
 *
 * Forced by the platform: the colour lines page with a ScrollView's own
 * paging (one family per swipe, as the web's ColorPager), and each swatch
 * is an SVG squircle in the colour's own gradient (core folderPaint), where
 * the web clips a CSS gradient to a polygon.
 */
export function FolderEditor({
  open,
  onClose,
  title,
  submitLabel,
  initial,
  preview,
  onSubmit,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  submitLabel: string;
  initial: FolderDraft;
  preview?: Pick<Folder, "id" | "coverUrl" | "covers">;
  onSubmit: (draft: FolderDraft) => Promise<boolean>;
  onDelete?: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {/* Mounted only while open, so each opening starts from `initial`. */}
      {open ? <Form initial={initial} preview={preview} submitLabel={submitLabel} onSubmit={onSubmit} onDone={onClose} onDelete={onDelete} /> : null}
    </Sheet>
  );
}

function Form({
  initial,
  preview,
  submitLabel,
  onSubmit,
  onDone,
  onDelete,
}: {
  initial: FolderDraft;
  preview?: Pick<Folder, "id" | "coverUrl" | "covers">;
  submitLabel: string;
  onSubmit: (draft: FolderDraft) => Promise<boolean>;
  onDone: () => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const clean = draftName(draft);

  const submit = async () => {
    if (!clean || busy) return;
    setBusy(true);
    const ok = await onSubmit({ ...draft, name: clean });
    setBusy(false);
    if (ok) onDone();
  };

  return (
    <View style={styles.form}>
      <View style={styles.top}>
        <FolderArt
          folder={{ id: preview?.id ?? "new", emoji: draft.emoji, color: draft.color, coverUrl: preview?.coverUrl ?? null, covers: preview?.covers ?? [] }}
          size={80}
        />
        <TextInput
          autoFocus={!preview}
          value={draft.name}
          onChangeText={(v) => setDraft({ ...draft, name: v.slice(0, 40) })}
          placeholder="Playlist name"
          placeholderTextColor={palette.faint}
          accessibilityLabel="Playlist name"
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
          style={styles.name}
        />
      </View>

      <ColorPager value={draft.color} onChange={(k) => setDraft({ ...draft, color: k })} />

      <View style={styles.emoji} accessibilityRole="radiogroup" accessibilityLabel="Emoji">
        <Pressable
          accessibilityRole="radio"
          accessibilityLabel="No emoji"
          accessibilityState={{ selected: draft.emoji === null }}
          onPress={() => setDraft({ ...draft, emoji: null })}
          style={[styles.emojiCell, draft.emoji === null && styles.emojiOn]}
        >
          <Text style={styles.none}>None</Text>
        </Pressable>
        {FOLDER_EMOJI.map((e) => (
          <Pressable
            key={e}
            accessibilityRole="radio"
            accessibilityLabel={`Emoji ${e}`}
            accessibilityState={{ selected: draft.emoji === e }}
            onPress={() => setDraft({ ...draft, emoji: e })}
            style={[styles.emojiCell, draft.emoji === e && styles.emojiOn]}
          >
            <Text style={styles.emojiText}>{e}</Text>
          </Pressable>
        ))}
      </View>

      <Pressable accessibilityRole="button" disabled={!clean || busy} onPress={() => void submit()} style={[styles.submit, (!clean || busy) && styles.dim]}>
        {busy ? <ActivityIndicator color={palette.accentInk} /> : <Text style={styles.submitText}>{submitLabel}</Text>}
      </Pressable>
      {onDelete ? (
        <Pressable accessibilityRole="button" onPress={onDelete} style={styles.delete}>
          <Text style={styles.deleteText}>Delete folder</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The web's ColorPager: a family of colours a line, a swipe a line, dots below. */
function ColorPager({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  const groups = folderColorGroups();
  const { width } = useWindowDimensions();
  // The sheet's px-5 each side.
  const line = width - 40;
  const [page, setPage] = useState(() => Math.max(0, groups.findIndex((g) => g.colors.some((c) => c.key === value))));
  const scroller = useRef<ScrollViewInstance>(null);
  const size = Math.min(36, (line - 7 * 8 - 6) / 8);

  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Colour" style={styles.pager}>
      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: page * line, y: 0 }}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / line))}
        style={{ width: line }}
      >
        {groups.map((g) => (
          <View key={g.key} accessibilityLabel={g.label} style={[styles.line, { width: line }]}>
            {g.colors.map((c) => (
              <Swatch key={c.key} colorKey={c.key} label={c.label} selected={value === c.key} size={size} onPress={() => onChange(c.key)} />
            ))}
          </View>
        ))}
      </ScrollView>
      <View style={styles.dots}>
        {groups.map((g, i) => (
          <Pressable
            key={g.key}
            accessibilityRole="button"
            accessibilityLabel={`${g.label} colours`}
            onPress={() => {
              setPage(i);
              scroller.current?.scrollTo({ x: i * line, animated: true });
            }}
            style={styles.dotHit}
          >
            <View style={[styles.dot, i === page ? styles.dotOn : styles.dotOff]} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** |x|^4.5 + |y|^4.5 = 1, as the web's SquircleSwatch, in 0..100. */
const SQUIRCLE = Array.from({ length: 96 }, (_, i) => {
  const t = (i / 96) * Math.PI * 2;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const x = 50 + 50 * Math.sign(c) * Math.abs(c) ** (2 / 4.5);
  const y = 50 + 50 * Math.sign(s) * Math.abs(s) ** (2 / 4.5);
  return `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`;
}).join(" ");

function Swatch({ colorKey, label, selected, size, onPress }: { colorKey: string; label: string; selected: boolean; size: number; onPress: () => void }) {
  const p = folderPaint(colorKey);
  const id = `sw${colorKey}`;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{ width: size, height: size, transform: [{ scale: selected ? 1.1 : 1 }] }}
    >
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={id} x1={0.33} y1={0.03} x2={0.67} y2={0.97}>
            <Stop offset={0} stopColor={`hsl(${p.from.h}, ${p.from.s}%, ${p.from.l}%)`} />
            <Stop offset={1} stopColor={`hsl(${p.to.h}, ${p.to.s}%, ${p.to.l}%)`} />
          </LinearGradient>
        </Defs>
        <Polygon points={SQUIRCLE} fill={`url(#${id})`} />
        {/* The chosen one wears a white ring just inside its edge. */}
        {selected ? <Polygon points={SQUIRCLE} fill="none" stroke="#ffffff" strokeWidth={8} transform="translate(9 9) scale(0.82)" /> : null}
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // flex flex-col gap-5 pb-3
  form: { gap: 20, paddingBottom: 12 },
  top: { flexDirection: "row", alignItems: "center", gap: 16 },
  // border-b-2 border-border pb-1.5 text-lg extrabold
  name: { flex: 1, minWidth: 0, borderBottomWidth: 2, borderBottomColor: palette.border, paddingBottom: 6, paddingHorizontal: 0, color: palette.foreground, fontFamily: family.extrabold, fontSize: 18 },
  pager: { gap: 6 },
  // grid-cols-8 justify-items-center gap-2 px-[3px] py-1
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 3, paddingVertical: 4 },
  dots: { flexDirection: "row", justifyContent: "center", marginVertical: -4 },
  dotHit: { height: 24, paddingHorizontal: 4, justifyContent: "center" },
  dot: { height: 6, borderRadius: 3 },
  dotOn: { width: 16, backgroundColor: "rgba(255, 255, 255, 0.85)" },
  dotOff: { width: 6, backgroundColor: "rgba(255, 255, 255, 0.3)" },
  // grid-cols-7 gap-1, aspect-square rounded-full
  emoji: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  emojiCell: { width: "13.4%", aspectRatio: 1, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  emojiOn: { backgroundColor: "rgba(255, 255, 255, 0.15)", borderWidth: 2, borderColor: palette.accent },
  none: { color: palette.muted, fontFamily: family.bold, fontSize: 12 },
  emojiText: { fontSize: 20 },
  // h-12 rounded-pill bg-accent text-sm extrabold
  submit: { height: 48, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  submitText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 14 },
  dim: { opacity: 0.4 },
  delete: { marginTop: -8, height: 40, alignItems: "center", justifyContent: "center" },
  deleteText: { color: palette.danger, fontFamily: family.bold, fontSize: 14 },
});
