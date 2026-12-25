import { useSyncExternalStore } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Clapperboard, Image as ImageIcon, LibraryBig, Plus, Radio, Search, Settings, Zap } from "lucide-react-native";
import { Avatar } from "@/avatar";
import { Appear } from "@/motion/Appear";
import { RISE_LAG_MS, fanDelay } from "@/motion/figures";
import { family, palette } from "@/theme";
import { TILE, holdMenu, type HoldItem } from "@/nav/hold";

const GLYPH = {
  search: Search,
  library: LibraryBig,
  settings: Settings,
  post: ImageIcon,
  shot: Zap,
  show: Clapperboard,
  live: Radio,
  add: Plus,
} as const;

/**
 * The open hold menu, drawn over the whole screen (web NavHoldMenu's
 * portal). It takes no touches: the finger that opened it is still on the
 * tab, and the bar follows that finger and says which tile is under it.
 *
 * Different from the web, and why: the account list is a plain stack, not
 * the web's turning reel. Its reel exists for long lists on a thumb's
 * travel; past the five faces that fit, the phone shows the first five.
 */
export function HoldMenuHost() {
  const open = useSyncExternalStore(holdMenu.subscribe, holdMenu.get, holdMenu.get);
  if (!open) return null;
  const { items, points, from, layout, at, label } = open;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityLabel={label}>
      <Appear as="veil" style={styles.dim} />
      {items.map((item, i) => {
        const p = points[i];
        const on = at === i;
        return (
          <Appear
            key={item.key}
            // Create's options fly out of the button; a stack rises, the one nearest the thumb first.
            as={layout === "arc" ? "fan" : "rise"}
            from={layout === "arc" ? { x: from.x - p.x, y: from.y - p.y } : undefined}
            delay={layout === "arc" ? fanDelay(i, items.length) : i * RISE_LAG_MS}
            style={[styles.place, { left: p.x - TILE / 2, top: p.y - TILE / 2 }]}
          >
            {layout === "stack" && (
              <View style={[styles.label, styles.labelLeft, on && styles.labelOn]}>
                <Text style={[styles.labelText, on && styles.labelTextOn]} numberOfLines={1}>
                  {item.label}
                </Text>
              </View>
            )}
            <Tile item={item} on={on} />
            {layout === "arc" && (
              <Text style={[styles.arcLabel, on && styles.arcLabelOn]} numberOfLines={1}>
                {item.label}
              </Text>
            )}
          </Appear>
        );
      })}
    </View>
  );
}

function Tile({ item, on }: { item: HoldItem; on: boolean }) {
  const lit = on ? (item.tone === "danger" ? palette.danger : palette.accent) : null;
  const ink = on ? (item.tone === "danger" ? "#ffffff" : palette.accentInk) : palette.foreground;
  if (item.avatar) {
    return (
      <View style={[styles.face, on && { borderColor: palette.accent, transform: [{ scale: 1.1 }] }]}>
        <Avatar name={item.avatar.name} hue={item.avatar.hue} src={item.avatar.src} size={TILE - 4} radius={14} />
        {!!item.unread && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{item.unread > 9 ? "9+" : item.unread}</Text>
          </View>
        )}
      </View>
    );
  }
  const Glyph = GLYPH[item.icon ?? "add"];
  return (
    <View style={[styles.tile, lit ? { backgroundColor: lit, transform: [{ scale: 1.1 }] } : null]}>
      <Glyph size={22} strokeWidth={2.4} color={ink} />
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" },
  place: { position: "absolute", width: TILE, height: TILE, alignItems: "center", justifyContent: "center" },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
  },
  face: { borderRadius: 16, borderWidth: 2, borderColor: "transparent" },
  badge: {
    position: "absolute",
    right: -6,
    top: -6,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.danger,
  },
  badgeText: { fontFamily: family.black, fontSize: 10, color: "#ffffff" },
  label: { position: "absolute", maxWidth: 180, borderRadius: 10, backgroundColor: palette.elevated, paddingHorizontal: 10, paddingVertical: 5 },
  labelLeft: { right: TILE + 10 },
  labelOn: { backgroundColor: palette.foreground },
  labelText: { fontFamily: family.semibold, fontSize: 13, color: palette.foreground },
  labelTextOn: { color: palette.background },
  arcLabelOn: { color: palette.accent },
  arcLabel: { position: "absolute", top: TILE + 4, width: 90, textAlign: "center", fontFamily: family.semibold, fontSize: 12, color: palette.foreground },
});
