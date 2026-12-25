// @vitest-environment jsdom
import { act, createElement, useEffect, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The phone's "Locked chats" row, run rather than read, with React Native's
 * parts swapped for plain ones.
 *
 * The defect (25 Dec, his phone): lock your first chat and no row came. The
 * seconds it stays for were counted from Messages opening, so by the time
 * there was a chat to count they were over and the row was drawn hidden.
 */
type Props = Record<string, unknown> & { children?: ReactNode };

vi.mock("react-native", () => {
  const box = ({ children, accessibilityElementsHidden, onTouchStart }: Props) =>
    createElement(
      "div",
      { "data-hidden": String(accessibilityElementsHidden ?? ""), onTouchStart: onTouchStart as never },
      children,
    );
  return {
    Animated: {
      View: box,
      Value: class {
        interpolate() {
          return 0;
        }
      },
      timing: () => ({ start() {}, stop() {} }),
    },
    Easing: { out: () => null, quad: null },
    Pressable: ({ children }: Props) => createElement("a", null, children),
    StyleSheet: { create: (s: unknown) => s },
    Text: ({ children }: Props) => createElement("span", null, children),
    View: box,
  };
});
// The phone keeps a React of its own beside the website's; hooks need the one react-dom draws with.
vi.mock("../apps/mobile/node_modules/react/index.js", async () => await import("react"));
vi.mock("expo-router", () => ({ router: { push() {} } }));
vi.mock("lucide-react-native", () => ({ ChevronRight: () => null, Lock: () => null }));
vi.mock("../apps/mobile/src/theme", () => ({ family: {}, palette: {}, type: {} }));

const { LockedRow, useLockedRow } = await import("../apps/mobile/src/vault/LockedRow");

let host: HTMLDivElement;
let root: Root;
const screen = { lock: (_n: number) => {}, hide: () => {} };

/** Messages, as far as the row goes: it exists once there is a chat to count. */
function Screen({ from }: { from: number }) {
  const [count, setCount] = useState(from);
  const row = useLockedRow();
  useEffect(() => void Object.assign(screen, { lock: setCount, hide: row.hide }));
  return count > 0
    ? createElement(LockedRow, { shown: row.shown, count, unread: false, onAppear: row.show, onTouch() {} })
    : null;
}
const state = () => host.querySelector("[data-hidden]")?.getAttribute("data-hidden") ?? "absent";
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

describe("the Locked chats row on the phone", () => {
  it("shows for the first chat you lock, however long Messages was open and touched", async () => {
    await act(async () => root.render(createElement(Screen, { from: 0 })));
    await wait(60_000);
    await act(async () => screen.hide());
    expect(state()).toBe("absent");
    await act(async () => screen.lock(1));
    expect(state()).toBe("false");
    await wait(6400);
    expect(state()).toBe("false");
    await wait(200);
    expect(state()).toBe("true");
  });

  it("is there when Messages opens with chats already locked, and goes by itself", async () => {
    await act(async () => root.render(createElement(Screen, { from: 2 })));
    expect(state()).toBe("false");
    expect(host.textContent).toContain("2 chats");
    await wait(6600);
    expect(state()).toBe("true");
  });
});
