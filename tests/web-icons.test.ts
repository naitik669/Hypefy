import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import sharp from "sharp";

/**
 * The tab and desktop-install icons carry their own rounded corners, because
 * no browser or desktop shell rounds them. The iOS home-screen icon and the
 * Android maskable icon stay square and opaque, because those platforms cut
 * their own shape and would show ours inside it. See scripts/gen-web-icons.mjs.
 */

async function alphaAt(buf: Buffer, pts: [number, number][]) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    size: [info.width, info.height],
    alpha: pts.map(([fx, fy]) => {
      const x = Math.min(info.width - 1, Math.round(fx * (info.width - 1)));
      const y = Math.min(info.height - 1, Math.round(fy * (info.height - 1)));
      return data[(y * info.width + x) * 4 + 3];
    }),
    minAlpha: (() => {
      let m = 255;
      for (let i = 3; i < data.length; i += 4) m = Math.min(m, data[i]);
      return m;
    })(),
  };
}

/** The PNG entries of an .ico, by declared size. */
function icoEntries(buf: Buffer) {
  expect(buf.readUInt16LE(2), "not an icon file").toBe(1);
  const n = buf.readUInt16LE(4);
  return Array.from({ length: n }, (_, i) => {
    const o = 6 + i * 16;
    const len = buf.readUInt32LE(o + 8);
    const at = buf.readUInt32LE(o + 12);
    return { size: buf.readUInt8(o) || 256, data: buf.subarray(at, at + len) };
  });
}

// Four corners clear and the middle of each edge solid. A circle passes both
// too, so expectRounded also checks a point on the diagonal.
const CORNERS: [number, number][] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
];
const EDGE_MIDS: [number, number][] = [
  [0.5, 0],
  [0, 0.5],
  [1, 0.5],
  [0.5, 1],
];

async function expectRounded(buf: Buffer, label: string) {
  const c = await alphaAt(buf, CORNERS);
  expect(c.alpha, `${label}: corners should be see-through`).toEqual([0, 0, 0, 0]);
  const e = await alphaAt(buf, EDGE_MIDS);
  expect(e.alpha, `${label}: edge midpoints should be solid`).toEqual([255, 255, 255, 255]);
  // 22% radius: a point 12% in along the diagonal is solid (a circle would
  // still be clear there: 0.12 < 1 - 1/√2 ≈ 0.146).
  const d = await alphaAt(buf, [[0.12, 0.12]]);
  expect(d.alpha[0], `${label}: should be a rounded square, not a circle`).toBe(255);
}

describe("browser tab and desktop-install icons have rounded corners", () => {
  for (const [path, size] of [
    ["src/app/icon.png", 256],
    ["public/icons/icon-192.png", 192],
    ["public/icons/icon-512.png", 512],
  ] as const) {
    it(path, async () => {
      const buf = readFileSync(path);
      expect((await alphaAt(buf, [])).size).toEqual([size, size]);
      await expectRounded(buf, path);
    });
  }

  it("public/favicon.ico, every size inside it", async () => {
    const entries = icoEntries(readFileSync("public/favicon.ico"));
    expect(entries.map((e) => e.size)).toEqual([16, 32, 48]);
    for (const e of entries) {
      // At 16px the corner fade is a pixel or two; corners and edges still hold.
      await expectRounded(Buffer.from(e.data), `favicon.ico ${e.size}px`);
    }
  });
});

describe("icons the OS rounds itself stay square and opaque", () => {
  for (const [path, size] of [
    ["public/icons/apple-touch-icon.png", 180],
    ["public/icons/icon-maskable-512.png", 512],
  ] as const) {
    it(path, async () => {
      expect(existsSync(path), `${path} missing`).toBe(true);
      const r = await alphaAt(readFileSync(path), CORNERS);
      expect(r.size).toEqual([size, size]);
      expect(r.minAlpha, `${path} has transparent pixels`).toBe(255);
    });
  }

  it("the apple-touch-icon link points at the square file, not a rounded one", () => {
    const src = readFileSync("src/app/layout.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const apple = src.match(/\bapple:\s*(\{[^}]*\}|"[^"]*")/g);
    expect(apple, "no apple icon in metadata").toHaveLength(1);
    expect(apple![0]).toContain('"/icons/apple-touch-icon.png"');
  });

  it("the manifest keeps the maskable icon separate from the rounded ones", async () => {
    const { default: manifest } = await import("../src/app/manifest");
    const icons = manifest().icons ?? [];
    const maskable = icons.filter((i) => i.purpose === "maskable").map((i) => i.src);
    const any = icons.filter((i) => i.purpose === "any").map((i) => i.src);
    expect(maskable).toEqual(["/icons/icon-maskable-512.png"]);
    expect(any).toEqual(["/icons/icon-192.png", "/icons/icon-512.png"]);
  });
});
