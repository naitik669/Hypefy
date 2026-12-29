import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { BULGE, BURST, ENTRANCES, NAV_MS, POLL, REACT_POP, REHYPE, RISE_LAG_MS, SHEET, closes, dismissAt, dragTo, fanDelay, type Curve } from "../apps/mobile/src/motion/figures";

/**
 * The phone's movements against the web's. The figures are compared with
 * the keyframes in globals.css themselves, so retiming one on the site
 * fails here; the sheet's rules are driven.
 */

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const CSS = strip(readFileSync("src/app/globals.css", "utf8"));
const read = (p: string) => readFileSync(p, "utf8");
/** Source with comments and imports out, so neither can satisfy an assertion. */
const code = (p: string) =>
  strip(read(p).replace(/\{\/\*[\s\S]*?\*\/\}/g, "")).replace(/^import[\s\S]*?from "[^"]+";$/gm, "");

/** A block's body, braces matched, from the first `head {`. */
function block(css: string, head: string): string {
  const at = css.indexOf(`${head} {`);
  if (at < 0) throw new Error(`no ${head} in globals.css`);
  const start = css.indexOf("{", at) + 1;
  let depth = 1;
  let i = start;
  for (; depth > 0; i++) depth += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0;
  return css.slice(start, i - 1);
}

/** Where a keyframe starts: the transform and opacity in its `from`. */
function startOf(name: string) {
  const from = block(block(CSS, `@keyframes ${name}`), "from");
  const y = from.match(/translateY\((-?[\d.]+)px\)/);
  const scale = from.match(/scale\(([\d.]+)\)/);
  return { ...(y ? { y: Number(y[1]) } : {}), ...(scale ? { scale: Number(scale[1]) } : {}) };
}

/** [percent, scale] for every step that sets a scale. */
function scales(name: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of block(CSS, `@keyframes ${name}`).matchAll(/([\d]+)%\s*\{([^}]*)\}/g)) {
    const s = m[2].match(/scale\(([\d.]+)\)/);
    if (s) out.push([Number(m[1]) / 100, Number(s[1])]);
  }
  return out;
}

const NAMED: Record<string, Curve> = { "ease-out": [0, 0, 0.58, 1], "ease-in": [0.42, 0, 1, 1] };

/** The time and curve of `keyframe` wherever the text declares it. */
function timing(text: string, keyframe: string): { ms: number; curve: Curve } {
  const m = text.match(new RegExp(`${keyframe} ([\\d.]+)(ms|s)(?: [\\d.]+s)? (cubic-bezier\\(([^)]*)\\)|ease-out|ease-in)`));
  if (!m) throw new Error(`no timing for ${keyframe}`);
  const curve = m[4] ? (m[4].split(",").map(Number) as unknown as Curve) : NAMED[m[3]];
  return { ms: Math.round(Number(m[1]) * (m[2] === "s" ? 1000 : 1)), curve };
}

const HOLD = "src/components/layout/NavHoldMenu.tsx";

describe("what arrives, arrives as on the web", () => {
  const same: [keyof typeof ENTRANCES, string, string?][] = [
    ["message", "msg-in"],
    ["menu", "menu-pop"],
    ["held", "held-lift"],
    ["tile", "held-tile"],
    ["receipt", "receipt-in"],
    ["page", "page-enter"],
    ["countUp", "rehype-count-up"],
    ["countDown", "rehype-count-down"],
    ["veil", "switch-veil"],
    ["rise", "switch-rise", HOLD],
  ];
  it.each(same)("%s is %s", (ours, keyframe, where) => {
    const { from, ms, curve } = ENTRANCES[ours];
    expect({ ms, curve }).toEqual(timing(where ? read(where) : CSS, keyframe));
    // The counts and the veil write their start in percent or have none.
    const start = keyframe.startsWith("rehype-count") ? Number(block(block(CSS, `@keyframes ${keyframe}`), "0%").match(/translateY\((-?\d+)px\)/)![1]) : null;
    expect(from).toEqual(start === null ? startOf(keyframe) : { y: start });
  });

  it("a notice is the web's toast, coming from below because it sits at the foot", () => {
    const start = startOf("toast-drop");
    expect(ENTRANCES.notice).toEqual({ from: { y: -start.y!, scale: start.scale }, ...timing(CSS, "toast-drop") });
  });

  it("Create's options fly out of the button, the middle ones first", () => {
    const web = read(HOLD);
    expect({ ms: ENTRANCES.fan.ms, curve: ENTRANCES.fan.curve }).toEqual(timing(web, "arc-fan"));
    expect(block(block(CSS, "@keyframes arc-fan"), "from")).toContain(`scale(${ENTRANCES.fan.from.scale})`);
    expect(web).toMatch(/Math\.abs\(i - \(ordered\.length - 1\) \/ 2\) \* 40/);
    expect([0, 1, 2, 3].map((i) => fanDelay(i, 4))).toEqual([60, 20, 20, 60]);
    expect(web).toMatch(/\(actions\.length - 1 - i\) \* 38/);
    expect(RISE_LAG_MS).toBe(38);
  });

  it("a reaction, the top bar's star and a bookmark swell at the web's steps", () => {
    expect(REACT_POP.steps).toEqual(scales("react-pop"));
    expect(BULGE.steps).toEqual(scales("notif-bulge"));
    expect(BURST.steps).toEqual(scales("hype-burst"));
    for (const [ours, name] of [[REACT_POP, "react-pop"], [BULGE, "notif-bulge"], [BURST, "hype-burst"]] as const)
      expect({ ms: ours.ms, curve: ours.curve }).toEqual(timing(CSS, name));
  });

  it("a poll's bars, numbers and Top tag move on the web's figures", () => {
    const web = code("src/components/feed/PollBlock.tsx");
    expect(web).toContain(`GROW_MS = ${POLL.growMs}`);
    expect(web).toContain(`STAGGER_MS = ${POLL.lagMs}`);
    expect(web).toContain(`/ ${POLL.countMs})`);
    const nums = (s: string) => s.split(",").map(Number);
    expect(nums(web.match(/ease-\[cubic-bezier\(([^)]*)\)\]/)![1])).toEqual(POLL.curve);
    const tag = web.match(/poll-tag_(\d+)ms_cubic-bezier\(([^)]*)\)_(\d+)ms/)!;
    expect([Number(tag[1]), nums(tag[2]), Number(tag[3])]).toEqual([POLL.tag.ms, POLL.tag.curve, POLL.tag.lagMs]);
    expect(startOf("poll-tag").scale).toBe(POLL.tag.from);
  });

  it("the rehype arrows turn, and turn back, on the web's clock", () => {
    const { on, off, peak } = REHYPE;
    const b = block(CSS, ".rehype-on .rehype-b");
    expect({ ms: on.ms, curve: on.curve }).toEqual(timing(b, "rehype-spin"));
    expect(b).toContain(`rehype-spin 0.65s ${on.lagMs / 1000}s`);
    expect(timing(block(CSS, ".rehype-on .rehype-a"), "rehype-spin").ms).toBe(on.ms + on.lagMs);
    expect(timing(CSS, "rehype-swell")).toEqual({ ms: on.ms, curve: on.swellCurve });
    expect(scales("rehype-swell")).toEqual([[0, 1], [peak, on.swell], [1, 1]]);
    expect(scales("rehype-shrink")).toEqual([[0, 1], [peak, off.shrink], [1, 1]]);
    expect(timing(CSS, "rehype-shrink")).toEqual({ ms: off.ms, curve: off.curve });
    const back = block(block(CSS, "@keyframes rehype-back"), "45%");
    expect(back).toContain(`rotate(${off.turn}deg)`);
    expect(back).toContain(`opacity: ${off.dim}`);
    expect(block(CSS, "@keyframes rehype-spin")).toContain(`rotate(${on.turn}deg)`);
  });

  it("the bottom bar takes the web's 300ms", () => {
    const web = read("src/components/layout/BottomNav.tsx");
    expect(web).toContain(`transition-transform duration-${NAV_MS}`);
    expect(web).toContain(`transition-all duration-${NAV_MS}`);
  });
});

describe("a sheet, held", () => {
  const WEB = strip(read("src/components/ui/BottomSheet.tsx"));

  it("comes and goes in the web's times", () => {
    expect(WEB).toContain(`const SETTLE_MS = ${SHEET.settleMs};`);
    expect(WEB).toContain(`const LEAVE_MS = ${SHEET.leaveMs};`);
  });

  it("closes past half its height, but never asks for more than a quarter of the screen", () => {
    expect(WEB).toMatch(/Math\.min\(Math\.max\(sheetHeight \* 0\.5, 72\), screen \* DISMISS_SCREEN\)/);
    expect(WEB).toContain("const DISMISS_SCREEN = 0.25;");
    expect(dismissAt(300, 800)).toBe(150);
    expect(dismissAt(100, 800)).toBe(72);
    expect(dismissAt(640, 800)).toBe(200);
    expect(closes(149, 5000, 300, 800)).toBe(false);
    expect(closes(151, 5000, 300, 800)).toBe(true);
  });

  it("a throw closes it sooner, a twitch or a pull up never does", () => {
    expect(WEB).toContain("const FLING = 0.55;");
    expect(closes(60, 80, 300, 800)).toBe(true);
    expect(closes(60, 400, 300, 800)).toBe(false);
    expect(closes(39, 10, 300, 800)).toBe(false);
    expect(closes(-200, 10, 300, 800)).toBe(false);
  });

  it("follows the finger down and never lifts off the foot of the screen", () => {
    expect(dragTo(90)).toBe(90);
    expect(dragTo(-90)).toBe(0);
  });

  it("every sheet moves this way: none is left on React Native's slide, which drags the dimmed page with it", () => {
    for (const f of [
      "src/library/Sheet.tsx",
      "src/safety/SafetyMenu.tsx",
      "src/share/ShareSheet.tsx",
      "src/stickers/StickerDrawer.tsx",
      "app/creator.tsx",
      "app/create-shot.tsx",
      "app/create/post.tsx",
      "app/messages/[id].tsx",
    ]) {
      const src = code(`apps/mobile/${f}`);
      expect(src, f).toMatch(/<SheetModal sheet=\{/);
      expect(src, f).toMatch(/\{\.\.\.\w+\.panel\}/);
      expect(src, f).toMatch(/\{\.\.\.\w+\.handle\}/);
      expect(src, f).not.toMatch(/transparent animationType="slide"/);
    }
  });

  it("a report being sent cannot be swiped away", () => {
    expect(code("apps/mobile/src/safety/SafetyMenu.tsx")).toMatch(/useSheet\(open, close, busy\)/);
  });
});

describe("where the movements are used", () => {
  it("only messages that came in while the chat was open move in", () => {
    const thread = code("apps/mobile/app/messages/[id].tsx");
    expect(thread).toMatch(/arriving=\{item\.created_at > newestAtLoad\}/);
    expect(thread).toMatch(/<Appear as="message" play=\{arriving\}>/);
    expect(thread).toMatch(/<Appear key=\{r\.emoji\} as="pop" play=\{!had\.has\(r\.emoji\)\}>/);
  });

  it("tab changes enter as the web's pages do, except Shots, whose video cannot fade on Android", () => {
    const tabs = code("apps/mobile/app/(tabs)/_layout.tsx");
    expect(tabs).toMatch(/sceneStyleInterpolator: pageEnter,/);
    expect(tabs).toMatch(/d\.href === "\/shots" \? \{ animation: "none" as const, sceneStyleInterpolator: undefined \}/);
  });

  it("each piece asks whether the phone wants less movement", () => {
    for (const f of ["Appear.tsx", "Pulse.tsx", "RollingCount.tsx", "SheetModal.tsx", "Slide.tsx", "rehype-turn.ts"])
      expect(code(`apps/mobile/src/motion/${f}`), f).toMatch(/const reduce = useReducedMotion\(\);/);
  });
});
