import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { FX, SPRAY } from "../apps/mobile/src/feed/hype-fx";
import { clockLine, lineAhead, reelTaps, seekAt } from "../apps/mobile/src/shots/reel-play";
import { ROLL, rollCue } from "../apps/mobile/src/shots/sound-roll";
import { sampled } from "../apps/mobile/src/ui/keyframes";

/**
 * How a Shot plays under your thumb on the phone (25 Dec 2026): taps, the
 * line you can drag, the hype effects and the sound's name rolling out.
 * The numbers are compared with the website's own files; the JSX, which
 * cannot be run here, is read with comments stripped.
 */
function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}
const CSS = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const WEB = code("src/components/shots/ReelsFeed.tsx");
const REEL = code("apps/mobile/app/(tabs)/shots.tsx");
const EFFECTS = code("apps/mobile/src/feed/HypeFx.tsx");

describe("one tap or two", () => {
  let hits: string[];
  let taps: ReturnType<typeof reelTaps>;
  beforeEach(() => {
    vi.useFakeTimers();
    hits = [];
    taps = reelTaps();
    taps.answer({ single: () => hits.push("pause"), double: () => hits.push("hype") });
  });
  afterEach(() => void vi.useRealTimers());

  it("one tap pauses, after waiting 280ms for a second", () => {
    taps.tap();
    vi.advanceTimersByTime(279);
    expect(hits).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(hits).toEqual(["pause"]);
  });
  it("two hype and do not pause", () => {
    taps.tap();
    vi.advanceTimersByTime(200);
    taps.tap();
    vi.advanceTimersByTime(1000);
    expect(hits).toEqual(["hype"]);
  });
  it("three quick ones are a hype and a pause, not two hypes", () => {
    for (let i = 0; i < 3; i++) {
      taps.tap();
      vi.advanceTimersByTime(100);
    }
    vi.advanceTimersByTime(1000);
    expect(hits).toEqual(["hype", "pause"]);
  });
  it("a Shot swiped away takes its waiting pause with it", () => {
    taps.tap();
    taps.cancel();
    vi.advanceTimersByTime(1000);
    expect(hits).toEqual([]);
  });
  it("the second tap does what is true by then", () => {
    taps.tap();
    taps.answer({ single: () => hits.push("pause"), double: () => hits.push("replay") });
    taps.tap();
    expect(hits).toEqual(["replay"]);
  });
  it("at the web's timings", () => {
    const tap = WEB.slice(WEB.indexOf("function handleTap"));
    expect(tap).toMatch(/now - lastTap\.current < 300/);
    expect(tap).toMatch(/\}, 280\);/);
  });
  it("a double tap only ever adds a hype", () => {
    expect(REEL).toMatch(/if \(!hype\.state\.hyped && !hype\.pending && viewerId\) pressHype\(\);\s*else playFx\("up"\);/);
    expect(REEL).toMatch(/onPress=\{taps\.tap\}/);
  });
});

describe("the line you can drag", () => {
  it("goes where the finger is, inside the trim, and never quite to the end", () => {
    expect(seekAt(100, 400, 2, 10)).toEqual({ p: 0.25, time: 4 });
    expect(seekAt(-50, 400, 2, 10)).toEqual({ p: 0, time: 2 });
    expect(seekAt(900, 400, 2, 10)).toEqual({ p: 1, time: 9.95 });
    expect(seekAt(10, 400, 0, 0)).toBeNull();
    expect(seekAt(10, 400, 0, NaN)).toBeNull();
  });
  it("says where you are and how long it is", () => {
    expect(clockLine(0.5, 15)).toBe("0:07 / 0:15");
    expect(clockLine(1, 75)).toBe("1:15 / 1:15");
  });
  it("glides to where the next read will find it", () => {
    expect(lineAhead(0.5, 250, 0, 10)).toBeCloseTo(0.525);
    expect(lineAhead(0.999, 250, 0, 10)).toBe(1);
  });
  it("holds the clip still while a finger is on it", () => {
    expect(REEL).toMatch(/<ReelLine [^>]*running=\{running\}[^>]*onHold=\{setScrubbing\} \/>/);
    expect(REEL).toMatch(/const running = active && !paused && !shareOpen && !scrubbing && !pinching;/);
  });
});

describe("the sound's name", () => {
  it("rolls out once and back at the web's times; a swipe stops it", () => {
    vi.useFakeTimers();
    const seen: string[] = [];
    rollCue((open) => seen.push(open ? "out" : "back"));
    vi.advanceTimersByTime(449);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual(["out"]);
    vi.advanceTimersByTime(2800);
    expect(seen).toEqual(["out", "back"]);
    rollCue((open) => seen.push(open ? "out" : "back"))();
    vi.advanceTimersByTime(9000);
    expect(seen).toHaveLength(2);
    vi.useRealTimers();
    const web = code("src/components/music/ShotSound.tsx");
    expect(web).toMatch(/HOLD_MS = 2800/);
    expect(web).toMatch(/LEAD_MS = 450/);
    for (const ms of Object.values(ROLL)) expect(web, String(ms)).toContain(String(ms));
  });
});

describe("the hype effects are the stylesheet's", () => {
  /** Every value a property takes in a @keyframes block, as [stop, value]. */
  const stops = (name: string, prop: RegExp): [number, number][] => {
    const at = CSS.indexOf(`@keyframes ${name} {`);
    const block = CSS.slice(at, CSS.indexOf("\n}", at));
    return [...block.matchAll(/([\d.]+)%\s*\{([^}]*)\}/g)].flatMap((m) => {
      const got = m[2].match(prop);
      return got ? [[Number(m[1]) / 100, Number(got[1])] as [number, number]] : [];
    });
  };
  const SCALE = /scale\((-?[\d.]+)\)/;
  const OPACITY = /opacity: ([\d.]+)/;
  const secs = (name: string) => Math.round(Number(CSS.match(new RegExp(`animation: ${name} ([\\d.]+)s`))?.[1]) * 1000);

  it("pop, particle, burst and crack", () => {
    expect(FX.pop.scale).toEqual(stops("hype-pop", SCALE));
    expect(FX.pop.opacity).toEqual(stops("hype-pop", OPACITY));
    expect(FX.particle.scale).toEqual(stops("hype-particle", SCALE));
    expect(FX.particle.opacity).toEqual(stops("hype-particle", OPACITY));
    expect(FX.burst.scale).toEqual(stops("hype-burst", SCALE));
    expect(FX.crack.scale).toEqual(stops("hype-crack", SCALE));
    expect([FX.pop.ms, FX.particle.ms, FX.burst.ms, FX.crack.ms, FX.breaks.ms]).toEqual(
      ["hype-pop", "hype-particle", "hype-burst", "hype-crack", "hype-break-left"].map(secs),
    );
  });
  it("the two halves of a broken star", () => {
    for (const side of ["left", "right"] as const) {
      expect(FX.breaks[side].x).toEqual(stops(`hype-break-${side}`, /translate\((-?[\d.]+)/));
      expect(FX.breaks[side].y).toEqual(stops(`hype-break-${side}`, /translate\([^,]+, (-?[\d.]+)/));
      expect(FX.breaks[side].turn).toEqual(stops(`hype-break-${side}`, /rotate\((-?[\d.]+)deg/));
    }
  });
  it("the five stars fly where the web's do, and each effect leaves when the web's does", () => {
    const web = readFileSync("src/components/feed/HypeParticles.tsx", "utf8");
    expect(SPRAY).toEqual([...web.matchAll(/dx: "(-?\d+)px", dy: "(-?\d+)px"/g)].map((m) => [Number(m[1]), Number(m[2])]));
    expect(WEB).toContain(`setTimeout(() => setHypeBurst(false), ${FX.pop.shown});`);
    expect(WEB).toContain(`setTimeout(() => setShowParticles(false), ${FX.particle.shown});`);
    expect(WEB).toContain(`setTimeout(() => setHypeBreak(false), ${FX.breaks.shown});`);
  });
  it("answers a tap, never arriving hyped, and nothing when motion is reduced", () => {
    expect(EFFECTS).toMatch(/useState<HypeMoment \| null>\(null\)/);
    expect(EFFECTS).toMatch(/if \(!still\) setFx\(/);
  });
  it("eases each stretch between stops, as CSS does", () => {
    const got = sampled([[0, 0], [0.5, 10], [1, 0]], (t) => t * t, 2);
    expect(got.inputRange).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(got.outputRange).toEqual([0, 2.5, 10, 7.5, 0]);
  });
});

describe("the picture", () => {
  it("shows the whole clip, never cropped, with its words over it", () => {
    expect(WEB).toMatch(/object-contain/);
    expect(REEL).toMatch(/contentFit="contain"/);
    expect(REEL).not.toMatch(/contentFit="cover"/);
    expect(REEL).toMatch(/<ShotWords layers=\{shot\.layers\} width=\{width\} height=\{height\} \/>/);
    expect(code("apps/mobile/src/shots/load.ts")).toMatch(/track, layers, clip_volume/);
  });
  it("the card grows and shrinks at the web's sizes and speeds", () => {
    const card = code("apps/mobile/src/shots/SoundCard.tsx");
    expect(CSS).toContain("animation: sound-card-in 0.26s cubic-bezier(0.34, 1.46, 0.64, 1)");
    expect(CSS).toContain("animation: sound-card-out 0.16s cubic-bezier(0.4, 0, 1, 1)");
    expect(card).toMatch(/const IN = \{ ms: 260, easing: Easing\.bezier\(0\.34, 1\.46, 0\.64, 1\) \};/);
    expect(card).toMatch(/const OUT = \{ ms: 160, easing: Easing\.bezier\(0\.4, 0, 1, 1\) \};/);
    expect(card).toMatch(/outputRange: \[0\.16, 1\]/);
  });
});
