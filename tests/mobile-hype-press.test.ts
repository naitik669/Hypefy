import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { pairOfTaps, pressHype } from "../apps/mobile/src/feed/hype-press";

/** Pressing a hype star on the phone: what it plays, how it feels, and when it does nothing. */

const code = (p: string) =>
  readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/^import[\s\S]*?from "[^"]+";$/gm, "");

function press(hyped: boolean, busy = false): string[] {
  const did: string[] = [];
  pressHype({ state: { hyped, count: 1 }, busy }, { play: (k) => did.push(`play ${k}`), buzz: (k) => did.push(`buzz ${k}`), toggle: () => did.push("toggle") });
  return did;
}

describe("a press", () => {
  it("bursts when it hypes and snaps when it takes it back", () => {
    expect(press(false)).toEqual(["play up", "buzz up", "toggle"]);
    expect(press(true)).toEqual(["play down", "buzz down", "toggle"]);
  });
  it("shows nothing while it would do nothing", () => {
    expect(press(false, true)).toEqual([]);
    expect(press(true, true)).toEqual([]);
  });
});

describe("two taps", () => {
  it("are a pair inside 300ms and 40px, as on the web", () => {
    expect(code("src/components/feed/FeedCard.tsx")).toContain("now - last.at < 300 && Math.hypot(x - last.x, y - last.y) < 40");
    const second = (dx: number, ms: number) => {
      const tap = pairOfTaps();
      expect(tap(100, 100, 5000)).toBe(false);
      return tap(100 + dx, 100, 5000 + ms);
    };
    expect(second(0, 299)).toBe(true);
    expect(second(0, 300)).toBe(false);
    expect(second(39, 100)).toBe(true);
    expect(second(40, 100)).toBe(false);
  });
  it("three quick ones are one pair, not two", () => {
    const tap = pairOfTaps();
    expect([0, 100, 200].map((ms) => tap(5, 5, 5000 + ms))).toEqual([false, true, false]);
  });
});

describe("where it is used", () => {
  it.each(["FeedCard", "ShotFeedCard", "PostPeek"])("%s presses through it and draws what it plays", (f) => {
    const src = code(`apps/mobile/src/feed/${f}.tsx`);
    expect(src).toMatch(/= useHypePress\(/);
    expect(src).toMatch(/<HypeStar [^>]*fx=\{fx\}/);
  });
  it("the peek is told when a press would do nothing: still reading, or still writing", () => {
    expect(code("apps/mobile/src/feed/PeekFor.tsx")).toMatch(/hypeBusy=\{held \? held\.pending : !read \|\| busy\.has\("hype"\)\}/);
    expect(code("apps/mobile/src/feed/FeedCard.tsx")).toMatch(/hypeBusy=\{hype\.pending\}/);
    expect(code("apps/mobile/src/feed/PostPeek.tsx")).toMatch(/useHypePress\(hype, hypeBusy, onHype\)/);
  });
  it("two taps on the peek never take a hype back, and the big star rests when motion is off", () => {
    expect(code("apps/mobile/src/feed/PostPeek.tsx")).toMatch(/if \(!hype\.hyped\) onHype\(\);/);
    expect(code("apps/mobile/src/feed/TapStar.tsx")).toMatch(/if \(n === 0 \|\| still\) return null;/);
  });
});
