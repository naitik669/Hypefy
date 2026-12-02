// @vitest-environment node
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { TAB_DROP } from "@/components/music/SoundBox";

/**
 * The Shot's sound disc is also its options button, and says so with a tab
 * under it carrying three dots, always out (Naitik's pick, D2 without the
 * animation, 2 Dec 2026). It replaced a disc that kept flipping to ⋯.
 * JSX, so read as source, comments stripped first.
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

describe("the options tab under a Shot's disc", () => {
  it("the menu disc carries a tab with three dots", () => {
    expect(buttonBranch).toMatch(/data-sound-tab[\s\S]{0,400}<MoreHorizontal/);
  });

  it("the tab is part of the button: the button is the sleeve plus the tab", () => {
    expect(TAB_DROP).toBeGreaterThan(0);
    expect(buttonBranch).toContain("style={{ width: size, height: size + TAB_DROP }}");
    // The sleeve is drawn after the tab, so it sits over the tab's top.
    expect(buttonBranch.indexOf("data-sound-tab")).toBeLessThan(buttonBranch.indexOf("{front}"));
  });

  it("only on the Shot's disc: a plain sound link elsewhere has no tab", () => {
    expect(linkBranch).not.toContain("data-sound-tab");
    expect(linkBranch).not.toContain("MoreHorizontal");
  });

  it("does not move: no flip left anywhere", () => {
    expect(existsSync("src/lib/options-flip.ts")).toBe(false);
    for (const src of [box, shot]) {
      expect(src).not.toMatch(/rotateY|faceAt|setTurned|data-sound-flip/);
    }
    expect(buttonBranch.slice(buttonBranch.indexOf("data-sound-tab"))).not.toMatch(/animate-|animation/);
  });
});
