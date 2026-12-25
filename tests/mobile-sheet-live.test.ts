import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * The phone's sheet, run: when it is told to go, when it comes back, and
 * when it refuses. Its times and distances are in mobile-motion.test.ts.
 *
 * React Native cannot load here, so its animations are stood in for by ones
 * that arrive after their duration. That is all useSheet asks of them.
 */

const phone = vi.hoisted(() => ({ os: "android", drag: null as null | Record<string, (e: unknown, g: { dx: number; dy: number }) => unknown> }));

vi.mock("react-native", () => {
  type Done = (r: { finished: boolean }) => void;
  class Value {
    stop: (() => void) | null = null;
    constructor(public at: number) {}
    setValue(v: number) {
      this.stopAnimation();
      this.at = v;
    }
    stopAnimation() {
      this.stop?.();
    }
  }
  const timing = (value: Value, { toValue, duration }: { toValue: number; duration: number }) => ({
    start(done?: Done) {
      value.stopAnimation();
      const end = (finished: boolean) => {
        clearTimeout(timer);
        value.stop = null;
        if (finished) value.at = toValue;
        done?.({ finished });
      };
      const timer = setTimeout(() => end(true), duration);
      value.stop = () => end(false);
    },
  });
  const parallel = (all: { start(done?: Done): void }[]) => ({
    start(done?: Done) {
      let left = all.length;
      let finished = true;
      all.forEach((a) => a.start((r) => ((finished &&= r.finished), --left === 0 && done?.({ finished }))));
    },
  });
  return {
    Animated: { Value, timing, parallel, View: "div" },
    Easing: { bezier: () => null },
    AccessibilityInfo: { addEventListener() {}, isReduceMotionEnabled: async () => false },
    PanResponder: { create: (on: never) => ((phone.drag = on), { panHandlers: {} }) },
    Platform: {
      get OS() {
        return phone.os;
      },
    },
    StyleSheet: { create: (s: unknown) => s },
    useWindowDimensions: () => ({ width: 390, height: 800 }),
    KeyboardAvoidingView: "div",
    Modal: "div",
    Pressable: "div",
    View: "div",
  };
});
// The app has its own copy of React; react-dom can only drive the root's.
vi.mock("../apps/mobile/node_modules/react/index.js", () => import("react"));

const { useSheet } = await import("../apps/mobile/src/motion/SheetModal");

type Props = { open: boolean; onClose: () => void; locked?: boolean };
let root: Root;
let sheet: ReturnType<typeof useSheet>;
const at = () => (sheet.y as unknown as { at: number }).at;

function Probe({ open, onClose, locked }: Props) {
  const s = useSheet(open, onClose, locked);
  // eslint-disable-next-line react-hooks/globals
  sheet = s;
  return null;
}
const draw = (p: Props) => act(async () => root.render(createElement(Probe, p)));
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
/** Drawn, measured at 300 tall, and all the way in. */
async function up(p: Omit<Props, "open">) {
  await draw({ open: true, ...p });
  await act(async () => sheet.panel.onLayout({ nativeEvent: { layout: { height: 300 } } } as never));
  await wait(300);
  expect([sheet.showing, at()]).toEqual([true, 0]);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  phone.os = "android";
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a sheet on the phone", () => {
  it("put away by hand slides out before the caller is told", async () => {
    const onClose = vi.fn();
    await up({ onClose });
    await act(async () => sheet.dismiss());
    await wait(150);
    expect(onClose).not.toHaveBeenCalled();
    await wait(60);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(at()).toBe(300);
    await draw({ open: false, onClose });
    expect(sheet.showing).toBe(false);
  });

  it("comes back when the caller would not close it, so nothing unseen takes the touches", async () => {
    await up({ onClose: () => {} });
    await act(async () => sheet.dismiss());
    await wait(210);
    expect(at()).toBe(300);
    await wait(80 + 300);
    expect([sheet.showing, at()]).toEqual([true, 0]);
  });

  it("cannot be put away while it is busy, by a tap or by a drag", async () => {
    const onClose = vi.fn();
    await up({ onClose, locked: true });
    await act(async () => sheet.dismiss());
    await wait(500);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      phone.drag!.onPanResponderGrant(null, { dx: 0, dy: 0 });
      phone.drag!.onPanResponderMove(null, { dx: 0, dy: 250 });
      phone.drag!.onPanResponderRelease(null, { dx: 0, dy: 250 });
    });
    await wait(1000);
    expect(onClose).not.toHaveBeenCalled();
    expect(at()).toBe(0);
  });

  it("dragged far enough closes; a little way springs back", async () => {
    const onClose = vi.fn();
    await up({ onClose });
    const drag = async (dy: number) => {
      await act(async () => phone.drag!.onPanResponderGrant(null, { dx: 0, dy: 0 }));
      await wait(1000);
      await act(async () => {
        phone.drag!.onPanResponderMove(null, { dx: 0, dy });
        phone.drag!.onPanResponderRelease(null, { dx: 0, dy });
      });
      await wait(300);
    };
    await drag(100);
    expect([at(), onClose.mock.calls.length]).toEqual([0, 0]);
    await drag(200);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closed by a choice slides out too, and opened again on the way stays up", async () => {
    const onClose = vi.fn();
    await up({ onClose });
    await draw({ open: false, onClose });
    await wait(100);
    expect(sheet.showing).toBe(true);
    await draw({ open: true, onClose });
    await wait(400);
    expect([sheet.showing, at()]).toEqual([true, 0]);
    await draw({ open: false, onClose });
    await wait(210);
    expect(sheet.showing).toBe(false);
  });

  it("goes at once on iOS, which will not show a second one while the first is leaving", async () => {
    phone.os = "ios";
    await up({ onClose: () => {} });
    await draw({ open: false, onClose: () => {} });
    expect(sheet.showing).toBe(false);
  });
});
