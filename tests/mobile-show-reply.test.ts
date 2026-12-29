import { readFileSync } from "node:fs";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Hyping and replying to a Show from its viewer (29 Dec 2026), as the web's
 * ShowViewer does. The real viewer, star, box and store are run, with React
 * Native's parts swapped for plain ones, a finger the test moves and a
 * database whose answers it gives out.
 */
type Props = Record<string, unknown> & { children?: ReactNode };
type Finger = { onPanResponderGrant: (e: unknown) => void; onPanResponderRelease: (e: unknown) => void };
type Live = { hyped: boolean; onHype: () => void };
const live = vi.hoisted(() => ({
  calls: [] as { fn: string; args: Record<string, unknown>; answer: (a: { data?: unknown; error?: unknown }) => void }[],
  finger: null as unknown,
  stack: null as unknown,
  hidden: new Set<() => void>(),
  lift: null as unknown,
}));

vi.mock("react-native", async () => {
  const { useImperativeHandle, useRef } = await import("react");
  const box = ({ children, accessibilityLabel, onLayout }: Props) => {
    const told = useRef(false);
    if (onLayout && !told.current) {
      told.current = true;
      queueMicrotask(() => (onLayout as (e: unknown) => void)({ nativeEvent: { layout: { width: 300, height: 600 } } }));
    }
    return createElement("div", { "aria-label": accessibilityLabel as string }, children);
  };
  class Value {
    setValue() {}
    interpolate() {
      return 0;
    }
  }
  const run = () => ({ start: (done?: () => void) => done?.(), stop() {} });
  const Text = ({ children }: Props) => createElement("span", null, children);
  return {
    ActivityIndicator: () => null,
    AccessibilityInfo: { isReduceMotionEnabled: async () => true, addEventListener: () => ({ remove() {} }) },
    Animated: { Value, View: box, Text, timing: run, parallel: run, sequence: run },
    Easing: { bezier: () => (t: number) => t },
    Keyboard: {
      dismiss: () => void ((document.activeElement as HTMLElement | null)?.blur(), live.hidden.forEach((f) => f())),
      addListener: (_: string, f: () => void) => (live.hidden.add(f), { remove: () => live.hidden.delete(f) }),
    },
    KeyboardAvoidingView: ({ children, enabled }: Props) => ((live.lift = enabled), createElement("div", null, children)),
    PanResponder: { create: (c: unknown) => ((live.finger = c), { panHandlers: {} }) },
    Pressable: ({ children, onPress, accessibilityLabel, accessibilityState, disabled }: Props) =>
      createElement(
        "button",
        { onClick: onPress as never, disabled: disabled as boolean, "aria-label": accessibilityLabel as string, "aria-pressed": (accessibilityState as { selected?: boolean } | undefined)?.selected },
        children,
      ),
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {}, flatten: (s: unknown) => s },
    Text,
    TextInput: ({ ref, value, onChangeText, onFocus, onBlur, onSubmitEditing, placeholder }: Props) => {
      const el = useRef<HTMLInputElement>(null);
      useImperativeHandle(ref as never, () => ({ blur: () => el.current?.blur() }));
      return createElement("input", {
        ref: el,
        value: value as string,
        placeholder: placeholder as string,
        onChange: (e: { target: { value: string } }) => (onChangeText as (t: string) => void)(e.target.value),
        onFocus: onFocus as never,
        onBlur: onBlur as never,
        onKeyDown: (e: { key: string }) => e.key === "Enter" && (onSubmitEditing as () => void)(),
      });
    },
    View: box,
  };
});
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return { router: {}, useLocalSearchParams: () => ({}), useFocusEffect: (f: () => () => void) => useEffect(f, [f]) };
});
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("expo-video", () => ({ VideoView: () => null, useVideoPlayer: () => ({}) }));
vi.mock("expo-haptics", () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock("lucide-react-native", () => {
  const none = () => null;
  return { ArrowUp: none, LayoutGrid: none, MoreHorizontal: none, X: none };
});
vi.mock("../apps/mobile/node_modules/react/index.js", () => import("react"));
vi.mock("../apps/mobile/node_modules/react/jsx-runtime.js", () => import("react/jsx-runtime"));
vi.mock("../apps/mobile/node_modules/react/jsx-dev-runtime.js", () => import("react/jsx-dev-runtime"));
const none = vi.hoisted(() => () => null);
vi.mock("../apps/mobile/src/glyphs", () => ({ HypeIcon: none }));
vi.mock("../apps/mobile/src/theme", () => ({ base: {}, palette: {}, type: {}, family: {}, radius: {} }));
vi.mock("../apps/mobile/src/avatar", () => ({ Avatar: none }));
vi.mock("../apps/mobile/src/safety/SafetyMenu", () => ({ SafetyMenu: none }));
vi.mock("../apps/mobile/src/own/ShowMenu", () => ({ ShowMenu: none }));
vi.mock("../apps/mobile/src/shows/ResultsSheet", () => ({ ResultsSheet: none }));
vi.mock("../apps/mobile/src/shows/LayerStack", () => ({ LayerStack: ({ live: l }: Props) => ((live.stack = l), null) }));
vi.mock("../apps/mobile/src/shows/reel", () => ({ loadReel: async () => null, recordView: async () => {} }));
vi.mock("../apps/mobile/src/shows/ring", () => ({ markWatched: () => {} }));
vi.mock("../apps/mobile/src/shows/embeds", () => ({ loadEmbeds: async () => ({}) }));
vi.mock("../apps/mobile/src/music/preview", () => ({ preview: { pause() {}, stop() {}, ensurePlaying() {} } }));
vi.mock("../apps/mobile/src/supabase", () => {
  const ask = (fn: string, args: Record<string, unknown>) => new Promise((ok) => live.calls.push({ fn, args, answer: (a) => ok({ data: null, error: null, ...a }) }));
  return {
    supabase: {
      rpc: ask,
      from: (table: string) => {
        const asked: Record<string, unknown> = {};
        const q = { eq: (c: string, v: unknown) => ((asked[c] = v), q), maybeSingle: () => ask(`select ${table}`, asked) };
        return { select: () => q };
      },
    },
  };
});

// By name, not by path: the website's type check would follow a path into the phone's own imports.
const at = (path: string) => import(/* @vite-ignore */ `../apps/mobile/${path}`);
const { OneShow } = await at("app/shows/[showId].tsx");
const marks = await at("src/feed/marks.ts");
const { currentToast, clearToast } = await at("src/ui/toast.ts");
const { REPLY_WORDS } = await at("src/shows/react.ts");

const SHOW = { id: "s1", user_id: "ann", media_url: "https://x/a.jpg", poster_url: null, trim_start: null, trim_end: null, caption: null, created_at: "2026-12-29T00:00:00Z", hype_count: 4, layers: [], song: null, author: { name: "Ann", username: "ann", hue: 1, avatarUrl: null } };
const did = { next: vi.fn(), prev: vi.fn(), close: vi.fn() };

let root: Root;
let box: HTMLElement;
const draw = (over: object = {}) =>
  act(async () => root.render(createElement(OneShow, { show: SHOW, idx: 0, total: 1, viewerId: "me", onNext: did.next, onPrev: did.prev, onClose: did.close, onBlocked: none, ...over })));
const input = () => box.querySelector("input")!;
const button = (label: string) => box.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const press = (label: string) => act(async () => button(label)!.click());
const called = (fn: string) => live.calls.filter((c) => c.fn === fn);
const answer = (fn: string, a: { data?: unknown; error?: unknown } = {}) => act(async () => called(fn).at(-1)!.answer(a));
const known = async (hyped: boolean, count = 4) => {
  await answer("select hypes", { data: hyped ? { id: "h" } : null });
  await answer("select shows", { data: { hype_count: count } });
};
const write = (text: string) =>
  act(async () => {
    input().focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), text);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
/** A press on the picture, from the right half, let go `dy` lower. */
const finger = (dy = 0) =>
  act(async () => {
    const f = live.finger as Finger;
    f.onPanResponderGrant({ nativeEvent: { pageX: 200, pageY: 100 } });
    await Promise.resolve();
    f.onPanResponderRelease({ nativeEvent: { pageX: 200, pageY: 100 + dy } });
  });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  live.calls.length = 0;
  live.hidden.clear();
  for (const f of Object.values(did)) f.mockReset();
  marks.belongTo(null);
  marks.belongTo("me");
  clearToast();
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the Hype star", () => {
  it("arrives lit when you had hyped it, with the count now, and a press takes it back", async () => {
    await draw();
    expect(called("select hypes")[0].args).toEqual({ user_id: "me", target_type: "show", target_id: "s1" });
    await known(true, 9);
    expect(button("Remove your hype")!.textContent).toBe("9");
    await press("Remove your hype");
    expect(called("toggle_hype")[0].args).toEqual({ p_target_type: "show", p_target_id: "s1", p_owner_id: "ann" });
    expect(button("Hype this Show")!.textContent).toBe("8");
    await answer("toggle_hype", { data: { hyped: false, hype_count: 6 } });
    expect(button("Hype this Show")!.textContent).toBe("6");
  });

  it("waits until it is known whether you had: a press before then could take your hype back", async () => {
    await draw();
    await press("Hype this Show");
    expect(called("toggle_hype")).toHaveLength(0);
    await known(false);
    await press("Hype this Show");
    expect(called("toggle_hype")).toHaveLength(1);
  });

  it("works when that did not load, keeping the count it came with; a refused hype goes back and says so", async () => {
    await draw();
    await answer("select hypes", { error: { message: "down" } });
    await answer("select shows", { error: { message: "down" } });
    expect(button("Hype this Show")!.textContent).toBe("4");
    await press("Hype this Show");
    expect(button("Remove your hype")!.textContent).toBe("5");
    await answer("toggle_hype", { error: { message: "no" } });
    expect(button("Hype this Show")!.textContent).toBe("4");
    expect(currentToast()?.text).toBe("Couldn't hype. Try again.");
  });

  it("coming back to a Show, a read that fails leaves the star as it was", async () => {
    await draw();
    await known(true, 9);
    await act(async () => root.render(null));
    await draw();
    await answer("select hypes", { error: { message: "down" } });
    await answer("select shows", { error: { message: "down" } });
    expect(button("Remove your hype")!.textContent).toBe("9");
  });

  it("is the Hype meter's too, which never takes a hype back", async () => {
    await draw();
    await known(false);
    await act(async () => (live.stack as Live).onHype());
    await answer("toggle_hype", { data: { hyped: true, hype_count: 5 } });
    expect(button("Remove your hype")).toBeTruthy();
    expect((live.stack as Live).hyped).toBe(true);
    await act(async () => (live.stack as Live).onHype());
    expect(called("toggle_hype")).toHaveLength(1);
  });
});

describe("the reply box", () => {
  it("sends to your chat with them, with the Show it answers, then empties and says so", async () => {
    await draw();
    expect(input().placeholder).toBe("Reply to Ann…");
    expect(button("Send reply")!.disabled).toBe(true);
    await write("  so good ");
    await press("Send reply");
    // The keyboard's own send, while that is on its way.
    await act(async () => void input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(called("get_or_create_dm").map((c) => c.args)).toEqual([{ p_other: "ann" }]);
    await answer("get_or_create_dm", { data: "c1" });
    expect(called("send_message").map((c) => c.args)).toEqual([{ p_conversation_id: "c1", p_body: "so good", p_kind: "text", p_metadata: { show_id: "s1" } }]);
    await answer("send_message", { data: { id: "m" } });
    expect(input().value).toBe("");
    expect(box.textContent).toContain(REPLY_WORDS.sent);
    await wait(2300);
    expect(box.textContent).not.toContain(REPLY_WORDS.sent);
  });

  it("a refusal is said in plain words, and the words you wrote stay", async () => {
    await draw();
    await write("hey");
    for (const [said, words] of [["dm_restricted", REPLY_WORDS.restricted], ["blocked", REPLY_WORDS.blocked], ["pg: 42P01", REPLY_WORDS.failed]]) {
      await press("Send reply");
      await answer("get_or_create_dm", { error: { message: said } });
      expect(box.textContent).toContain(words);
      expect(box.textContent).not.toContain("42P01");
      expect(input().value).toBe("hey");
    }
    await press("Send reply");
    await answer("get_or_create_dm", { data: "c1" });
    await answer("send_message", { error: { message: "x" } });
    expect(box.textContent).toContain(REPLY_WORDS.failed);
    expect(input().value).toBe("hey");
  });

  it("the words are the web's", () => {
    const web = readFileSync("src/components/shows/ShowViewer.tsx", "utf8");
    for (const w of Object.values(REPLY_WORDS)) expect(web).toContain(`"${w}"`);
    expect(web).toContain("Reply to ${name}…");
  });

  it("one that fails after you left the Show still says so", async () => {
    await draw();
    await write("hey");
    await press("Send reply");
    await act(async () => root.render(null));
    await answer("get_or_create_dm", { error: { message: "x" } });
    expect(currentToast()?.text).toBe(REPLY_WORDS.failed);
  });

  it("is not on your own Show, nor on a board's Shot or upload", async () => {
    await draw({ viewerId: "ann" });
    expect(input()).toBeNull();
    expect(button("Hype this Show")).toBeNull();
    await draw({ board: { id: "b", title: "B", reactable: false } });
    expect(input()).toBeNull();
    await draw({ board: { id: "b", title: "B", reactable: true } });
    expect(input()).toBeTruthy();
  });
});

describe("the box and the Show under it", () => {
  it("the Show waits while you write, and while words are not sent, then goes on", async () => {
    await draw();
    await write("hey");
    await wait(60_000);
    expect(did.next).not.toHaveBeenCalled();
    // Android's Back: the keyboard goes, the words stay.
    await act(async () => live.hidden.forEach((f) => f()));
    expect(document.activeElement).not.toBe(input());
    await wait(60_000);
    expect(did.next).not.toHaveBeenCalled();
    await write("");
    await act(async () => input().blur());
    await wait(60_000);
    expect(did.next).toHaveBeenCalled();
  });

  it("with the keyboard up, a press or a swipe on the picture only puts it away", async () => {
    await draw();
    await act(async () => input().focus());
    expect(live.lift).toBe(true);
    await finger();
    expect(live.lift).toBe(false);
    expect(document.activeElement).not.toBe(input());
    await act(async () => input().focus());
    await finger(200);
    expect([did.next, did.prev, did.close].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
    // The next ones are the Show's again.
    await finger();
    await finger(200);
    expect([did.next, did.prev, did.close].map((f) => f.mock.calls.length)).toEqual([1, 0, 1]);
  });
});
