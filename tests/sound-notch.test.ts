// @vitest-environment node
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { notchPath, NOTCH_DOTS } from "@/components/music/SoundBox";

/**
 * The Shot's sound disc is also its options button, and says so with a notch
 * bitten out of the sleeve's bottom edge holding three dots (Naitik's pick,
 * H5, 2 Dec 2026). It replaced a tab hung under the sleeve, which replaced a
 * disc that kept flipping to ⋯. JSX, so read as source, comments stripped
 * first; the notch's shape is a function, so it is called.
 */
const strip = (s: string) =>
  s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
    .replace(/^\s*\/\/.*$/gm, "");

const box = strip(readFileSync("src/components/music/SoundBox.tsx", "utf8"));
const shot = strip(readFileSync("src/components/music/ShotSound.tsx", "utf8"));
const buttonBranch = box.slice(box.indexOf("if (onActivate) {"), box.indexOf("<Link"));
const linkBranch = box.slice(box.indexOf("<Link"));

/** The numbers in a path, in order. */
const nums = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe("the notch in a Shot's disc", () => {
  it("at 44px the notch is the drawn shape: 12 to 32 wide, up to 34 from the top", () => {
    const d = notchPath(44);
    expect(d).toContain("H16 Q12 34 12 38");
    expect(d).toContain("Q32 34 28 34");
    expect(d.startsWith("M11 0 H33")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
  });

  it("scales with the size, so a bigger disc gets a proportionally bigger notch", () => {
    const a = nums(notchPath(44));
    const b = nums(notchPath(88));
    expect(b).toHaveLength(a.length);
    b.forEach((v, i) => expect(v).toBeCloseTo(a[i] * 2, 2));
  });

  it("the edge variant stays inside the shape, for a stroke that is not cut in half", () => {
    const d = notchPath(44, 0.5);
    expect(d.startsWith("M11 0.5 H33 Q43.5 0.5 43.5 11")).toBe(true);
    expect(d).toContain("Q11.5 33.5 11.5 38");
  });

  it("three dots, centred in the notch", () => {
    expect(NOTCH_DOTS).toHaveLength(3);
    const mid = (NOTCH_DOTS[0] + NOTCH_DOTS[2]) / 2;
    expect(mid).toBe(22);
    for (const x of NOTCH_DOTS) expect(x > 12 && x < 32).toBe(true);
  });

  it("the menu disc's sleeve is clipped to the notch, with the disc inside the clip", () => {
    expect(buttonBranch).toMatch(/data-sound-notch[\s\S]{0,200}clipPath: `path\('\$\{notchPath\(size\)\}'\)`/);
    const clip = buttonBranch.indexOf("data-sound-notch");
    const front = buttonBranch.indexOf("{front}");
    const closing = buttonBranch.indexOf("</span>", clip);
    // The disc is drawn inside the clipped sleeve, so the notch bites it too.
    expect(front).toBeGreaterThan(clip);
    expect(front).toBeLessThan(closing);
    expect(buttonBranch).toMatch(/NOTCH_DOTS\.map[\s\S]{0,120}<circle/);
  });

  it("the button is the sleeve and nothing hangs below it", () => {
    expect(buttonBranch).toContain("style={{ width: size, height: size }}");
    expect(box).not.toMatch(/TAB_DROP|data-sound-tab|MoreHorizontal/);
  });

  it("only on the Shot's disc: a plain sound link elsewhere has no notch", () => {
    expect(linkBranch).not.toMatch(/data-sound-notch|notchPath|NOTCH_DOTS/);
  });

  it("does not move: no flip left anywhere", () => {
    expect(existsSync("src/lib/options-flip.ts")).toBe(false);
    for (const src of [box, shot]) {
      expect(src).not.toMatch(/rotateY|faceAt|setTurned|data-sound-flip/);
    }
  });
});
