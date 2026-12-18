import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";


import { BAR_H, BAR_PLOT, BAR_W, LINE_PLOT, barSummary, compactAxis, compactLevel, lineSummary } from "../apps/mobile/src/charts/words";

/** The phone's charts read the web's: same summaries, same axis words, same geometry. */

describe("chart words", () => {
  it("axis labels compact as the web's do", () => {
    expect(compactAxis(1200)).toBe("1.2k");
    expect(compactAxis(2_500_000)).toBe("2.5m");
    expect(compactAxis(7.25)).toBe("7.3");
    expect(compactLevel(7.6)).toBe("8");
    expect(compactLevel(1500)).toBe("1.5k");
    expect(compactAxis(1000)).toBe("1k");
    expect(compactAxis(999)).toBe("999");
  });

  it("the sentences a screen reader is read", () => {
    expect(barSummary([{ label: "1 Dec", value: 2 }, { label: "2 Dec", value: 5 }], "views")).toBe(
      "7 views across 2 days, busiest 2 Dec at 5",
    );
    expect(barSummary([{ label: "1 Dec", value: 0 }], "")).toBe("0 in total across 1 day");
    expect(lineSummary([{ label: "a", value: 10 }, { label: "b", value: 7 }], "Followers")).toBe(
      "Followers 7, from 10 on a to 7 on b — down 3",
    );
    expect(lineSummary([{ label: "a", value: 4 }, { label: "b", value: 4 }], "")).toBe("Total 4, from 4 on a to 4 on b — no change");
    // A negative day (a correction row) counts as nothing, as on the web.
    expect(barSummary([{ label: "1 Dec", value: -3 }, { label: "2 Dec", value: 2 }], "views")).toBe(
      "2 views across 2 days, busiest 2 Dec at 2",
    );
  });

  it("the same viewBoxes and plot boxes as the web's", () => {
    const bar = readFileSync("src/components/charts/BarChart.tsx", "utf8");
    const line = readFileSync("src/components/charts/LineChart.tsx", "utf8");
    expect(bar).toContain("const PLOT: Box = { x: 30, y: 8, width: W - 38, height: H - 30 };");
    expect(BAR_PLOT).toEqual({ x: 30, y: 8, width: 320 - 38, height: 140 - 30 });
    expect(line).toContain("const PLOT: Box = { x: 34, y: 8, width: W - 42, height: H - 30 };");
    expect(LINE_PLOT).toEqual({ x: 34, y: 8, width: 320 - 42, height: 140 - 30 });
    for (const src of [bar, line]) expect(src).toMatch(/const W = 320;\s*const H = 140;/);
    expect([BAR_W, BAR_H]).toEqual([320, 140]);
  });
});
