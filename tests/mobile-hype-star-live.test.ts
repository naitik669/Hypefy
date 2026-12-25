import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * The phone's hype star, run. Defect, found 25 Dec 2026 watching it in a
 * browser: the star and the effect round it carried the same key, so React
 * kept both when the effect ended and every press left another star stacked
 * on the button.
 */

vi.mock("react-native", () => {
  class Value {
    setValue() {}
    interpolate() {
      return 0;
    }
  }
  const View = ({ children }: { children?: React.ReactNode }) => createElement("div", null, children);
  return {
    View,
    Animated: { Value, View, timing: () => ({ start() {}, stop() {} }) },
    Easing: { bezier: () => (t: number) => t, linear: (t: number) => t },
    AccessibilityInfo: { isReduceMotionEnabled: async () => false },
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
  };
});
vi.mock("../apps/mobile/src/glyphs", () => ({ HypeIcon: () => createElement("i") }));
vi.mock("../apps/mobile/src/theme", () => ({ palette: { hype: "gold" } }));
// The app has its own copy of React; react-dom can only drive the root's.
vi.mock("../apps/mobile/node_modules/react/index.js", () => import("react"));
vi.mock("../apps/mobile/node_modules/react/jsx-runtime.js", () => import("react/jsx-runtime"));
vi.mock("../apps/mobile/node_modules/react/jsx-dev-runtime.js", () => import("react/jsx-dev-runtime"));

const { HypeStar, useHypeFx } = await import("../apps/mobile/src/feed/HypeFx");

let root: Root;
let box: HTMLElement;
let press: (kind: "up" | "down") => void;
function Button() {
  const { fx, play } = useHypeFx();
  // eslint-disable-next-line react-hooks/globals
  press = play;
  return createElement(HypeStar, { size: 23, hyped: false, color: "#fff", fx });
}
const stars = () => box.querySelectorAll("i").length;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  box = document.createElement("div");
  root = createRoot(box);
  await act(async () => root.render(createElement(Button)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the star on the button", () => {
  it("is one star before, and one star again after each press", async () => {
    expect(stars()).toBe(1);
    for (const [kind, during] of [["up", 6], ["down", 3], ["up", 6]] as const) {
      await act(async () => press(kind));
      expect(stars()).toBe(during);
      await act(async () => void vi.advanceTimersByTime(700));
      expect(stars()).toBe(1);
    }
  });

  it("pressed again before the first effect is over, still draws one", async () => {
    await act(async () => press("up"));
    await act(async () => press("down"));
    expect(stars()).toBe(3);
    await act(async () => void vi.advanceTimersByTime(700));
    expect(stars()).toBe(1);
  });
});
