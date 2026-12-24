import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import type { ChatTheme } from "@hypefy/core/chat-looks";
import { readBorder } from "@hypefy/core/css-paint";
import { Sheet } from "@/library/Sheet";
import { ChatDecor } from "@/messages/ChatDecor";
import { themesOffered } from "@/messages/info";
import { Paint } from "@/ui/Paint";
import { family, palette } from "@/theme";

/**
 * Pick a theme for this chat: the web's ChatThemePicker. Everyone in the
 * chat sees it, and the server prints who changed it.
 *
 * Forced by the platform, and so different here: **only the themes you can
 * use are offered.** The web also lists locked ones with their price or
 * "Premium" and takes them on the spot. Nothing can be bought inside the
 * app (Play's rules), and the feature registry marks buying as not to be
 * mentioned on a native app at all (purchase.unmentionableOn), so a locked
 * tile with a price would be exactly that mention. The current theme is
 * always shown, even if it is one you could not pick yourself.
 */
export function ThemePicker({
  open,
  onClose,
  current,
  isPremium,
  owned,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  current: string | null;
  isPremium: boolean;
  owned: string[];
  /** Sets it; resolves to whether it took, so the sheet can close. */
  onPick: (id: string | null) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const offered = themesOffered(current, isPremium, owned);

  async function pick(id: string | null) {
    if (busy || id === current) return;
    setBusy(id ?? "none");
    const took = await onPick(id);
    setBusy(null);
    if (took) onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Chat theme">
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.lead}>Everyone in this chat sees the theme you pick.</Text>
        <View style={styles.grid}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: current === null }}
            onPress={() => void pick(null)}
            style={({ pressed }) => [styles.tile, styles.defaultTile, current === null && styles.tileOn, pressed && styles.pressed]}
          >
            <PreviewBubbles />
            <Text style={styles.label}>Default</Text>
            {current === null && <Selected />}
          </Pressable>
          {offered.map((t) => (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              accessibilityState={{ selected: current === t.id }}
              onPress={() => void pick(t.id)}
              style={({ pressed }) => [
                styles.tile,
                current === t.id && styles.tileOn,
                busy === t.id && styles.busy,
                pressed && styles.pressed,
              ]}
            >
              <Paint css={t.background} clip={styles.tileClip} />
              <PreviewBubbles theme={t} />
              <Text style={[styles.label, styles.labelOnTheme]}>{t.label}</Text>
              {current === t.id && <Selected />}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </Sheet>
  );
}

function Selected() {
  return (
    <View style={styles.selected}>
      <Check size={12} strokeWidth={3} color={palette.accentInk} />
    </View>
  );
}

/** Two tiny bubbles in the theme's colours (web PreviewBubbles). */
function PreviewBubbles({ theme }: { theme?: ChatTheme }) {
  return (
    <View style={styles.previews}>
      <Small side="theirs" theme={theme} words="hey!" />
      <Small side="mine" theme={theme} words="see you at 8" />
    </View>
  );
}

function Small({ side, theme, words }: { side: "mine" | "theirs"; theme?: ChatTheme; words: string }) {
  const mine = side === "mine";
  const look = theme ? theme[side] : null;
  const border = look ? readBorder(look.border) : null;
  const corners = mine ? styles.smallMine : styles.smallTheirs;
  return (
    <View
      style={[
        styles.small,
        corners,
        !look && (mine ? styles.smallDefaultMine : styles.smallDefaultTheirs),
        border && { borderWidth: border.width, borderColor: border.color, borderStyle: border.style },
      ]}
    >
      {look && <Paint css={look.background} clip={corners} />}
      {mine && theme?.decor && <ChatDecor decor={theme.decor} mine />}
      <Text
        style={[
          styles.smallText,
          { color: look ? look.color : mine ? palette.accentInk : palette.foreground },
          look?.fontFamily?.includes("monospace") && styles.mono,
        ]}
      >
        {words}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingBottom: 16 },
  lead: { marginTop: -4, marginBottom: 12, fontFamily: family.normal, fontSize: 12, color: palette.muted },
  // grid-cols-2 gap-3; each h-32 rounded-2xl border-2 p-2.5, words at the foot.
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  tile: {
    width: "47.9%",
    flexGrow: 1,
    height: 128,
    justifyContent: "flex-end",
    overflow: "hidden",
    borderRadius: 16,
    borderWidth: 2,
    borderColor: palette.border,
    padding: 10,
  },
  tileClip: { borderRadius: 14 },
  defaultTile: { backgroundColor: palette.background },
  tileOn: { borderColor: palette.accent },
  busy: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }] },
  label: { marginTop: 8, fontFamily: family.bold, fontSize: 12, color: palette.foreground },
  labelOnTheme: { color: "#ffffff" },
  selected: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  previews: { gap: 12, paddingTop: 16 },
  // rounded-xl with the sender's corner rounded-sm, px-2.5 py-1, text-[10px] medium.
  small: { overflow: "visible", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  smallMine: { alignSelf: "flex-end", borderRadius: 12, borderBottomRightRadius: 2 },
  smallTheirs: { alignSelf: "flex-start", borderRadius: 12, borderBottomLeftRadius: 2 },
  smallDefaultMine: { backgroundColor: palette.accent },
  smallDefaultTheirs: { backgroundColor: palette.surface },
  smallText: { fontFamily: family.medium, fontSize: 10 },
  mono: { fontFamily: "monospace" },
});
