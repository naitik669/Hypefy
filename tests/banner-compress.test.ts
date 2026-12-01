// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import {
  BANNER_BYTE_BUDGET,
  BANNER_MAX_TOTAL_PIXELS,
  BANNER_QUALITY_LADDER,
  compressBanner,
  ownBannerGif,
  targetWidth,
  webpPathFor,
  type EncodeWebp,
  type ReadInfo,
} from "@/lib/banner-compress";
import { handleBannerCompress, type BannerStorage } from "@/lib/banner-compress-route";
import { encodeWebp, readGifInfo } from "@/lib/banner-compress-sharp";
import { compressGifBanner } from "@/lib/banner-compress-client";
import { isGifBanner } from "@hypefy/core/profile";

/**
 * Animated banners are re-encoded as animated WebP on upload. Naitik kept the
 * 8 MB Premium allowance (1 Dec 2026) and chose to compress instead; two 4.7 MB
 * GIF banners were 6% of a day's Supabase egress. See src/lib/banner-compress.ts.
 */

const U = "9b085829-566e-4803-a6c5-601f4f2aac5f";
const GIF_PATH = `${U}/banner-1796000000000.gif`;
const bytes = (n: number) => new Uint8Array(n);
const info = (width = 900, frameHeight = 300, frames = 36): ReadInfo => async () => ({ width, frameHeight, frames });

/** An encoder whose output size per quality is set by the test, and which records what it was asked. */
function encoder(sizes: Record<number, number>) {
  const calls: { width: number; quality: number }[] = [];
  const encode: EncodeWebp = async (_gif, width, quality) => {
    calls.push({ width, quality });
    return bytes(sizes[quality]);
  };
  return { encode, calls };
}

describe("compressBanner", () => {
  it("stops at the first quality under the budget", async () => {
    const { encode, calls } = encoder({ 75: 920_000, 60: 1, 45: 1 });
    const r = await compressBanner(bytes(7_000_000), info(), encode);
    expect(r).toMatchObject({ ok: true, quality: 75, width: 900 });
    if (r.ok) expect(r.webp.byteLength).toBe(920_000);
    expect(calls).toEqual([{ width: 900, quality: 75 }]);
  });

  it("walks down the ladder while over the budget", async () => {
    const { encode, calls } = encoder({ 75: 2_400_000, 60: 1_700_000, 45: 1_300_000 });
    const r = await compressBanner(bytes(8_000_000), info(), encode);
    expect(r).toMatchObject({ ok: true, quality: 45 });
    expect(calls.map((c) => c.quality)).toEqual([75, 60, 45]);
    expect(BANNER_QUALITY_LADDER).toEqual([75, 60, 45]);
    expect(BANNER_BYTE_BUDGET).toBe(1_500_000);
  });

  it("over budget at every quality, the smallest still wins if it beats the GIF", async () => {
    const { encode } = encoder({ 75: 3_000_000, 60: 2_200_000, 45: 2_500_000 });
    const r = await compressBanner(bytes(8_000_000), info(), encode);
    expect(r).toMatchObject({ ok: true, quality: 60 });
  });

  it("keeps the GIF when no WebP is smaller", async () => {
    const { encode } = encoder({ 75: 300_000, 60: 280_000, 45: 260_000 });
    expect(await compressBanner(bytes(250_000), info(), encode)).toEqual({ ok: false, reason: "no_saving" });
  });

  it("encodes no wider than 1200px, and never wider than the GIF", async () => {
    expect(targetWidth(3000)).toBe(1200);
    expect(targetWidth(900)).toBe(900);
    const { encode, calls } = encoder({ 75: 10, 60: 10, 45: 10 });
    await compressBanner(bytes(9_000_000), info(2400, 800, 10), encode);
    expect(calls[0].width).toBe(1200);
  });

  it("refuses to decode an animation too big to hold, and anything unreadable", async () => {
    const { encode, calls } = encoder({ 75: 10, 60: 10, 45: 10 });
    const huge = info(1000, 1000, Math.floor(BANNER_MAX_TOTAL_PIXELS / 1_000_000) + 1);
    expect(await compressBanner(bytes(8_000_000), huge, encode)).toEqual({ ok: false, reason: "too_large_to_decode" });
    // Exactly at the limit is allowed.
    const atLimit = info(1000, 1000, BANNER_MAX_TOTAL_PIXELS / 1_000_000);
    expect((await compressBanner(bytes(8_000_000), atLimit, encode)).ok).toBe(true);
    const throws: ReadInfo = async () => {
      throw new Error("not a gif");
    };
    expect(await compressBanner(bytes(10), throws, encode)).toEqual({ ok: false, reason: "unreadable" });
    expect(await compressBanner(bytes(10), info(0, 300, 3), encode)).toEqual({ ok: false, reason: "unreadable" });
    expect(calls).toHaveLength(1);
  });
});

describe("which paths may be compressed", () => {
  it("only the caller's own banner GIF, named the way the edit form names it", () => {
    expect(ownBannerGif(U, GIF_PATH)).toBe(true);
    expect(ownBannerGif(U.toUpperCase(), GIF_PATH)).toBe(true);
    for (const bad of [
      `f7de5612-3fd9-41cb-9e0a-089c0a704576/banner-1796000000000.gif`,
      `${U}/banner-1796000000000.jpg`,
      `${U}/avatar-1796000000000.gif`,
      `${U}/../x/banner-1796000000000.gif`,
      `${U}/sub/banner-1796000000000.gif`,
      `x${U}/banner-1796000000000.gif`,
      null,
      42,
    ]) {
      expect(ownBannerGif(U, bad), String(bad)).toBe(false);
    }
    expect(webpPathFor(GIF_PATH)).toBe(`${U}/banner-1796000000000.gif.webp`);
    // Still read as an animated, Premium-only banner by the profile.
    expect(isGifBanner(`https://x/banners/${webpPathFor(GIF_PATH)}`)).toBe(true);
  });
});

/**
 * Storage that holds objects and records what is done to them. `lose` makes
 * an upload report success while storing nothing; `truncate` stores only
 * half of what was sent.
 */
function fakeStorage(opts: { missing?: boolean; refuseUpload?: boolean; lose?: boolean; truncate?: boolean } = {}) {
  const log: string[] = [];
  const objects = new Map<string, number>(opts.missing ? [] : [[GIF_PATH, 7_000_000]]);
  const storage: BannerStorage = {
    download: async (path) => {
      log.push(`download ${path}`);
      const size = objects.get(path);
      return size === undefined
        ? { data: null, error: { message: "not found" } }
        : { data: new Blob([bytes(size)]), error: null };
    },
    upload: async (path, body, options) => {
      log.push(`upload ${path} ${body.byteLength} ${options.contentType} upsert=${options.upsert}`);
      if (opts.refuseUpload) return { error: { message: "no" } };
      if (!opts.lose) objects.set(path, opts.truncate ? Math.floor(body.byteLength / 2) : body.byteLength);
      return { error: null };
    },
    remove: async (paths) => {
      log.push(`remove ${paths.join(",")}`);
      for (const p of paths) objects.delete(p);
      return {};
    },
    getPublicUrl: (path) => ({ data: { publicUrl: `https://x/banners/${path}` } }),
  };
  return { storage, log, objects };
}

const okEncode = encoder({ 75: 900_000, 60: 1, 45: 1 }).encode;
const base = { userId: U, isPremium: true, path: GIF_PATH, readInfo: info(), encode: okEncode };

describe("POST /api/banner/compress", () => {
  it("stores the WebP beside the GIF, reads it back whole, then removes the GIF, and answers with the new URL", async () => {
    const { storage, log } = fakeStorage();
    const a = await handleBannerCompress({ ...base, storage });
    expect(a).toEqual({
      status: 200,
      body: { url: `https://x/banners/${U}/banner-1796000000000.gif.webp`, bytes: 900_000, from: 7_000_000, quality: 75 },
    });
    expect(log).toEqual([
      `download ${GIF_PATH}`,
      `upload ${U}/banner-1796000000000.gif.webp 900000 image/webp upsert=false`,
      `download ${U}/banner-1796000000000.gif.webp`,
      `remove ${GIF_PATH}`,
    ]);
  });

  it("refuses the signed-out, non-Premium, and anyone else's file, touching nothing", async () => {
    for (const [over, status] of [
      [{ userId: null }, 401],
      [{ isPremium: false }, 403],
      [{ path: `f7de5612-3fd9-41cb-9e0a-089c0a704576/banner-1796000000000.gif` }, 400],
      [{ path: undefined }, 400],
    ] as const) {
      const { storage, log } = fakeStorage();
      const a = await handleBannerCompress({ ...base, ...over, storage });
      expect(a.status).toBe(status);
      expect(log).toEqual([]);
    }
  });

  it("a GIF it cannot shrink or cannot find stays exactly where it is", async () => {
    {
      const { storage, log } = fakeStorage({ missing: true });
      expect((await handleBannerCompress({ ...base, storage })).status).toBe(404);
      expect(log).toEqual([`download ${GIF_PATH}`]);
    }
    {
      const { storage, log } = fakeStorage();
      const big = encoder({ 75: 8_000_000, 60: 8_000_000, 45: 8_000_000 }).encode;
      const a = await handleBannerCompress({ ...base, encode: big, storage });
      expect(a).toEqual({ status: 422, body: { error: "no_saving" } });
      expect(log).toEqual([`download ${GIF_PATH}`]);
    }
  });

  it("a WebP that fails to store leaves the GIF in place", async () => {
    const { storage, log } = fakeStorage({ refuseUpload: true });
    const a = await handleBannerCompress({ ...base, storage });
    expect(a).toEqual({ status: 502, body: { error: "store_failed" } });
    expect(log.some((l) => l.startsWith("remove"))).toBe(false);
  });

  it("a WebP that cannot be read back whole is cleared away, and the GIF stays", async () => {
    for (const fault of [{ lose: true }, { truncate: true }]) {
      const { storage, log, objects } = fakeStorage(fault);
      const a = await handleBannerCompress({ ...base, storage });
      expect(a, JSON.stringify(fault)).toEqual({ status: 502, body: { error: "readback_failed" } });
      expect([...objects.keys()], JSON.stringify(fault)).toEqual([GIF_PATH]);
      expect(log).not.toContain(`remove ${GIF_PATH}`);
    }
  });
});

/** A small real animated GIF: 6 frames of noise at 1500x120, 100ms each. */
async function realGif(): Promise<Uint8Array> {
  const w = 1500;
  const h = 120;
  const frames = 6;
  const raw = Buffer.alloc(w * h * frames * 3);
  let seed = 7;
  for (let i = 0; i < raw.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    raw[i] = (seed >> 16) & 0xff;
  }
  const out = await sharp(raw, { raw: { width: w, height: h * frames, channels: 3, pageHeight: h } })
    .gif({ delay: Array(frames).fill(100), loop: 0 })
    .toBuffer();
  return new Uint8Array(out);
}

describe("the sharp encoder, on a real GIF", () => {
  it("reads the frames and writes an animated WebP with the same frames and timing, at the capped width", async () => {
    const gif = await realGif();
    expect(await readGifInfo(gif)).toEqual({ width: 1500, frameHeight: 120, frames: 6 });

    const webp = await encodeWebp(gif, targetWidth(1500), 60);
    const meta = await sharp(webp, { animated: true }).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.pages).toBe(6);
    expect(meta.width).toBe(1200);
    expect(meta.pageHeight).toBe(96);
    expect(meta.delay).toEqual([100, 100, 100, 100, 100, 100]);
    expect(meta.loop).toBe(0);
  }, 30_000);

  it("will not treat a still image as an animated banner", async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#f00" } }).png().toBuffer();
    await expect(readGifInfo(new Uint8Array(png))).rejects.toThrow(/not a gif/);
  });
});

describe("the client call", () => {
  const ok = (body: unknown, status = 200) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("returns the WebP's URL and path on success", async () => {
    let sent: { url: string; body: string } | null = null;
    const post = (async (url: string, init: RequestInit) => {
      sent = { url, body: String(init.body) };
      return new Response(JSON.stringify({ url: "https://x/w.webp" }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await compressGifBanner(GIF_PATH, post)).toEqual({ url: "https://x/w.webp", path: webpPathFor(GIF_PATH) });
    expect(sent).toEqual({ url: "/api/banner/compress", body: JSON.stringify({ path: GIF_PATH }) });
  });

  it("is null for any failure, so the GIF is kept", async () => {
    expect(await compressGifBanner(GIF_PATH, ok({ error: "no_saving" }, 422))).toBeNull();
    expect(await compressGifBanner(GIF_PATH, ok({}, 200))).toBeNull();
    // A failed answer is a failure even if it happens to carry a url.
    expect(await compressGifBanner(GIF_PATH, ok({ url: "https://x/w.webp" }, 502))).toBeNull();
    // And a url that is not a string is not a url.
    expect(await compressGifBanner(GIF_PATH, ok({ url: 42 }, 200))).toBeNull();
    const throws = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await compressGifBanner(GIF_PATH, throws)).toBeNull();
  });
});

describe("the edit form", () => {
  const src = readFileSync("src/components/settings/EditProfileForm.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import .*$/gm, "");

  it("asks for a WebP only for a GIF banner, and uses it only when one came back", () => {
    expect(src).toMatch(
      /if \(stored && ext === "gif"\) \{\s*const smaller = await compressGifBanner\(path\);\s*if \(smaller\) stored = \{ url: smaller\.url, paths: \[path, smaller\.path\] \};/,
    );
  });
});
