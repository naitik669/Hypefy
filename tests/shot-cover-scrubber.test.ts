import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { clampCoverTime } from "@/lib/cover-time";

/**
 * 8 Dec: "for cover selection users must be allowed to navigate through the
 * whole video to pick the cover". Edit cover was six frames to tap; now it
 * is a slider over the whole clip, with the big player held on the frame.
 */

describe("clampCoverTime: any time in the clip, never outside it", () => {
  it("anywhere from the first frame to just before the end", () => {
    expect(clampCoverTime(0, 8)).toBe(0);
    expect(clampCoverTime(3.3, 8)).toBe(3.3);
    expect(clampCoverTime(7.95, 8)).toBeCloseTo(7.95);
    expect(clampCoverTime(8, 8)).toBeCloseTo(7.95);
    expect(clampCoverTime(-1, 8)).toBe(0);
  });

  it("no length known: only the lower bound", () => {
    expect(clampCoverTime(5, 0)).toBe(5);
    expect(clampCoverTime(Number.NaN, 8)).toBe(0);
  });
});

/** Source without comments or imports, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

describe("the editor's Cover tool scrubs the whole clip", () => {
  const ed = code("src/components/create/ShotEditor.tsx");
  const sc = code("src/components/create/ShotCoverScrubber.tsx");

  it("Cover opens the scrubber with the clip's full length, not the six-frame strip", () => {
    expect(ed).toContain("<ShotCoverScrubber key={url} src={url} duration={duration} value={coverTime} onChange={setCoverTime} />");
    expect(ed).not.toContain("<ShotCoverPicker");
  });

  it("the slider runs from 0 to the full duration", () => {
    const input = sc.slice(sc.indexOf('type="range"'), sc.indexOf("/>", sc.indexOf('type="range"')));
    expect(input).toContain("min={0}");
    expect(input).toContain("max={Math.max(duration, 0.05)}");
    expect(input).toContain("onChange={(e) => onChange(clampCoverTime(Number(e.target.value), duration))}");
  });

  it("while choosing, the big player stops on the chosen frame and does not loop back", () => {
    expect(ed).toContain("el.pause();\n    el.currentTime = clampCoverTime(coverTime ?? 0, duration);");
    const upd = ed.slice(ed.indexOf("onTimeUpdate={(e) => {"));
    expect(upd.slice(0, 120)).toContain('if (tool === "cover") return;');
  });
});
