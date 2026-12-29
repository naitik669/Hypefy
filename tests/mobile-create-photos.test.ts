import { describe, it, expect } from "vitest";
import { deflateSync } from "node:zlib";
import { decodePng } from "../apps/mobile/src/create/png";
import {
  mergePicks,
  preparePhoto,
  uploadPreparedPhoto,
  THUMB_QUALITY,
  type PhotoBucket,
  type Prepared,
  type Render,
} from "../apps/mobile/src/create/photo-prep";
import {
  BLOCKED_MESSAGE,
  MAX_PHOTOS,
  publishPost,
  type PublishClient,
} from "../apps/mobile/src/create/post";
import { UPLOAD_MAX_EDGE, UPLOAD_QUALITY } from "../packages/core/src/upload-size";
import { thumbSize } from "../packages/core/src/post-thumbs";
import { HASH_H, HASH_W, dhash, toGrayscale } from "../packages/core/src/media-hash";
import { MAX_POST_SLOTS } from "../packages/core/src/post-media";

/**
 * Several photos from the phone's gallery, made ready and posted the way
 * the web's UploadProvider does it. Everything here is driven: the native
 * rendering and the Supabase client are passed in, so these call the code.
 */

/**
 * A PNG written by hand, so each of the five row filters can be chosen and
 * the expected pixels are the ones put in, not another decoder's reading.
 * CRCs are left zero: the decoder does not check them, as the manipulator's
 * output is trusted bytes from the same device.
 */
function encodePng(width: number, height: number, rgba: Uint8Array, opts: { colorType?: 2 | 6; filter?: (y: number) => number } = {}): Uint8Array {
  const colorType = opts.colorType ?? 6;
  const ch = colorType === 6 ? 4 : 3;
  const stride = width * ch;
  const px = new Uint8Array(height * stride);
  for (let i = 0, j = 0; i < width * height; i++) {
    for (let k = 0; k < ch; k++) px[j++] = rgba[i * 4 + k];
  }
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const f = opts.filter ? opts.filter(y) : y % 5;
    raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const v = px[y * stride + x];
      const a = x >= ch ? px[y * stride + x - ch] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= ch && y > 0 ? px[(y - 1) * stride + x - ch] : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      raw[y * (stride + 1) + 1 + x] = (v - pred) & 255;
    }
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const hv = new DataView(ihdr.buffer);
  hv.setUint32(0, width);
  hv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function pixelsOf(width: number, height: number, pixel: (x: number, y: number) => number[]): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = pixel(x, y);
      rgba.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return rgba;
}

function pngOf(width: number, height: number, pixel: (x: number, y: number) => number[], colorType: 2 | 6 = 6): Uint8Array {
  return encodePng(width, height, pixelsOf(width, height, pixel), { colorType });
}

const gradient = (x: number, y: number) => [(x * 29 + y * 7) % 256, (y * 31) % 256, (x * y * 3) % 256];

describe("reading the 9x8 picture the hash is made from", () => {
  it("RGBA, rows under every filter, pixel for pixel", () => {
    const rgba = pixelsOf(HASH_W, HASH_H, (x, y) => [(x * 29 + y * 7) % 256, (y * 31) % 256, (x * y * 3) % 256, 200 + x]);
    const out = decodePng(encodePng(HASH_W, HASH_H, rgba));
    expect(out).not.toBeNull();
    expect(out!.width).toBe(HASH_W);
    expect(out!.height).toBe(HASH_H);
    expect(Array.from(out!.rgba)).toEqual(Array.from(rgba));
  });

  it("each filter type on its own", () => {
    for (const f of [0, 1, 2, 3, 4]) {
      const rgba = new Uint8Array(12 * 6 * 4).map((_, i) => (i * 37 + f * 11) % 256);
      const out = decodePng(encodePng(12, 6, rgba, { filter: () => f }));
      expect(out, `filter ${f} unread`).not.toBeNull();
      expect(Array.from(out!.rgba), `filter ${f} misread`).toEqual(Array.from(rgba));
    }
  });

  it("RGB without alpha comes back opaque", () => {
    const rgba = pixelsOf(5, 4, gradient);
    const out = decodePng(encodePng(5, 4, rgba, { colorType: 2 }))!;
    expect(Array.from(out.rgba)).toEqual(Array.from(rgba));
    for (let i = 3; i < out.rgba.length; i += 4) expect(out.rgba[i]).toBe(255);
  });

  it("an unknown filter is null rather than wrong pixels", () => {
    expect(decodePng(encodePng(3, 3, pixelsOf(3, 3, gradient), { filter: () => 5 }))).toBeNull();
  });

  it("anything else is null, which the caller treats as 'we do not know'", () => {
    expect(decodePng(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(decodePng(new Uint8Array(0))).toBeNull();
    const jpegish = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0]);
    expect(decodePng(jpegish)).toBeNull();
    // An interlaced picture read as if it were not is wrong pixels, and so
    // a wrong hash; refusing it is "we do not know".
    const interlaced = pngOf(9, 8, gradient);
    const ihdr = 8 + 8;
    interlaced[ihdr + 12] = 1;
    expect(decodePng(interlaced)).toBeNull();
    const truncated = pngOf(9, 8, gradient).slice(0, 40);
    expect(decodePng(truncated)).toBeNull();
  });
});

type Call = { uri: string; size: { width: number; height: number }; format: string; quality: number };

function fakeRender(opts: { failThumb?: boolean; failHash?: boolean; hashPng?: Uint8Array } = {}) {
  const calls: Call[] = [];
  const render: Render = async (uri, size, format, quality) => {
    calls.push({ uri, size, format, quality });
    if (format === "png") {
      if (opts.failHash) throw new Error("no png");
      const b = opts.hashPng ?? pngOf(size.width, size.height, gradient);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    }
    const isThumb = calls.filter((c) => c.format === "jpeg").length > 1;
    if (isThumb && opts.failThumb) throw new Error("thumb failed");
    // Bytes whose length is the pixel count, so a thumb is smaller than the photo.
    return new ArrayBuffer(Math.max(1, Math.round((size.width * size.height) / 100)));
  };
  return { render, calls };
}

describe("a picked photo, made ready like the web makes one", () => {
  it("fitted inside the web's 2048 box, at the web's quality, as a JPEG", async () => {
    const { render, calls } = fakeRender();
    await preparePhoto({ uri: "file:///a.heic", width: 4032, height: 3024 }, render);
    const full = calls[0];
    expect(full.format).toBe("jpeg");
    expect(full.quality).toBe(UPLOAD_QUALITY);
    expect(Math.max(full.size.width, full.size.height)).toBe(UPLOAD_MAX_EDGE);
    expect(full.size).toEqual({ width: 2048, height: 1536 });
  });

  it("a small photo is not blown up", async () => {
    const { render, calls } = fakeRender();
    await preparePhoto({ uri: "u", width: 800, height: 600 }, render);
    expect(calls[0].size).toEqual({ width: 800, height: 600 });
  });

  it("a grid thumbnail beside it, at the web's tile size", async () => {
    const { render, calls } = fakeRender();
    const out = await preparePhoto({ uri: "u", width: 4032, height: 3024 }, render);
    const thumb = calls.find((c, i) => i > 0 && c.format === "jpeg")!;
    expect(thumb.size).toEqual(thumbSize(2048, 1536));
    expect(thumb.quality).toBe(THUMB_QUALITY);
    expect(out.thumb).not.toBeNull();
  });

  it("no thumbnail when the photo is already that small", async () => {
    const { render, calls } = fakeRender();
    const small = thumbSize(2048, 1536);
    const out = await preparePhoto({ uri: "u", width: small.width, height: small.height }, render);
    expect(calls.filter((c) => c.format === "jpeg")).toHaveLength(1);
    expect(out.thumb).toBeNull();
  });

  it("a failed thumbnail is not a failed photo", async () => {
    const { render } = fakeRender({ failThumb: true });
    const out = await preparePhoto({ uri: "u", width: 4032, height: 3024 }, render);
    expect(out.thumb).toBeNull();
    expect(out.full.byteLength).toBeGreaterThan(0);
  });

  it("the hash is the web's dhash of the 9x8 picture's pixels", async () => {
    const png = pngOf(HASH_W, HASH_H, gradient);
    const { render, calls } = fakeRender({ hashPng: png });
    const out = await preparePhoto({ uri: "u", width: 4032, height: 3024 }, render);
    const hashCall = calls.find((c) => c.format === "png")!;
    expect(hashCall.size).toEqual({ width: HASH_W, height: HASH_H });
    expect(out.hash).toBe(dhash(toGrayscale(new Uint8ClampedArray(pixelsOf(HASH_W, HASH_H, gradient)))));
    expect(out.hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("a hash that cannot be made is null, never a guess", async () => {
    const failing = fakeRender({ failHash: true });
    expect((await preparePhoto({ uri: "u", width: 100, height: 100 }, failing.render)).hash).toBeNull();
    // A picture of the wrong size is not hashed either: the bits would mean something else.
    // 8x9 has the same 72 pixels as 9x8, so only the shape check stops it.
    const wrong = fakeRender({ hashPng: pngOf(HASH_H, HASH_W, gradient) });
    expect((await preparePhoto({ uri: "u", width: 100, height: 100 }, wrong.render)).hash).toBeNull();
  });

  it("a photo with no size is refused rather than sent as nothing", async () => {
    const { render } = fakeRender();
    await expect(preparePhoto({ uri: "u", width: 0, height: 0 }, render)).rejects.toThrow();
  });
});

function fakeBucket(fail: (path: string) => boolean = () => false) {
  const uploads: { path: string; bytes: number; options: unknown }[] = [];
  const bucket: PhotoBucket = {
    async upload(path, body, options) {
      uploads.push({ path, bytes: body.byteLength, options });
      return { error: fail(path) ? { message: `refused ${path}` } : null };
    },
    getPublicUrl(path) {
      return { data: { publicUrl: `https://cdn/${path}` } };
    },
  };
  return { bucket, uploads };
}

const photo = (hash: string | null = null, thumb = true): Prepared => ({
  full: new ArrayBuffer(1000),
  thumb: thumb ? new ArrayBuffer(100) : null,
  hash,
});

describe("one photo uploaded, as the web's uploadPostPhoto", () => {
  it("thumbnail first, then the photo under the marked name", async () => {
    const { bucket, uploads } = fakeBucket();
    const out = await uploadPreparedPhoto({ bucket, userId: "me", stamp: 7, index: 2, photo: photo() });
    expect(uploads.map((u) => u.path)).toEqual(["me/7-2-g-t.jpg", "me/7-2-g.jpg"]);
    expect(out).toEqual({ ok: true, url: "https://cdn/me/7-2-g.jpg", paths: ["me/7-2-g-t.jpg", "me/7-2-g.jpg"] });
  });

  it("no thumbnail landed means the plain name, so no link points at a missing file", async () => {
    const { bucket, uploads } = fakeBucket((p) => p.endsWith("-t.jpg"));
    const out = await uploadPreparedPhoto({ bucket, userId: "me", stamp: 7, index: 0, photo: photo() });
    expect(uploads.map((u) => u.path)).toEqual(["me/7-0-g-t.jpg", "me/7-0.jpg"]);
    expect(out.ok && out.url).toBe("https://cdn/me/7-0.jpg");
  });

  it("and no thumbnail at all is the plain name too", async () => {
    const { bucket, uploads } = fakeBucket();
    await uploadPreparedPhoto({ bucket, userId: "me", stamp: 7, index: 0, photo: photo(null, false) });
    expect(uploads.map((u) => u.path)).toEqual(["me/7-0.jpg"]);
  });

  it("under the author's own id, never overwriting", async () => {
    const { bucket, uploads } = fakeBucket();
    await uploadPreparedPhoto({ bucket, userId: "user-123", stamp: 1, index: 0, photo: photo() });
    for (const u of uploads) {
      expect(u.path.startsWith("user-123/")).toBe(true);
      expect(u.options).toEqual({ contentType: "image/jpeg", upsert: false });
    }
    expect(uploads.at(-1)!.bytes).toBe(1000);
  });

  it("a failed photo says so", async () => {
    const { bucket } = fakeBucket((p) => !p.endsWith("-t.jpg"));
    const out = await uploadPreparedPhoto({ bucket, userId: "me", stamp: 7, index: 0, photo: photo() });
    expect(out.ok).toBe(false);
    expect(!out.ok && out.error).toBe("refused me/7-0-g.jpg");
  });
});

function fakeClient(opts: {
  blocked?: (hash: string) => boolean;
  failUpload?: (path: string) => boolean;
  insertError?: unknown;
  claimThrows?: boolean;
} = {}) {
  const { bucket, uploads } = fakeBucket(opts.failUpload);
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const inserted: unknown[] = [];
  const order: string[] = [];
  const recordingBucket: PhotoBucket = {
    upload(path, body, options) {
      order.push(`upload ${path}`);
      return bucket.upload(path, body, options);
    },
    getPublicUrl: bucket.getPublicUrl,
  };
  const client: PublishClient = {
    storage: { from: () => recordingBucket },
    async rpc(fn, args) {
      rpcs.push({ fn, args });
      order.push(fn);
      if (fn === "claim_media" && opts.claimThrows) throw new Error("claim down");
      if (fn === "check_media") return { data: opts.blocked?.(String(args.p_hash)) ?? false, error: null };
      return { data: null, error: null };
    },
    from: () => ({
      insert(row) {
        inserted.push(row);
        order.push("insert");
        return {
          select: () => ({
            single: async () =>
              opts.insertError ? { data: null, error: opts.insertError } : { data: { id: "post-1" }, error: null },
          }),
        };
      },
    }),
  };
  return { client, uploads, rpcs, inserted, order };
}

const clock = () => {
  let t = 1000;
  return () => t++;
};

describe("a photo post, start to finish", () => {
  it("every hash is checked before anything uploads", async () => {
    const f = fakeClient();
    await publishPost(f.client, { userId: "me", caption: "hi", photos: [photo("aa"), photo("bb")], now: clock() });
    const firstUpload = f.order.findIndex((s) => s.startsWith("upload"));
    const checks = f.order.map((s, i) => (s === "check_media" ? i : -1)).filter((i) => i >= 0);
    expect(checks).toHaveLength(2);
    expect(Math.max(...checks)).toBeLessThan(firstUpload);
  });

  it("a photo that matches one taken down stops the post before a byte goes up", async () => {
    const f = fakeClient({ blocked: (h) => h === "bb" });
    const out = await publishPost(f.client, { userId: "me", caption: "", photos: [photo("aa"), photo("bb")], now: clock() });
    expect(out).toEqual({ error: BLOCKED_MESSAGE });
    expect(f.uploads).toHaveLength(0);
    expect(f.inserted).toHaveLength(0);
  });

  it("a photo with no hash is let through, as the web does", async () => {
    const f = fakeClient({ blocked: () => true });
    const out = await publishPost(f.client, { userId: "me", caption: "", photos: [photo(null)], now: clock() });
    expect(out).toEqual({ ok: true, id: "post-1" });
    expect(f.rpcs.filter((r) => r.fn === "check_media")).toHaveLength(0);
  });

  it("a photo with no hash does not end the checking of the rest", async () => {
    const f = fakeClient({ blocked: (h) => h === "bb" });
    const out = await publishPost(f.client, { userId: "me", caption: "", photos: [photo(null), photo("bb")], now: clock() });
    expect(out).toEqual({ error: BLOCKED_MESSAGE });
    expect(f.uploads).toHaveLength(0);
  });

  it("a failed upload writes no post", async () => {
    const f = fakeClient({ failUpload: (p) => p.includes("-1") && !p.endsWith("-t.jpg") });
    const out = await publishPost(f.client, { userId: "me", caption: "", photos: [photo(), photo(), photo()], now: clock() });
    expect(out).toEqual({ error: "Couldn't share your post" });
    expect(f.inserted).toHaveLength(0);
  });

  it("the photos are the post's, in the order picked", async () => {
    const f = fakeClient();
    await publishPost(f.client, { userId: "me", caption: "x", photos: [photo(), photo(), photo()], now: clock() });
    const row = f.inserted[0] as { image_urls: string[]; image_url: string; media: { url: string }[] };
    expect(row.image_urls).toEqual([
      "https://cdn/me/1000-0-g.jpg",
      "https://cdn/me/1001-1-g.jpg",
      "https://cdn/me/1002-2-g.jpg",
    ]);
    expect(row.image_url).toBe(row.image_urls[0]);
    expect(row.media.map((m) => m.url)).toEqual(row.image_urls);
  });

  it("each hash is claimed against the new post, with the photo's own url", async () => {
    const f = fakeClient();
    await publishPost(f.client, { userId: "me", caption: "", photos: [photo("aa"), photo(null), photo("cc")], now: clock() });
    const claims = f.rpcs.filter((r) => r.fn === "claim_media").map((r) => r.args);
    expect(claims).toEqual([
      { p_target_type: "post", p_target_id: "post-1", p_url: "https://cdn/me/1000-0-g.jpg", p_hash: "aa" },
      { p_target_type: "post", p_target_id: "post-1", p_url: "https://cdn/me/1002-2-g.jpg", p_hash: "cc" },
    ]);
    expect(f.order.indexOf("claim_media")).toBeGreaterThan(f.order.indexOf("insert"));
  });

  it("a claim that fails does not fail a post that is already live", async () => {
    const f = fakeClient({ claimThrows: true });
    const out = await publishPost(f.client, { userId: "me", caption: "", photos: [photo("aa")], now: clock() });
    expect(out).toEqual({ ok: true, id: "post-1" });
  });

  it("a refused insert is reported, not swallowed", async () => {
    const f = fakeClient({ insertError: { message: "new row violates row-level security policy" } });
    const out = await publishPost(f.client, { userId: "me", caption: "", photos: [photo()], now: clock() });
    // 29 Dec 2026: in the web's words, not the database's.
    expect(out).toEqual({ error: "Couldn't share your post. That wasn't allowed. Try signing out and back in." });
    expect(f.rpcs.filter((r) => r.fn === "claim_media")).toHaveLength(0);
  });

  it("ten at most, as the web's composer, and none is not a post", async () => {
    expect(MAX_PHOTOS).toBe(MAX_POST_SLOTS);
    const f = fakeClient();
    const eleven = Array.from({ length: MAX_PHOTOS + 1 }, () => photo());
    expect("error" in (await publishPost(f.client, { userId: "me", caption: "", photos: eleven, now: clock() }))).toBe(true);
    expect("error" in (await publishPost(f.client, { userId: "me", caption: "", photos: [], now: clock() }))).toBe(true);
    expect(f.uploads).toHaveLength(0);
    const ten = Array.from({ length: MAX_PHOTOS }, () => photo());
    expect(await publishPost(f.client, { userId: "me", caption: "", photos: ten, now: clock() })).toEqual({ ok: true, id: "post-1" });
  });

  it("hashtags are stored as the web stores them: lower-case, distinct, six at most", async () => {
    const f = fakeClient();
    const caption = "#One #two #ONE #three #four #five #six #seven";
    await publishPost(f.client, { userId: "me", caption, photos: [photo()], now: clock() });
    const row = f.inserted[0] as { hashtags: string[] };
    expect(row.hashtags).toEqual(["one", "two", "three", "four", "five", "six"]);
  });
});

describe("adding from the gallery", () => {
  const p = (uri: string) => ({ uri, width: 10, height: 10 });

  it("after the ones already chosen, in the order picked", () => {
    expect(mergePicks([p("a")], [p("c"), p("b")]).map((x) => x.uri)).toEqual(["a", "c", "b"]);
  });

  it("the same photo twice is kept once", () => {
    expect(mergePicks([p("a")], [p("a"), p("b"), p("b")]).map((x) => x.uri)).toEqual(["a", "b"]);
  });

  it("never more than a post holds", () => {
    const many = Array.from({ length: 15 }, (_, i) => p(String(i)));
    expect(mergePicks([p("x")], many)).toHaveLength(MAX_POST_SLOTS);
    expect(mergePicks([p("x")], many)[0].uri).toBe("x");
  });
});

// 24 Dec 2026, defect: see tests/mobile-create-shot — the same stranding on a post.
describe("a post that fails after uploading leaves nothing behind", () => {
  it("a refused row releases every photo and thumbnail that went up", async () => {
    const f = fakeClient({ insertError: { message: "refused" } });
    const released: { bucket: string; path: string }[] = [];
    await publishPost(f.client, {
      userId: "me",
      caption: "",
      photos: [photo("aa"), photo("bb")],
      now: clock(),
      release: (files) => released.push(...files),
    });
    expect(released.length).toBeGreaterThan(0);
    expect(released.map((r) => r.path).sort()).toEqual(f.uploads.map((u) => u.path).sort());
    expect(new Set(released.map((r) => r.bucket))).toEqual(new Set(["post-images"]));
  });

  it("a photo that fails releases the ones before it", async () => {
    let n = 0;
    const f = fakeClient({ failUpload: () => ++n > 2 });
    const released: { path: string }[] = [];
    const out = await publishPost(f.client, {
      userId: "me",
      caption: "",
      photos: [photo("aa"), photo("bb")],
      now: clock(),
      release: (files) => released.push(...files),
    });
    expect("error" in out).toBe(true);
    expect(released.map((r) => r.path).sort()).toEqual(f.uploads.slice(0, 2).map((u) => u.path).sort());
  });

  it("a posted post releases nothing", async () => {
    const f = fakeClient();
    const released: unknown[] = [];
    await publishPost(f.client, { userId: "me", caption: "", photos: [photo("aa")], now: clock(), release: (files) => released.push(...files) });
    expect(released).toHaveLength(0);
  });
});
