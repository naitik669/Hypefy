import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { hslToHex, avatarStops, STOP_FROM, STOP_MID, STOP_TO } from "../apps/mobile/src/avatar-color";
import { wordDifferences } from "./helpers/screen-words";

/**
 * The phone's front door: one screen since 23 Dec 2026, when the five-slide
 * carousel went from both clients. The gradient below outlived it: every
 * account without a photo is drawn with it.
 */
const strip = (p: string) =>
  readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("the first screen is the website's", () => {
  it("says the same things, word for word", () => {
    const diff = wordDifferences(["src/components/onboarding/Welcome.tsx"], ["apps/mobile/src/onboarding/Welcome.tsx"]);
    expect(diff).toEqual({ web: [], phone: [], shared: expect.any(Number) });
    // An empty comparison would match too.
    expect(diff.shared).toBeGreaterThan(5);
  });

  it("its buttons go to sign-up and sign-in", () => {
    const route = strip("apps/mobile/app/onboarding.tsx");
    expect(route).toMatch(/onStart=\{\(\) => router\.push\("\/signup"\)\}/);
    expect(route).toMatch(/onSignIn=\{\(\) => router\.push\("\/signin"\)\}/);
    // Google asks for the birthday and terms first, so it starts sign-up too.
    const screen = strip("apps/mobile/src/onboarding/Welcome.tsx");
    expect(screen.match(/onPress=\{onStart\}/g)).toHaveLength(2);
    expect(screen.match(/onPress=\{onSignIn\}/g)).toHaveLength(1);
  });

  it("draws the web's wall: the same pictures, heights and drops, in the same order", () => {
    const web = strip("src/components/auth/flow/PhotoWall.tsx");
    const phone = strip("apps/mobile/src/auth/flow/PhotoWall.tsx");
    const files = new Map([...phone.matchAll(/import (\w+) from ".*\/public\/onboarding\/([\w.-]+)"/g)].map((m) => [m[1], m[2]]));
    const drops = (src: string) => [...src.matchAll(/drop: (-?\d+)/g)].map((m) => m[1]);
    const webTiles = [...web.matchAll(/\["([\w.-]+)", (\d+)(?:, "50% (\d+)%")?\]/g)].map((m) => [m[1], m[2], m[3]]);
    const phoneTiles = [...phone.matchAll(/\[(\w+), (\d+)(?:, "(\d+)%")?\]/g)].map((m) => [files.get(m[1]), m[2], m[3]]);
    expect(webTiles).toHaveLength(12);
    expect(phoneTiles).toEqual(webTiles);
    expect(drops(phone)).toEqual(drops(web));
    for (const [n] of webTiles) expect(existsSync(`public/onboarding/${n}`), n).toBe(true);
  });
});

describe("the gradient avatar is the website's gradient", () => {
  it("uses the web Avatar's own saturation and lightness", () => {
    // Three stops since the web stopped draining the lightness and started
    // carrying the hue instead. A two-stop copy of it reads as a different
    // colour by the bottom corner, which is why the middle one is asserted
    // too rather than left to the renderer to guess.
    const web = readFileSync("src/components/ui/Avatar.tsx", "utf8");
    const m = web.match(
      /linear-gradient\(\d+deg, hsl\(\$\{hue\} (\d+)% (\d+)%\) 0%, hsl\(\$\{hue\} (\d+)% (\d+)%\) (\d+)%, hsl\(\$\{\(hue \+ (\d+)\) % 360\} (\d+)% (\d+)%\) 100%\)/,
    );
    expect(m, "the web's Avatar gradient no longer parses").toBeTruthy();
    expect(STOP_FROM).toEqual({ s: Number(m?.[1]), l: Number(m?.[2]) });
    expect(STOP_MID).toEqual({
      s: Number(m?.[3]),
      l: Number(m?.[4]),
      at: Number(m?.[5]) / 100,
    });
    expect(STOP_TO).toEqual({
      s: Number(m?.[7]),
      l: Number(m?.[8]),
      hueShift: Number(m?.[6]),
    });
  });

  it("converts hsl to hex at every sector boundary", () => {
    expect(hslToHex(0, 100, 50)).toBe("#ff0000");
    expect(hslToHex(60, 100, 50)).toBe("#ffff00");
    expect(hslToHex(120, 100, 50)).toBe("#00ff00");
    expect(hslToHex(180, 100, 50)).toBe("#00ffff");
    expect(hslToHex(240, 100, 50)).toBe("#0000ff");
    expect(hslToHex(300, 100, 50)).toBe("#ff00ff");
  });

  it("and inside every one of the six sectors", () => {
    /*
     * The boundaries above are not enough on their own: at a boundary one
     * of the two channels being interpolated is 0 or 1, so a mutation that
     * swaps the pair inside a sector still lands on the right colour.
     * Mutation M20 survived the boundary tests and is caught by these.
     */
    expect(hslToHex(30, 100, 50)).toBe("#ff8000");
    expect(hslToHex(90, 100, 50)).toBe("#80ff00");
    expect(hslToHex(150, 100, 50)).toBe("#00ff80");
    expect(hslToHex(210, 100, 50)).toBe("#0080ff");
    expect(hslToHex(270, 100, 50)).toBe("#8000ff");
    expect(hslToHex(330, 100, 50)).toBe("#ff0080");
  });

  it("handles no saturation at any lightness", () => {
    expect(hslToHex(0, 0, 100)).toBe("#ffffff");
    expect(hslToHex(0, 0, 0)).toBe("#000000");
    expect(hslToHex(0, 0, 50)).toBe("#808080");
  });

  it("wraps a hue past 360 rather than running off the sector table", () => {
    /*
     * nia is hue 330, so her second stop is 380. `avatarStops` takes that
     * modulo 360 itself, which is why the wrap inside `hslToHex` is belt
     * and braces — and why asserting it through `avatarStops` proved
     * nothing (mutation M19 survived that). It is asserted directly.
     */
    expect(hslToHex(380, 100, 50)).toBe(hslToHex(20, 100, 50));
    expect(hslToHex(-40, 100, 50)).toBe(hslToHex(320, 100, 50));
  });

  it("and nia's last stop is the wrapped hue, not the raw one", () => {
    // 330 + 36 is 366, which is 6. The middle stop stays on her own hue.
    expect(avatarStops(330)[2]).toBe(hslToHex(6, STOP_TO.s, STOP_TO.l));
    expect(avatarStops(330)[1]).toBe(hslToHex(330, STOP_MID.s, STOP_MID.l));
  });

  it("and the two users without a photograph get different gradients", () => {
    // leo is 30 and nia is 330. Identical stops would mean the hue in
    // the hue is being ignored.
    expect(avatarStops(30)).not.toEqual(avatarStops(330));
  });
});
