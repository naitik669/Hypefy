import { describe, it, expect } from "vitest";
import { readPaint, readColor, splitTop, linearLine, readBorder, readHardShadow } from "../packages/core/src/css-paint";
import { CHAT_THEMES, BUBBLE_STYLES } from "../packages/core/src/chat-looks";

describe("colours", () => {
  it("hex with and without alpha, rgba, transparent", () => {
    expect(readColor("#fff8")).toEqual({ hex: "#ffffff", alpha: 0x88 / 255 });
    expect(readColor("#a3e635")).toEqual({ hex: "#a3e635", alpha: 1 });
    expect(readColor("#a3e63580")).toEqual({ hex: "#a3e635", alpha: 0x80 / 255 });
    expect(readColor("rgba(163,230,53,0.10)")).toEqual({ hex: "#a3e635", alpha: 0.1 });
    expect(readColor("transparent")).toEqual({ hex: "#000000", alpha: 0 });
    expect(readColor("nonsense")).toBeNull();
  });
});

describe("layers", () => {
  it("commas inside a function do not split layers", () => {
    expect(splitTop("radial-gradient(a, b), #000")).toEqual(["radial-gradient(a, b)", "#000"]);
  });

  it("every background in the catalogue reads, every layer of it", () => {
    const all = [
      ...CHAT_THEMES.flatMap((t) => [t.background, t.mine.background, t.theirs.background]),
      ...BUBBLE_STYLES.map((b) => b.bubble.background),
    ];
    for (const css of all) {
      expect(readPaint(css).length, css).toBe(splitTop(css).length);
    }
  });

  it("a linear gradient keeps its angle and its stops", () => {
    expect(readPaint("linear-gradient(180deg, #0b0d1f 0%, #0a0a12 100%)")).toEqual([
      {
        kind: "linear",
        angle: 180,
        stops: [
          { color: "#0b0d1f", opacity: 1, offset: 0 },
          { color: "#0a0a12", opacity: 1, offset: 1 },
        ],
      },
    ]);
  });

  it("unplaced stops are spaced evenly, as CSS spaces them", () => {
    const [l] = readPaint("linear-gradient(90deg, #0e7490, #7e22ce, #be123c, #0e7490)");
    expect(l.kind === "linear" && l.stops.map((s) => +s.offset.toFixed(3))).toEqual([0, 0.333, 0.667, 1]);
  });

  it("a stop between two placed ones lands between them", () => {
    const [l] = readPaint("linear-gradient(90deg, #1f1f1f 30%, #4b4b4b, #1f1f1f 70%)");
    expect(l.kind === "linear" && l.stops.map((s) => s.offset)).toEqual([0.3, 0.5, 0.7]);
  });

  it("a stop with two positions is a hard band: two stops of one colour", () => {
    const [l] = readPaint("linear-gradient(90deg, #000000 0% 50%, #ffffff 50% 100%)");
    expect(l.kind === "linear" && l.stops.map((x) => [x.color, x.offset])).toEqual([
      ["#000000", 0],
      ["#000000", 0.5],
      ["#ffffff", 0.5],
      ["#ffffff", 1],
    ]);
  });

  it("transparent fades from its neighbour's colour, not from black", () => {
    const [r] = readPaint("radial-gradient(120% 60% at 50% 0%, rgba(163,230,53,0.10), transparent 70%)");
    expect(r).toEqual({
      kind: "radial",
      rx: { value: 1.2, unit: "%" },
      ry: { value: 0.6, unit: "%" },
      cx: 0.5,
      cy: 0,
      stops: [
        { color: "#a3e635", opacity: 0.1, offset: 0 },
        { color: "#a3e635", opacity: 0, offset: 0.7 },
      ],
    });
  });

  it("radial sizes in px stay px", () => {
    const [r] = readPaint("radial-gradient(1.5px 1.5px at 20% 30%, #fff8, transparent)");
    expect(r.kind === "radial" && [r.rx, r.cx, r.cy]).toEqual([{ value: 1.5, unit: "px" }, 0.2, 0.3]);
  });

  it("repeating bands keep their widths and period", () => {
    const [b] = readPaint("repeating-linear-gradient(135deg, #ff9ad5 0 10px, #ffb8e0 10px 20px)");
    expect(b).toEqual({
      kind: "bands",
      angle: 135,
      period: 20,
      bands: [
        { color: "#ff9ad5", opacity: 1, from: 0, to: 10 },
        { color: "#ffb8e0", opacity: 1, from: 10, to: 20 },
      ],
    });
  });

  it("the arcade grid is two band layers over a colour, in CSS order", () => {
    const layers = readPaint(CHAT_THEMES.find((t) => t.id === "theme-arcade")!.background);
    expect(layers.map((l) => l.kind)).toEqual(["bands", "bands", "color"]);
    expect(layers.map((l) => (l.kind === "bands" ? l.angle : null))).toEqual([0, 90, null]);
  });

  it("something unknown is no layer, never a throw", () => {
    expect(readPaint("conic-gradient(red, blue)")).toEqual([]);
    expect(readPaint("")).toEqual([]);
  });
});

describe("geometry", () => {
  it("180deg runs top to bottom; 90deg left to right", () => {
    const d = linearLine(180, 100, 50);
    expect([d.x1, d.y1, d.x2, d.y2].map((n) => Math.round(n) + 0)).toEqual([50, 0, 50, 50]);
    const r = linearLine(90, 100, 50);
    expect([r.x1, r.y1, r.x2, r.y2].map((n) => Math.round(n) + 0)).toEqual([0, 25, 100, 25]);
  });

  it("a diagonal is long enough to reach the corners", () => {
    const r = linearLine(135, 100, 100);
    expect(Math.hypot(r.x2 - r.x1, r.y2 - r.y1)).toBeCloseTo(Math.SQRT2 * 100);
  });
});

describe("borders and shadows", () => {
  it("reads width, style and colour", () => {
    expect(readBorder("2px dashed #ff7ab8")).toEqual({ width: 2, style: "dashed", color: "#ff7ab8" });
    expect(readBorder("1px solid rgba(255,255,255,0.28)")).toEqual({ width: 1, style: "solid", color: "rgba(255,255,255,0.28)" });
    expect(readBorder(undefined)).toBeNull();
  });

  it("a hard shadow is an offset and a colour", () => {
    expect(readHardShadow("3px 3px 0 #2a2000")).toEqual({ x: 3, y: 3, color: "#2a2000" });
    expect(readHardShadow("0 4px 12px rgba(0,0,0,.3)")).toBeNull();
  });
});
