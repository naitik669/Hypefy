import { createElement, useEffect, useImperativeHandle, useLayoutEffect, useSyncExternalStore, type ReactNode, type Ref } from "react";

/**
 * The parts of a phone a screen from apps/mobile/app stands on, swapped for
 * plain ones, so the screen itself can be run in jsdom.
 *
 * Android's Back is the part worth care. A Modal is its own window: while one
 * is up it takes Back (onRequestClose) and the app's listeners never hear it.
 * Otherwise the listeners are asked newest first until one says it dealt with
 * it, and if none does the navigator leaves the screen.
 */
type Props = Record<string, unknown> & { children?: ReactNode };
type Heard = () => boolean | null | undefined;

const backs: Heard[] = [];
const windows: { close?: () => void }[] = [];
const tabTaps = new Set<() => void>();
const focus = { on: true, listeners: new Set<() => void>() };

export const phone = {
  /** Where the router was sent: ["push", href], ["replace", href], ["back"]. */
  went: [] as unknown[][],
  /** Times the navigator itself took Back, which loses the screen. */
  left: 0,
  alerts: [] as string[],
  /** What each list was told to scroll to. */
  scrolled: [] as unknown[],
  /** Android's own Back button or gesture. */
  back() {
    const top = windows.at(-1);
    if (top) return void top.close?.();
    for (const heard of [...backs].reverse()) if (heard()) return;
    phone.left += 1;
  },
  /** This screen's own tab, tapped in the bottom bar. */
  tapTab() {
    tabTaps.forEach((heard) => heard());
  },
  /** Another screen opens on top of this one, or closes again. */
  setFocused(on: boolean) {
    focus.on = on;
    focus.listeners.forEach((l) => l());
  },
  reset() {
    phone.went.length = 0;
    phone.left = 0;
    phone.alerts.length = 0;
    phone.scrolled.length = 0;
    backs.length = 0;
    windows.length = 0;
    focus.on = true;
  },
};

function box({ children, accessibilityLabel, onLayout }: Props) {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  useEffect(() => {
    // Told after the whole screen is drawn, as a phone tells it.
    if (onLayout) queueMicrotask(() => (onLayout as (e: unknown) => void)({ nativeEvent: { layout: { width: 390, height: 300 } } }));
    // Measured once, as it is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createElement("div", { "aria-label": accessibilityLabel as string }, children);
}
const nothing = () => null;

export function reactNative() {
  class Value {
    setValue() {}
    stopAnimation() {}
    interpolate() {
      return 0;
    }
  }
  type Done = (r: { finished: boolean }) => void;
  const run = () => ({ start: (done?: Done) => done?.({ finished: true }), stop() {} });
  return {
    ActivityIndicator: () => createElement("i", null, "loading"),
    AccessibilityInfo: { addEventListener: () => ({ remove() {} }), isReduceMotionEnabled: async () => false },
    Alert: { alert: (title: string) => void phone.alerts.push(title) },
    Animated: { Value, View: box, timing: run, parallel: run },
    BackHandler: {
      addEventListener(_: string, heard: Heard) {
        backs.push(heard);
        return { remove: () => void backs.splice(backs.indexOf(heard), 1) };
      },
    },
    Easing: { bezier: () => null, linear: null },
    FlatList: function FlatList({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ref }: Props & { ref?: Ref<unknown> }) {
      useImperativeHandle(ref, () => ({ scrollToOffset: (to: unknown) => void phone.scrolled.push(to) }));
      const rows = data as unknown[];
      return createElement(
        "div",
        null,
        ListHeaderComponent as ReactNode,
        rows.length
          ? rows.map((item, index) =>
              createElement("div", { key: (keyExtractor as (i: unknown) => string)(item) }, (renderItem as (r: unknown) => ReactNode)({ item, index })),
            )
          : (ListEmptyComponent as ReactNode),
      );
    },
    Image: nothing,
    KeyboardAvoidingView: box,
    Modal: function Modal({ visible, onRequestClose, children }: Props) {
      useLayoutEffect(() => {
        if (!visible) return;
        const mine = { close: onRequestClose as () => void };
        windows.push(mine);
        return () => void windows.splice(windows.indexOf(mine), 1);
      }, [visible, onRequestClose]);
      return visible ? createElement("div", { role: "dialog" }, children) : null;
    },
    PanResponder: { create: () => ({ panHandlers: {} }) },
    Platform: { OS: "android" },
    Pressable: ({ children, onPress, disabled, accessibilityLabel }: Props) =>
      createElement(
        "button",
        { onClick: onPress as never, disabled: !!disabled, "aria-label": accessibilityLabel as string },
        typeof children === "function" ? (children as (s: unknown) => ReactNode)({ pressed: false }) : children,
      ),
    ScrollView: box,
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
    Text: ({ children }: Props) => createElement("span", null, children),
    TextInput: ({ value, onChangeText, accessibilityLabel }: Props) =>
      createElement("input", {
        value: (value as string) ?? "",
        onChange: (e: { target: { value: string } }) => (onChangeText as (t: string) => void)(e.target.value),
        "aria-label": accessibilityLabel as string,
      }),
    View: box,
    useWindowDimensions: () => ({ width: 390, height: 800 }),
  };
}

export function expoRouter(params: () => Record<string, string> = () => ({})) {
  const go = (how: string) => (to?: unknown) => void phone.went.push(to === undefined ? [how] : [how, to]);
  return {
    router: { push: go("push"), replace: go("replace"), back: go("back"), canGoBack: () => true },
    useLocalSearchParams: params,
    /** As expo-router's own: a list goes to its top when its tab is tapped while it is in front. */
    useScrollToTop(list: { current: { scrollToOffset(to: unknown): void } | null }) {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      useEffect(() => {
        const heard = () => void (focus.on && list.current?.scrollToOffset({ offset: 0, animated: true }));
        tabTaps.add(heard);
        return () => void tabTaps.delete(heard);
      }, [list]);
    },
    useFocusEffect(effect: () => void | (() => void)) {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      const on = useSyncExternalStore((l) => (focus.listeners.add(l), () => focus.listeners.delete(l)), () => focus.on);
      // eslint-disable-next-line react-hooks/rules-of-hooks
      useEffect(() => (on ? effect() : undefined), [on, effect]);
    },
  };
}

/** Every icon is nothing. A Proxy will not do: vitest asks a mock for its names. */
export const icons = (...names: string[]) => Object.fromEntries(names.map((n) => [n, nothing]));
export const drawsNothing = nothing;

/** The button a label or its words name. */
export function button(host: ParentNode, name: string): HTMLButtonElement {
  const all = [...host.querySelectorAll("button")];
  const found = all.find((b) => b.getAttribute("aria-label") === name) ?? all.find((b) => b.textContent === name);
  if (!found) throw new Error(`No "${name}" button in: ${host.textContent}`);
  return found;
}

export function type(host: ParentNode, label: string, text: string): void {
  const input = [...host.querySelectorAll("input")].find((i) => i.getAttribute("aria-label") === label);
  if (!input) throw new Error(`No "${label}" box`);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
