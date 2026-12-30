import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { standing } from "../apps/mobile/src/nav/press";

/**
 * A quick tap on Save froze the phone's reel (30 Dec 2026): the menu opened
 * before the button had been measured, so it had nowhere to be drawn, and
 * the reel was held still for a menu nobody could see or close.
 */
describe("a tap quicker than the measuring", () => {
  it("waits to know where the button is, and runs once", () => {
    const got: number[] = [];
    const s = standing<number>();
    s.whenKnown((at) => got.push(at));
    expect(got).toEqual([]);
    s.stands(4);
    s.stands(5);
    expect(got).toEqual([4]);
    s.whenKnown((at) => got.push(at));
    expect(got).toEqual([4, 5]);
  });
  it("is forgotten when the button goes", () => {
    const got: number[] = [];
    const s = standing<number>();
    s.whenKnown((at) => got.push(at));
    s.away();
    s.stands(4);
    expect(got).toEqual([]);
  });
});

it("the hold button's tap waits for its place", () => {
  const src = readFileSync("apps/mobile/src/nav/HoldButton.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  expect(src).toMatch(/tap: \(\) => box\.whenKnown\(\(at\) => next\.tap\(at\)\)/);
});
