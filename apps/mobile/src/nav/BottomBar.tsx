import { useEffect, useState, type ComponentProps } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, type Tabs } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { layout } from "@hypefy/tokens";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { PHOSPHOR_PATHS, PHOSPHOR_VIEW_BOX, type PhosphorIconName, type PhosphorWeight } from "@/phosphor-paths";
import { family, palette } from "@/theme";
import { BAR_ORDER, loadBarProfile, loadUnread, routeOf, unreadLabel, type BarProfile } from "./bar";

/**
 * The bottom bar, drawn as the web's BottomNav draws it on a phone: Home,
 * Messages, the raised lime create button in the middle, Shots, then your
 * own photo. No labels — the web has none — and the active tab is a filled
 * white icon lifted 2px with a short lime pill under it.
 *
 * Differences forced by the platform, each the nearest exact equivalent:
 *  - `brightness-90` on the resting photo: React Native has no filter, so
 *    it is a 10% black layer over the photo, which is what brightness(0.9)
 *    does to an opaque pixel.
 *  - `shadow-md` on the create button is one native shadow, not two.
 *  - The web's hold menus (shortcuts on Home, recent chats on Messages,
 *    what to make on +, account switcher on Profile) are not here yet; a
 *    tap does what the web's tap does.
 */

type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

const ICON: Record<"/home" | "/messages" | "/shots", PhosphorIconName> = {
  "/home": "House",
  "/messages": "Chat",
  "/shots": "Lightning",
};

function Glyph({ name, weight, color, size }: { name: PhosphorIconName; weight: PhosphorWeight; color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox={PHOSPHOR_VIEW_BOX}>
      {PHOSPHOR_PATHS[name][weight].map((d) => (
        <Path key={d} d={d} fill={color} />
      ))}
    </Svg>
  );
}

/** Active indicator: a tiny dot that grows into a short accent pill (h-1, w-1 / w-4). */
function NavDot({ active }: { active: boolean }) {
  return <View style={[styles.dot, active ? styles.dotOn : styles.dotOff]} />;
}

export function BottomBar({ state, emitter, navigateToTab, insets }: BarProps) {
  const [me, setMe] = useState<BarProfile | null>(null);
  const [unread, setUnread] = useState(0);
  const here = state.routes[state.index]?.name;

  useEffect(() => {
    let live = true;
    void loadBarProfile(supabase as never).then((p) => live && setMe(p));
    return () => {
      live = false;
    };
  }, []);

  // Asked again whenever the tab changes, so opening a chat and coming
  // back is reflected. Standing on Messages shows no badge, as on the web.
  useEffect(() => {
    let live = true;
    if (here !== "messages") void loadUnread(supabase as never).then((n) => live && setUnread(n));
    return () => {
      live = false;
    };
  }, [here]);

  function go(name: string) {
    const route = state.routes.find((r) => r.name === name);
    if (!route) return;
    const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (here !== name && !event.defaultPrevented) navigateToTab(route.key);
  }

  const badge = here === "messages" ? null : unreadLabel(unread);

  return (
    <View style={[styles.bar, { height: layout.navHeight + Math.max(0, insets.bottom), paddingBottom: Math.max(0, insets.bottom) }]}>
      {BAR_ORDER.map((slot) => {
        if (slot === "create") {
          return (
            <Pressable
              key={slot}
              accessibilityRole="button"
              accessibilityLabel="Create"
              onPress={() => router.push("/create")}
              style={({ pressed }) => [styles.create, pressed && styles.pressed]}
            >
              <Glyph name="Plus" weight="bold" color={palette.accentInk} size={26} />
            </Pressable>
          );
        }
        const name = routeOf(slot);
        const active = here === name;
        if (slot === "/profile") {
          return (
            <Pressable
              key={slot}
              accessibilityRole="button"
              accessibilityLabel="Profile"
              accessibilityState={{ selected: active }}
              onPress={() => go(name)}
              style={({ pressed }) => [styles.item, pressed && styles.pressed]}
            >
              <View style={[styles.photo, active ? styles.photoOn : styles.photoOff]}>
                <Avatar name={me?.name ?? ""} hue={me?.hue ?? 200} src={me?.avatarUrl} size={28} radius={9} />
                {!active && <View style={styles.dim} />}
              </View>
              <NavDot active={active} />
            </Pressable>
          );
        }
        return (
          <Pressable
            key={slot}
            accessibilityRole="button"
            accessibilityLabel={slot === "/home" ? "Home" : slot === "/messages" ? "Messages" : "Shots"}
            accessibilityState={{ selected: active }}
            onPress={() => go(name)}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
          >
            <View style={active && styles.lift}>
              <Glyph name={ICON[slot]} weight={active ? "fill" : "regular"} color={active ? palette.foreground : palette.faint} size={26} />
              {slot === "/messages" && badge && (
                <View style={styles.badge} accessibilityLabel={`${unread} unread ${unread === 1 ? "conversation" : "conversations"}`}>
                  <Text style={styles.badgeText}>{badge}</Text>
                </View>
              )}
            </View>
            <NavDot active={active} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // fixed bottom-0 h-[var(--nav-h)] justify-around border-t border-border/60 chrome-bar px-2 pb-[var(--sab)]
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingHorizontal: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(42, 42, 42, 0.6)",
    backgroundColor: "rgba(10, 10, 10, 0.96)",
  },
  // flex h-12 w-12 flex-col items-center justify-center gap-1
  item: { width: 48, height: 48, alignItems: "center", justifyContent: "center", gap: 4 },
  pressed: { transform: [{ scale: 0.9 }] },
  // -translate-y-0.5 scale-105
  lift: { transform: [{ translateY: -2 }, { scale: 1.05 }] },
  dot: { height: 4, borderRadius: 2 },
  dotOn: { width: 16, backgroundColor: palette.accent },
  dotOff: { width: 4, backgroundColor: "transparent" },
  // h-11 w-[68px] -translate-y-1.5 rounded-[20px] bg-accent shadow-md
  create: {
    height: 44,
    width: 68,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.accent,
    transform: [{ translateY: -6 }],
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  photo: { borderRadius: 9, overflow: "hidden" },
  // ring-2 ring-accent/70, lifted as the icons are
  photoOn: { borderWidth: 2, borderColor: "rgba(163, 230, 53, 0.7)", transform: [{ translateY: -2 }, { scale: 1.05 }], borderRadius: 11 },
  // opacity-80 (brightness-90 is the layer below)
  photoOff: { opacity: 0.8 },
  dim: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0, 0, 0, 0.1)" },
  // absolute -right-2 -top-1.5 h-[18px] min-w-[18px] rounded-full bg-danger px-1 ring-[3px] ring-background
  badge: {
    position: "absolute",
    right: -8 - 3,
    top: -6 - 3,
    minWidth: 18 + 6,
    height: 18 + 6,
    paddingHorizontal: 4 + 3,
    borderRadius: 12,
    borderWidth: 3,
    borderColor: palette.background,
    backgroundColor: palette.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  // text-[10px] font-black leading-none text-white
  badgeText: { color: "#ffffff", fontFamily: family.black, fontSize: 10, lineHeight: 12 },
});
