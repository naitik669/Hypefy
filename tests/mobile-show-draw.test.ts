import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { NextRequest } from "next/server";
import { paintStroke } from "@/lib/draw";
import { isOpenPath } from "@/lib/invite-gate";
import type { Stroke } from "../packages/core/src/draw-brushes";
import { MAX_POINTS, MAX_STROKES, arrowPath, drawingSvg, readDrawing, strokeMarks, strokePath } from "../packages/core/src/draw-svg";
import { paintDrawing } from "@/lib/show-draw-sharp";
import { WEDGE, keptStroke, knob, liveLook, paintOnServer, sizeAt, type DrawFetch } from "../apps/mobile/src/create/draw";

const guard = vi.hoisted(() => ({ calls: [] as unknown[][], answer: null as Response | null }));
vi.mock("@/lib/api-guard", () => ({
  guardApi: async (...args: unknown[]) => {
    guard.calls.push(args);
    return guard.answer;
  },
}));
import { POST } from "@/app/api/shows/draw/route";

/**
 * Drawing on a phone Show (18 Dec 2026). The web paints strokes on a
 * canvas; the phone has none, so the site paints them from SVG (core
 * draw-svg) with sharp. The SVG path is checked against the web's own
 * canvas calls, the painting against real pixels, the route by calling it,
 * and the phone's arithmetic and request by driving them. JSX is read as
 * text with comments stripped.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const pen = (points: Stroke["points"], over: Partial<Stroke> = {}): Stroke => ({ brush: "pen", color: "#ef4444", size: 6, points, ...over });

/** The web's canvas painting, recorded as path commands in SVG's letters. */
function webPath(s: Stroke): string {
  let d = "";
  const r = (v: number) => String(Math.round(v * 100) / 100);
  const ctx = {
    save() {},
    restore() {},
    beginPath() {},
    stroke() {},
    moveTo: (x: number, y: number) => (d += `M${r(x)} ${r(y)}`),
    lineTo: (x: number, y: number) => (d += `L${r(x)} ${r(y)}`),
    quadraticCurveTo: (a: number, b: number, x: number, y: number) => (d += `Q${r(a)} ${r(b)} ${r(x)} ${r(y)}`),
  };
  paintStroke(ctx as unknown as CanvasRenderingContext2D, s);
  return d;
}

describe("the SVG draws what the web's canvas draws", () => {
  const pts = [
    { x: 10, y: 20 },
    { x: 30.123, y: 25 },
    { x: 55, y: 60.5 },
    { x: 80, y: 40 },
  ];
  it("a stroke: the same curves through the same midpoints", () => {
    expect(strokePath(pts)).toBe(webPath(pen(pts)));
  });
  it("a dot: the same hair-width line", () => {
    expect(strokePath([{ x: 5, y: 5 }])).toBe(webPath(pen([{ x: 5, y: 5 }])));
  });
  it("an arrow: the same line and head", () => {
    const s = pen(pts, { brush: "arrow", size: 8 });
    expect(arrowPath(s)).toBe(webPath(s));
  });

  it("each brush's marks carry the web's width, alpha and cap; neon is glow, stroke, white core", () => {
    expect(strokeMarks(pen(pts, { brush: "highlighter", size: 10 }))).toMatchObject([{ width: 30, opacity: 0.4, cap: "butt", blur: 0 }]);
    expect(strokeMarks(pen(pts, { brush: "marker", size: 10 }))).toMatchObject([{ width: 18, opacity: 0.92, cap: "square" }]);
    const neon = strokeMarks(pen(pts, { brush: "neon", size: 10, color: "#38bdf8" }));
    expect(neon).toMatchObject([
      { color: "#38bdf8", width: 10, blur: 11 },
      { color: "#38bdf8", width: 10, blur: 0 },
      { color: "#ffffff", width: 3.8, opacity: 0.9, blur: 0 },
    ]);
  });

  it("an eraser masks what came before it, not what came after", () => {
    const svg = drawingSvg(
      {
        frame: { width: 100, height: 100 },
        strokes: [pen(pts), { brush: "eraser", color: "#000000", size: 4, points: pts }, pen(pts, { color: "#a3e635" })],
      },
      { width: 100, height: 100 },
    );
    const masked = svg.match(/<g mask="url\(#m0\)">([\s\S]*?)<\/g>/)?.[1] ?? "";
    expect(masked).toContain('stroke="#ef4444"');
    expect(masked).not.toContain("#a3e635");
    expect(svg).toContain('stroke="#a3e635"');
  });

  it("the frame maps onto the photo by the cover fit, as the web's setTransform", () => {
    // A 400x400 photo under a 100x200 frame: scale 0.5, 100px cut off each side.
    const svg = drawingSvg({ frame: { width: 100, height: 200 }, strokes: [pen(pts)] }, { width: 400, height: 400 });
    expect(svg).toContain('<g transform="matrix(2 0 0 2 100 0)">');
    expect(svg).toContain('width="400" height="400"');
  });
});

describe("reading a drawing off the wire", () => {
  const ok = { frame: { width: 100, height: 200 }, strokes: [pen([{ x: 1, y: 2 }])] };
  it("a good one comes through as it was", () => {
    expect(readDrawing(ok)).toEqual(ok);
  });
  it("anything that could become markup, or is too much, is refused", () => {
    const bad = (strokes: unknown[], frame: unknown = ok.frame) => readDrawing({ frame, strokes });
    expect(bad([pen([{ x: 1, y: 2 }], { color: '#fff" onload="x' })])).toBeNull();
    expect(bad([pen([{ x: 1, y: 2 }], { color: "red" })])).toBeNull();
    expect(bad([pen([{ x: 1, y: 2 }], { brush: "spray" as never })])).toBeNull();
    expect(bad([pen([{ x: 1, y: 2 }], { size: 41 })])).toBeNull();
    expect(bad([pen([{ x: Number.NaN, y: 2 }])])).toBeNull();
    expect(bad([pen([])])).toBeNull();
    expect(bad([pen(Array.from({ length: MAX_POINTS + 1 }, () => ({ x: 1, y: 1 })))])).toBeNull();
    expect(bad(Array.from({ length: MAX_STROKES + 1 }, () => pen([{ x: 1, y: 1 }])))).toBeNull();
    expect(bad([], { width: 0, height: 10 })).toBeNull();
    expect(readDrawing("x")).toBeNull();
  });
});

async function pixels(bytes: Uint8Array) {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  return (x: number, y: number) => {
    const i = (y * info.width + x) * info.channels;
    return [data[i], data[i + 1], data[i + 2]];
  };
}
const white = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
const reddish = ([r, g, b]: number[]) => r > 200 && g < 120 && b < 120;
const whiteish = ([r, g, b]: number[]) => r > 240 && g > 240 && b > 240;

describe("the site paints it into the photo", () => {
  it("where it was drawn, at the photo's own size, and nowhere else", async () => {
    const out = await paintDrawing(await white(200, 400), { frame: { width: 100, height: 200 }, strokes: [pen([{ x: 10, y: 100 }, { x: 90, y: 100 }])] });
    expect([out.width, out.height]).toEqual([200, 400]);
    const px = await pixels(out.bytes);
    expect(reddish(px(100, 200))).toBe(true);
    expect(whiteish(px(100, 260))).toBe(true);
  });

  it("through the cover fit: a frame narrower than the photo sees its middle", async () => {
    // 400x400 photo, 100x200 frame: frame x=50 lands on photo x=(50+50)/0.5=200.
    const out = await paintDrawing(await white(400, 400), { frame: { width: 100, height: 200 }, strokes: [pen([{ x: 50, y: 20 }, { x: 50, y: 180 }])] });
    const px = await pixels(out.bytes);
    expect(reddish(px(200, 200))).toBe(true);
    expect(whiteish(px(100, 200))).toBe(true);
  });

  it("a photo stored on its side is turned upright first, as the phone showed it", async () => {
    // 200x400 pixels marked "rotate 90°": seen as 400 wide, 200 tall.
    const sideways = await sharp({ create: { width: 200, height: 400, channels: 3, background: "#ffffff" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const out = await paintDrawing(sideways, { frame: { width: 200, height: 100 }, strokes: [pen([{ x: 10, y: 50 }, { x: 190, y: 50 }])] });
    expect([out.width, out.height]).toEqual([400, 200]);
    const px = await pixels(out.bytes);
    expect(reddish(px(200, 100))).toBe(true);
  });

  it("the eraser takes ink out and leaves the photo", async () => {
    const out = await paintDrawing(await white(200, 400), {
      frame: { width: 100, height: 200 },
      strokes: [pen([{ x: 10, y: 100 }, { x: 90, y: 100 }]), { brush: "eraser", color: "#000000", size: 4, points: [{ x: 50, y: 90 }, { x: 50, y: 110 }] }],
    });
    const px = await pixels(out.bytes);
    expect(whiteish(px(100, 200))).toBe(true);
    expect(reddish(px(40, 200))).toBe(true);
  });
});

describe("the route", () => {
  const call = async (body: unknown) => {
    const res = await POST(new NextRequest("https://s/api/shows/draw", { method: "POST", body: JSON.stringify(body), headers: { authorization: "Bearer t" } }));
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };

  it("checks who is asking, on the cutout budget, with the request so a phone token counts", async () => {
    guard.calls = [];
    guard.answer = new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    expect((await call({})).status).toBe(401);
    expect(guard.calls[0][0]).toBe("cutout");
    expect(guard.calls[0][1]).toBeInstanceOf(Request);
    guard.answer = null;
  });

  it("refuses a drawing it can't read, or no photo", async () => {
    const photo = (await white(20, 20)).toString("base64");
    expect((await call({ photo, drawing: { frame: { width: 10, height: 10 }, strokes: [pen([{ x: 1, y: 1 }], { color: "red" })] } })).status).toBe(400);
    expect((await call({ drawing: { frame: { width: 10, height: 10 }, strokes: [] } })).status).toBe(400);
  });

  it("answers the painted photo", async () => {
    const photo = (await white(200, 400)).toString("base64");
    const got = await call({ photo, drawing: { frame: { width: 100, height: 200 }, strokes: [pen([{ x: 10, y: 100 }, { x: 90, y: 100 }])] } });
    expect(got.status).toBe(200);
    expect([got.json.width, got.json.height]).toEqual([200, 400]);
    const px = await pixels(Buffer.from(String(got.json.image), "base64"));
    expect(reddish(px(100, 200))).toBe(true);
  });

  it("not a photo is a failure the phone hears about", async () => {
    const got = await call({ photo: Buffer.from("not a jpeg").toString("base64"), drawing: { frame: { width: 10, height: 10 }, strokes: [pen([{ x: 1, y: 1 }])] } });
    expect(got.status).toBe(422);
  });

  it("the gate lets the phone through to it", () => {
    expect(isOpenPath("/api/shows/draw")).toBe(true);
    expect(isOpenPath("/api/shows/drawx")).toBe(false);
    expect(isOpenPath("/api/banner/compress")).toBe(false);
  });
});

describe("the phone's side", () => {
  it("the size wedge: thick at the top, thin at the bottom, the web's knob", () => {
    expect(sizeAt(0)).toBe(40);
    expect(sizeAt(WEDGE)).toBe(2);
    expect(sizeAt(-50)).toBe(40);
    expect(sizeAt(WEDGE / 2)).toBe(21);
    expect(knob(40)).toEqual({ side: 26, top: 0 });
    expect(knob(2).top).toBe(WEDGE);
    const web = code("src/components/shows/DrawPad.tsx");
    expect(web).toContain("h-[260px]");
    expect(web).toContain("width: 10 + (size / SIZE_MAX) * 16,");
  });

  it("the eraser shows a faint trail while it works and is kept as black", () => {
    const s: Stroke = { brush: "eraser", color: "#ffffff", size: 5, points: [{ x: 1, y: 1 }] };
    expect(liveLook(s)).toMatchObject({ brush: "highlighter", color: "rgba(255,255,255,0.35)" });
    expect(liveLook(pen([{ x: 1, y: 1 }]))).toEqual(pen([{ x: 1, y: 1 }]));
    expect(keptStroke("eraser", "#ef4444", 5, s.points).color).toBe("#000000");
    expect(keptStroke("pen", "#ef4444", 5, s.points).color).toBe("#ef4444");
  });

  it("asks the site with its token, and says plainly when it couldn't", async () => {
    const drawing = { frame: { width: 10, height: 10 }, strokes: [pen([{ x: 1, y: 1 }])] };
    const asked: Parameters<DrawFetch>[] = [];
    const answer = (ok: boolean, body: unknown): DrawFetch => async (...a) => {
      asked.push(a);
      return { ok, json: async () => body };
    };
    expect(await paintOnServer({ fetch: answer(true, { image: "abc", width: 3, height: 4 }), origin: "https://s", token: "t", photo: "P", drawing })).toEqual({ image: "abc", width: 3, height: 4 });
    expect(asked[0][0]).toBe("https://s/api/shows/draw");
    expect(asked[0][1].headers.authorization).toBe("Bearer t");
    expect(JSON.parse(asked[0][1].body)).toEqual({ photo: "P", drawing });
    asked.length = 0;
    expect(await paintOnServer({ fetch: answer(true, {}), origin: "https://s", token: null, photo: "P", drawing })).toBeNull();
    expect(await paintOnServer({ fetch: answer(true, {}), origin: "https://s", token: "t", photo: "P", drawing: { ...drawing, strokes: [] } })).toBeNull();
    expect(asked).toHaveLength(0);
    // A refusal is a refusal, whatever its body says.
    expect(await paintOnServer({ fetch: answer(false, { image: "abc", width: 3, height: 4 }), origin: "https://s", token: "t", photo: "P", drawing })).toBeNull();
    expect(await paintOnServer({ fetch: answer(true, { image: "" }), origin: "https://s", token: "t", photo: "P", drawing })).toBeNull();
    const down: DrawFetch = async () => {
      throw new Error("offline");
    };
    expect(await paintOnServer({ fetch: down, origin: "https://s", token: "t", photo: "P", drawing })).toBeNull();
  });
});

describe("the screens (JSX, read as text)", () => {
  const ARRANGE = code("apps/mobile/src/create/ShowArrange.tsx");
  const DRAW = code("apps/mobile/src/create/ShowDraw.tsx");
  const WEB_DRAW = code("src/components/shows/DrawPad.tsx");
  const CREATE = code("apps/mobile/app/create-show.tsx");

  it("Draw sits after Add music on the rail, as the web's", () => {
    const music = ARRANGE.indexOf('label="Add music"');
    const draw = ARRANGE.indexOf('<RailButton label="Draw" onPress={() => setDrawing(true)}>');
    expect(music).toBeGreaterThan(-1);
    expect(draw).toBeGreaterThan(music);
  });

  it("what was drawn sits on the photo under the stickers, and goes with Next", () => {
    const photo = ARRANGE.indexOf('accessibilityLabel="Your Show" />');
    const ink = ARRANGE.indexOf("{frame && <DrawLayer strokes={strokes} frame={frame} />}");
    const stickers = ARRANGE.indexOf("<LayerStack");
    expect(photo).toBeGreaterThan(-1);
    expect(ink).toBeGreaterThan(photo);
    expect(stickers).toBeGreaterThan(ink);
    expect(ARRANGE).toContain("onDone(readLayers(layers), strokes.length > 0 && frame ? { strokes, frame } : null)");
  });

  it("the brushes are named as the web names them", () => {
    const names = (src: string) => [...(src.match(/BRUSH_NAME: Record<Brush, string> = \{([\s\S]*?)\};/)?.[1] ?? "").matchAll(/(\w+): "([^"]+)"/g)].map((m) => `${m[1]}=${m[2]}`);
    expect(names(DRAW)).toHaveLength(6);
    expect(names(DRAW)).toEqual(names(WEB_DRAW));
    for (const label of ['accessibilityLabel="Undo stroke"', ">Clear<", ">Done<", 'accessibilityLabel="Brush"', 'accessibilityLabel="Ink"']) {
      expect(DRAW, label).toContain(label);
    }
  });

  it("the drawn photo is the one posted and previewed, and a failure is said, not swallowed", () => {
    expect(CREATE).toMatch(/const still = drawn \?\? picked;\s*const size = fitWithin\(still\.width, still\.height, UPLOAD_MAX_EDGE\);/);
    expect(CREATE).toContain("bytes: await render(still.uri, size, \"jpeg\", UPLOAD_QUALITY),");
    expect(CREATE).toContain("source={{ uri: (drawn ?? picked).uri }}");
    expect(CREATE).toMatch(/if \(!got\) \{\s*Alert\.alert\(/);
    expect(CREATE).toMatch(/setDrawn\(got\);\s*setArranged\(layers\);/);
  });
});
