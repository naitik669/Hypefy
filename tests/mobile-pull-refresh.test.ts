import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { MAX_PULL, REST, RESIST, SETTLE_MS, SPRING_MS, THRESHOLD, TOP_SLOP, TURN_MS, armed, pullFor, startsPull } from "../apps/mobile/src/ui/pull";

/**
 * The phone's pull to refresh is the web's (17 Dec 2026: Naitik, "why's the
 * refresh in the app looks different from that of browser"). The numbers
 * are read off the web's component, the math is driven, the screens read.
 */

const WEB = readFileSync("src/components/ui/PullToRefresh.tsx", "utf8");
const MARK = readFileSync("src/components/HypefyMark.tsx", "utf8");
const CSS = readFileSync("src/app/globals.css", "utf8");
const PHONE = readFileSync("apps/mobile/src/ui/PullToRefresh.tsx", "utf8");

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

describe("the web's numbers", () => {
  it("how far, how much resistance, where it rests, how long it lingers", () => {
    expect(WEB).toContain(`const THRESHOLD = ${THRESHOLD};`);
    expect(WEB).toContain(`const MAX_PULL = ${MAX_PULL};`);
    expect(WEB).toContain(`Math.min(dy * ${RESIST}, MAX_PULL)`);
    expect(WEB).toContain(`setPull(${REST});`);
    expect(WEB).toContain(`setTimeout(release, ${SETTLE_MS})`);
    expect(WEB).toContain(`"${SPRING_MS}ms"`);
    expect(WEB).toContain(`window.scrollY > ${TOP_SLOP}`);
  });

  it("the mark turns once every eight seconds, as animate-spin-slow", () => {
    expect(CSS).toMatch(new RegExp(`animation: spin-slow ${TURN_MS / 1000}s linear infinite`));
  });

  it("the mark is the web's HypefyMark, shape for shape", () => {
    expect(MARK).toContain('viewBox="0 0 40 40"');
    expect(PHONE).toContain('viewBox="0 0 40 40"');
    expect(MARK).toMatch(/r="14"[\s\S]*?strokeWidth="2"[\s\S]*?strokeDasharray="2 4.2"/);
    expect(PHONE).toMatch(/r=\{14\} stroke=\{color\} strokeWidth=\{2\} strokeLinecap="round" strokeDasharray="2 4.2"/);
    expect(MARK).toContain('r="3.2"');
    expect(PHONE).toContain("r={3.2} fill={color}");
  });

  it("grey while pulling, lime and turning once it would refresh (h-7, pb-3)", () => {
    expect(WEB).toMatch(/spin=\{refreshing \|\| armed\}/);
    expect(WEB).toMatch(/h-7 w-7[^`]*\$\{armed \|\| refreshing \? "text-accent" : "text-faint"\}/);
    expect(PHONE).toMatch(/const on = lit\.armed \|\| lit\.refreshing;/);
    expect(PHONE).toMatch(/<LoadingMark color=\{on \? palette\.accent : palette\.faint\} turning=\{on\} \/>/);
    expect(PHONE).toMatch(/size = 28/);
    expect(PHONE).toMatch(/mark: \{ paddingBottom: 12 \}/);
  });
});

describe("the pull", () => {
  it("resists, and stops at its furthest", () => {
    expect(pullFor(-10)).toBe(0);
    expect(pullFor(0)).toBe(0);
    expect(pullFor(100)).toBeCloseTo(55);
    expect(pullFor(1000)).toBe(MAX_PULL);
  });

  it("refreshes from the threshold on, not before", () => {
    expect(armed(THRESHOLD - 0.01)).toBe(false);
    expect(armed(THRESHOLD)).toBe(true);
    // A finger has to travel about 128px to get there, as on the web.
    expect(armed(pullFor(128))).toBe(true);
    expect(armed(pullFor(127))).toBe(false);
  });

  it("only at the top, only going down, never a sideways swipe", () => {
    expect(startsPull(0, 0, 10)).toBe(true);
    expect(startsPull(TOP_SLOP, 0, 10)).toBe(true);
    expect(startsPull(TOP_SLOP + 1, 0, 10)).toBe(false);
    expect(startsPull(0, 0, -10)).toBe(false);
    expect(startsPull(0, 20, 10)).toBe(false);
    expect(startsPull(0, 0, 3)).toBe(false);
  });

  it("letting go armed rests the mark, runs the refresh, and springs back after it", () => {
    const release = PHONE.slice(PHONE.indexOf("const release = () => {"), PHONE.indexOf("return PanResponder.create"));
    expect(release).toMatch(/if \(!hold\.end\(\) && armed\(p\) && !refs\.busy\.current\) \{[\s\S]*?spring\(REST\);[\s\S]*?refs\.run\.current\(\)[\s\S]*?\.finally\(\(\) => setTimeout\(settle, SETTLE_MS\)\);/);
    expect(release).toMatch(/\} else \{[\s\S]*?spring\(0\);/);
    expect(PHONE).toMatch(/onMoveShouldSetPanResponderCapture: \(_e, g\) => !refs\.busy\.current && startsPull\(refs\.scrollY\.current, g\.dx, g\.dy\)/);
  });
});

describe("the screens that pull", () => {
  for (const path of [
    "apps/mobile/app/(tabs)/home.tsx",
    "apps/mobile/app/(tabs)/messages.tsx",
    "apps/mobile/app/(tabs)/discover.tsx",
    "apps/mobile/app/notifications.tsx",
  ]) {
    it(`${path.split("/").pop()} uses the web's pull, not Android's spinner`, () => {
      const src = code(path);
      expect(src).not.toMatch(/RefreshControl/);
      expect(src).toMatch(/const pull = usePullToRefresh\(reload(\);|, \{)/);
      expect(src).toMatch(/\{\.\.\.pull\.panHandlers\}>\s*(\{header\}\s*)?\{pull\.indicator\}/);
      expect(src).toMatch(/pull\.track\(e\)|onScroll=\{pull\.track\}/);
      expect(src).toMatch(/overScrollMode="never"/);
    });
  }
});
