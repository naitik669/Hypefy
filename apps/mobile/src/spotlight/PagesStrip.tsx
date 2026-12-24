import { ScrollView, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ChevronDown, Music, Plus } from "lucide-react-native";
import { pageText } from "@hypefy/core/page-look";
import type { DiaryEntry } from "@hypefy/core/spotlight";
import { Avatar } from "@/avatar";
import { family, palette } from "@/theme";
import type { Me } from "@/spotlight/load";
import { STRIP, triggerFaces } from "@/spotlight/strip";

/**
 * Today's UpDates across the top of Messages (web PagesStrip): a row of
 * faces, each with what they wrote over it as a thought. Yours first, or
 * your face with a plus to write one; then everyone else's, the unread
 * ones first. A tap opens Spotlight on that page; yours opens the
 * composer here.
 *
 * `others` comes already in story order (core storyOrder), worked out by
 * the screen from this device's seen pages, so the row and Spotlight agree
 * about who is new.
 */
export function PagesStrip({
  mine,
  others,
  me,
  onCompose,
}: {
  mine: DiaryEntry | null;
  others: DiaryEntry[];
  me: Me | null;
  onCompose: () => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {mine ? (
        <Cell page={mine} label="You" onPress={onCompose} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="Write your UpDate" onPress={onCompose} style={styles.cell}>
          <Bubble faint>add yours…</Bubble>
          <View>
            <Avatar name={me?.name ?? "You"} hue={me?.hue ?? 280} size={STRIP.face} src={me?.avatarUrl ?? null} />
            <View style={styles.plus}>
              <Plus size={14} strokeWidth={3.2} color={palette.accentInk} />
            </View>
            <Dots faint />
          </View>
          <Text style={styles.name} numberOfLines={1}>
            You
          </Text>
        </Pressable>
      )}
      {others.map((p) => (
        <Cell
          key={p.userId}
          page={p}
          onPress={() => router.push({ pathname: "/messages/spotlight", params: { page: p.userId } })}
        />
      ))}
    </ScrollView>
  );
}

function Cell({ page, label, onPress }: { page: DiaryEntry; label?: string; onPress: () => void }) {
  const name = label ?? page.name.split(" ")[0];
  const said = pageText(page.text);
  return (
    <Pressable
      accessibilityRole={label ? "button" : "link"}
      accessibilityLabel={label ? `Your UpDate: ${said}. Edit` : `${page.name}'s UpDate: ${said}`}
      onPress={onPress}
      style={({ pressed }) => [styles.cell, pressed && styles.pressed]}
    >
      <Bubble track={!!page.track}>{said}</Bubble>
      <View>
        <Avatar name={page.name} hue={page.hue} size={STRIP.face} src={page.avatarUrl} />
        <Dots />
      </View>
      <Text style={styles.name} numberOfLines={1}>
        {name}
      </Text>
    </Pressable>
  );
}

/** What they wrote, as a thought over their face: two lines, always two lines tall. */
function Bubble({ children, faint = false, track = false }: { children: string; faint?: boolean; track?: boolean }) {
  return (
    <View style={[styles.bubble, faint ? styles.bubbleFaint : styles.bubbleOn, track && styles.bubbleSong]}>
      <Text style={[styles.bubbleText, faint && styles.bubbleTextFaint]} numberOfLines={2}>
        {children}
      </Text>
      {track && (
        <View style={styles.songMark}>
          <Music size={9} color={palette.accent} />
        </View>
      )}
    </View>
  );
}

/** The two dots down the face's right edge (ThoughtDots side="right"). */
function Dots({ faint = false }: { faint?: boolean }) {
  const fill = faint ? palette.surface : palette.elevated;
  return (
    <>
      <View style={[styles.dot, { right: -7, top: 8, width: 10, height: 10, backgroundColor: fill }]} />
      <View style={[styles.dot, { right: -1, top: 17, width: 6, height: 6, backgroundColor: fill }]} />
    </>
  );
}

/**
 * The chip that opens and shuts the row (web PagesTrigger): the faces of
 * the first two people with a page, or yours, and a chevron.
 */
export function PagesTrigger({
  open,
  pages,
  me,
  onToggle,
}: {
  open: boolean;
  pages: DiaryEntry[];
  me: Me | null;
  onToggle: () => void;
}) {
  const faces = triggerFaces(pages, me ?? undefined);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`UpDates, ${pages.length} today. ${open ? "Hide" : "Show"}`}
      onPress={onToggle}
      style={[styles.trigger, open ? styles.triggerOn : styles.triggerOff]}
    >
      {faces.map((f, i) => (
        <View key={f.key} style={[styles.chipFace, { borderColor: open ? "#232323" : palette.surface }, i > 0 && styles.chipFaceOverlap]}>
          <Avatar name={f.name} hue={f.hue} size={STRIP.chipFace} src={f.avatarUrl} />
        </View>
      ))}
      <View style={open && styles.flip}>
        <ChevronDown size={14} strokeWidth={2.8} color={open ? palette.foreground : palette.muted} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { gap: 16, paddingLeft: STRIP.gutter, paddingRight: 16, paddingTop: 12, paddingBottom: 6 },
  cell: { width: STRIP.cell, alignItems: "flex-start" },
  pressed: { transform: [{ scale: 0.95 }] },
  bubble: {
    zIndex: 10,
    width: STRIP.bubble,
    marginBottom: -STRIP.overlap,
    paddingTop: 8,
    paddingLeft: 8,
    paddingRight: 8,
    paddingBottom: STRIP.overlap + 3,
    borderRadius: 15,
  },
  bubbleOn: { backgroundColor: palette.elevated },
  bubbleFaint: { backgroundColor: palette.surface },
  bubbleSong: { paddingRight: 16 },
  // Always two lines tall (min-height 2.5em at 11px / 1.25).
  bubbleText: { minHeight: 27.5, textAlign: "center", fontFamily: family.semibold, fontSize: 11, lineHeight: 13.75, color: "rgba(250,250,250,0.9)" },
  bubbleTextFaint: { color: palette.faint },
  songMark: { position: "absolute", right: 6, top: 8 },
  plus: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 21,
    height: 21,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.accent,
    borderWidth: 2,
    borderColor: palette.background,
  },
  dot: { position: "absolute", borderRadius: 999 },
  name: { width: STRIP.face, marginTop: 6, textAlign: "center", fontFamily: family.semibold, fontSize: 11, color: palette.muted },
  trigger: { marginLeft: "auto", height: 32, flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "center", borderRadius: 14, paddingLeft: 6, paddingRight: 4 },
  triggerOn: { backgroundColor: "rgba(255,255,255,0.10)" },
  triggerOff: { backgroundColor: palette.surface },
  chipFace: { borderRadius: 8, borderWidth: 2 },
  chipFaceOverlap: { marginLeft: -8 },
  flip: { transform: [{ rotate: "180deg" }] },
});
