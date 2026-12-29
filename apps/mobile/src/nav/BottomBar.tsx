import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Alert, Animated, Pressable, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { router, type Tabs } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { layout } from "@hypefy/tokens";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { PHOSPHOR_PATHS, PHOSPHOR_VIEW_BOX, type PhosphorIconName, type PhosphorWeight } from "@/phosphor-paths";
import { NAV_MS } from "@/motion/figures";
import { useGlide } from "@/motion/Slide";
import { family, palette } from "@/theme";
import { SAVED_PROFILE_COLUMNS } from "@hypefy/core/account-list";
import { tolerate } from "@hypefy/core/query";
import { secureSessionStore } from "@/session-store";
import { keepSession, otherAccounts, readSaved, switchTo } from "@/accounts/saved";
import { loadInbox } from "@/messages/load";
import { chatStream } from "@/messages/stream";
import { chatLevels } from "@/vault/api";
import { onLevels, openOnly } from "@/vault/level-news";
import { HOLD_MS, holdMenu, tileAt, tilePoints, type Layout } from "@/nav/hold";
import { CREATE_ITEMS, HOME_ITEMS, accountItems, recentChats, type Choice } from "@/nav/hold-items";
import { BAR_ORDER, askUnread, loadBarProfile, routeOf, unreadLabel, type BarProfile } from "./bar";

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
 *
 * Hold any of four slots, slide to an option and let go to choose it, as
 * on the web: Home's shortcuts, your recent chats on Messages, what to make
 * on +, and your other accounts on your photo (nav/hold.ts, HoldMenu.tsx).
 * A tap still does what the web's tap does.
 */

/** The slots' sizes (styles.item and styles.create below). */
const ITEM = { width: 48, height: 48 };
const CREATE = { width: 68, height: 44 };

/** -translate-y-0.5 scale-105, and the pill's w-1 and w-4. */
const LIFT = { y: -2, scale: 1.05 };
const DOT = { off: 4, on: 16 };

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
  // Grown by scale, not width: width cannot run on the native side, and a
  // tab change is when the JS thread is busiest.
  const on = useGlide(active ? 1 : 0, NAV_MS);
  const scaleX = on.interpolate({ inputRange: [0, 1], outputRange: [DOT.off / DOT.on, 1] });
  return <Animated.View style={[styles.dot, styles.dotOn, { opacity: on, transform: [{ scaleX }] }]} />;
}

/** The icon rises 2 and grows to 1.05 as its tab opens (the web's duration-300). */
function Lift({ active, style, children }: { active: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const on = useGlide(active ? 1 : 0, NAV_MS);
  const translateY = on.interpolate({ inputRange: [0, 1], outputRange: [0, LIFT.y] });
  const scale = on.interpolate({ inputRange: [0, 1], outputRange: [1, LIFT.scale] });
  return <Animated.View style={[style, { transform: [{ translateY }, { scale }] }]}>{children}</Animated.View>;
}

export function BottomBar({ state, emitter, navigateToTab, insets }: BarProps) {
  const [me, setMe] = useState<BarProfile | null>(null);
  const [unread, setUnread] = useState(0);
  const [recents, setRecents] = useState<Choice[]>([]);
  /** Chats you locked or unlocked while this was up: each reads the recents again. */
  const [moves, setMoves] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const here = state.routes[state.index]?.name;
  const { width } = useWindowDimensions();

  // Every session this phone signs in with is kept for switching, and kept
  // fresh as its tokens rotate (web SavedAccountSync + saveSession).
  useEffect(() => {
    const keep = (session: Parameters<typeof keepSession>[1] | null) => {
      if (!session) return;
      setUserId(session.user.id);
      // After the callback returns: supabase-js holds its lock during it.
      setTimeout(() => {
        void (async () => {
          // A profile that can't be read keeps what was known (core withSession).
          const read = await supabase.from("profiles").select(SAVED_PROFILE_COLUMNS).eq("id", session.user.id).maybeSingle();
          await keepSession(secureSessionStore, session, (tolerate(read, "profile for the switcher") ?? null) as never);
        })();
      }, 0);
    };
    void supabase.auth.getSession().then((got) => keep(got.data.session));
    const watch = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION" || event === "USER_UPDATED") keep(session);
    });
    return () => watch.data.subscription.unsubscribe();
  }, []);

  // The chats behind a hold on Messages, read ahead so the menu is ready
  // the moment the hold completes (the web reads them during the hold).
  useEffect(() => {
    if (!userId) return;
    let live = true;
    void loadInbox(supabase as never, userId)
      .then((rows) => live && setRecents(recentChats(rows)))
      .catch(() => {
        /* no shortcuts this time; the tab still opens Messages */
      });
    return () => {
      live = false;
    };
  }, [userId, here, moves]);

  /*
   * A chat that is locked or hidden leaves the hold menu at once, by the
   * levels alone, and the menu is read again to fill its place. The server
   * is asked for them when one of your own chat rows changes, which is how a
   * chat locked on another device is heard of.
   */
  useEffect(
    () =>
      onLevels(({ levels, moved }) => {
        setRecents((now) => openOnly(now, (c) => c.chat, levels));
        if (moved) setMoves((n) => n + 1);
      }),
    [],
  );

  useEffect(() => {
    let live = true;
    void loadBarProfile(supabase as never).then((p) => live && setMe(p));
    return () => {
      live = false;
    };
  }, []);

  // Asked again whenever the tab changes, so opening a chat and coming back
  // is reflected, and as messages come. Standing on Messages shows no badge,
  // as on the web. A count that could not be asked for stays as it was.
  const asks = useRef(0);
  const countUnread = useCallback(async () => {
    const turn = ++asks.current;
    const n = await askUnread(supabase as never);
    if (n !== null && turn === asks.current) setUnread(n);
  }, []);
  useEffect(() => {
    if (here !== "messages") void countUnread();
    return chatStream.on(({ chats }) => {
      if (here !== "messages") void countUnread();
      if (chats) void chatLevels(supabase as never).catch(() => {});
    });
  }, [here, countUnread]);

  function go(name: string) {
    const route = state.routes.find((r) => r.name === name);
    if (!route) return;
    const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (here !== name && !event.defaultPrevented) navigateToTab(route.key);
  }

  const badge = here === "messages" ? null : unreadLabel(unread);

  /**
   * The hold completed: raise the slot's menu over it. Where the slot is
   * comes from the press itself (the finger's place on screen less its
   * place in the slot), so nothing has to be measured.
   */
  function raise(e: GestureResponderEvent, size: { width: number; height: number }, choices: Choice[], layout: Layout, label: string) {
    if (choices.length === 0) return;
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    const anchor = { x: pageX - locationX, y: pageY - locationY, ...size };
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const from = { x: anchor.x + size.width / 2, y: anchor.y + size.height / 2 };
    holdMenu.set({ items: choices, points: tilePoints(layout, anchor, choices.length, width), from, layout, at: null, label });
  }

  async function raiseAccounts(e: GestureResponderEvent) {
    // The event is read now: React Native reuses it once this returns.
    const at = { ...e, nativeEvent: { ...e.nativeEvent } } as GestureResponderEvent;
    const others = otherAccounts(await readSaved(secureSessionStore), userId);
    raise(at, ITEM, accountItems(others), "stack", "Switch account");
  }

  /** The finger moves with the menu up: light the tile under it. */
  function follow(e: GestureResponderEvent) {
    const open = holdMenu.get();
    if (!open) return;
    const at = tileAt(open.points, e.nativeEvent.pageX, e.nativeEvent.pageY);
    if (at !== open.at) {
      if (at !== null) void Haptics.selectionAsync();
      holdMenu.set({ ...open, at });
    }
  }

  /** Let go: choose what is under the finger, or nothing. */
  function letGo() {
    const open = holdMenu.get();
    holdMenu.set(null);
    if (!open || open.at === null) return;
    void choose(open.items[open.at] as Choice);
  }

  function cancel() {
    holdMenu.set(null);
  }

  async function choose(c: Choice) {
    if (c.account) {
      const done = await switchTo(supabase.auth, secureSessionStore, c.account);
      if (done === "expired") {
        Alert.alert("That account was signed out", "Sign in to it again to add it back.");
        return;
      }
      // Everything on screen was drawn for the account you were on.
      router.replace("/");
      return;
    }
    if (c.chat) {
      router.push({ pathname: "/messages/[id]", params: { id: c.chat } });
      return;
    }
    if (c.href) router.push(c.href as never);
  }

  /** What a slot needs to answer a hold. */
  const holds = (onHold: (e: GestureResponderEvent) => void) => ({
    delayLongPress: HOLD_MS,
    onLongPress: onHold,
    onTouchMove: follow,
    onTouchEnd: letGo,
    onTouchCancel: cancel,
  });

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
              accessibilityHint="Hold for what to make"
              {...holds((e) => raise(e, CREATE, CREATE_ITEMS, "arc", "What to create"))}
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
              accessibilityHint="Hold to switch account"
              accessibilityState={{ selected: active }}
              onPress={() => go(name)}
              {...holds((e) => void raiseAccounts(e))}
              style={({ pressed }) => [styles.item, pressed && styles.pressed]}
            >
              <Lift active={active} style={[styles.photo, active ? styles.photoOn : styles.photoOff]}>
                <Avatar name={me?.name ?? ""} hue={me?.hue ?? 200} src={me?.avatarUrl} size={28} radius={9} />
                {!active && <View style={styles.dim} />}
              </Lift>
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
            {...(slot === "/home"
              ? holds((e) => raise(e, ITEM, HOME_ITEMS, "stack", "Home shortcuts"))
              : slot === "/messages"
                ? holds((e) => raise(e, ITEM, recents, "stack", "Recent chats"))
                : {})}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
          >
            <Lift active={active}>
              <Glyph name={ICON[slot]} weight={active ? "fill" : "regular"} color={active ? palette.foreground : palette.faint} size={26} />
              {slot === "/messages" && badge && (
                <View style={styles.badge} accessibilityLabel={`${unread} unread ${unread === 1 ? "conversation" : "conversations"}`}>
                  <Text style={styles.badgeText}>{badge}</Text>
                </View>
              )}
            </Lift>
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
  dot: { height: 4, borderRadius: 2 },
  dotOn: { width: 16, backgroundColor: palette.accent },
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
  photoOn: { borderWidth: 2, borderColor: "rgba(163, 230, 53, 0.7)", borderRadius: 11 },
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
