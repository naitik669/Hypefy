import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { aboveComments, pinch, TALK, TALK_TALL } from "../apps/mobile/src/shots/stage";

/** A Shot making room for its comments, and two fingers looking closer at it. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const REEL = code("apps/mobile/app/(tabs)/shots.tsx");
const SHEET = code("apps/mobile/src/shots/CommentsSheet.tsx");
const VIEW = code("apps/mobile/src/comments/CommentsView.tsx");

describe("the picture above the comments", () => {
  it("fills the half it is given, 9:16, against the top of the screen", () => {
    const [w, h] = [400, 900];
    const { scale, shift } = aboveComments(w, h);
    const tall = (w * scale * 16) / 9;
    expect(tall).toBeCloseTo(h / 2);
    // About the page's middle: the top edge of the clip lands on the top of the screen.
    expect(h / 2 + shift - tall / 2).toBeCloseTo(0);
  });

  it("never grows to make room", () => {
    expect(aboveComments(100, 900).scale).toBe(1);
  });

  it("the sheet stands at the website's two heights", () => {
    const web = code("src/components/ui/BottomSheet.tsx");
    // 30 Dec: a caller can ask for its own resting height (the comments
    // make room for the post above them); without one it is still these two.
    expect(web).toContain(`const rest = restProp ?? (size === "tall" ? 0.8 : ${TALK});`);
    expect(web).toContain(`top: screen * ${TALK_TALL}`);
    expect(SHEET).toContain("height: height * (tall ? TALK_TALL : TALK)");
  });

  it("follows the sheet, and is not dimmed or stopped by it", () => {
    expect(REEL).toMatch(/translateY: talk\.y\.interpolate\(\{ inputRange: \[0, half\], outputRange: \[up\.shift, 0\], extrapolate: "clamp" \}\)/);
    expect(REEL).toMatch(/scale: talk\.y\.interpolate\(\{ inputRange: \[0, half\], outputRange: \[up\.scale, 1\], extrapolate: "clamp" \}\)/);
    expect(REEL.match(/const running = [^;]*;/)![0]).not.toContain("talking");
    expect(SHEET).toContain("<SheetModal sheet={sheet} dim={0}>");
  });

  it("the picture, its words and nothing else are on the stage", () => {
    const stage = REEL.slice(REEL.indexOf("<Animated.View style={[styles.fill, stage]}>"), REEL.indexOf("{!talking && <ShotShade"));
    for (const part of ["<VideoView", "<ShotWords", "shot.poster_url"]) expect(stage, part).toContain(part);
    expect(stage).not.toContain("styles.rail");
    expect(REEL).toContain("[styles.rail, talking && styles.away]");
    expect(REEL).toContain("[styles.words, talking && styles.away]");
  });

  it("a face in the comments closes the sheet before opening the profile", () => {
    const row = VIEW.slice(VIEW.indexOf("function Row("));
    expect(row).toMatch(/onLeave\?\.\(\);\s*router\.push\(/);
    expect(VIEW).toContain("onLeave={sheet?.onLeave}");
  });

  it("the count beside the button follows the comments", () => {
    expect(VIEW).toContain("if (total !== null) onCount?.(total);");
  });
});

describe("two fingers on a Shot", () => {
  const at = (x: number) => ({ pageX: x, pageY: 0 });
  const run = () => {
    const said: string[] = [];
    return { said, p: pinch({ start: () => said.push("start"), scale: (s) => said.push(String(s)), end: () => said.push("end") }) };
  };

  it("one finger is not a pinch", () => {
    const { said, p } = run();
    expect(p.wants([at(0)])).toBe(false);
    expect(p.wants([at(0), at(9)])).toBe(true);
    p.move([at(0)]);
    p.stop();
    expect(said).toEqual([]);
  });

  it("follows the gap between them, no smaller than it was and no more than four times", () => {
    const { said, p } = run();
    p.move([at(0), at(100)]);
    p.move([at(0), at(250)]);
    p.move([at(0), at(20)]);
    p.move([at(0), at(9000)]);
    expect(said).toEqual(["start", "2.5", "1", "4"]);
  });

  it("ends once, when either finger lifts, and can begin again", () => {
    const { said, p } = run();
    p.move([at(0), at(100)]);
    p.move([at(0)]);
    expect(said).toEqual(["start", "end"]);
    p.stop();
    p.move([at(0), at(50)]);
    expect(said).toEqual(["start", "end", "start"]);
  });

  it("the clip stops for it and the reel does not turn", () => {
    expect(REEL).toMatch(/const running = [^;]*&& !pinching;/);
    expect(REEL).toContain("scrollEnabled={!heldStill}");
    expect(REEL).toContain("onPinch={setHeldStill}");
    expect(REEL).toContain("onMoveShouldSetPanResponderCapture: (e) => p.wants(e.nativeEvent.touches)");
    expect(REEL).toContain("onPanResponderTerminate: () => p.stop()");
    expect(REEL).toMatch(/toValue: 1, duration: 220/);
  });
});
