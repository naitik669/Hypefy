import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { POST_THUMB_SHORT_EDGE, postPhotoPaths, postThumbUrl, thumbSize } from "@hypefy/core/post-thumbs";
import { uploadPostPhoto, type MakeThumb, type PhotoBucket } from "@/lib/post-photo-upload";

/**
 * Post photos get a small tile copy at upload, and grids draw the copy.
 * Supabase egress on the free tier is 5 GB a month and one profile grid
 * measured 1.9 MB of full-size photos on 1 Dec 2026. See
 * packages/core/src/post-thumbs.ts.
 */

const BASE = "https://x.supabase.co/storage/v1/object/public/post-images";
const U = "f7de5612-3fd9-41cb-9e0a-089c0a704576";

describe("names", () => {
  it("a photo with a copy is marked -g; the copy is -g-t.jpg; without one, the old name", () => {
    expect(postPhotoPaths(U, 1796000000000, 2, "webp")).toEqual({
      full: `${U}/1796000000000-2-g.webp`,
      thumb: `${U}/1796000000000-2-g-t.jpg`,
      plain: `${U}/1796000000000-2.webp`,
    });
  });

  it("the tile URL of a marked photo is its copy, whatever the photo's type", () => {
    expect(postThumbUrl(`${BASE}/${U}/1-0-g.jpg`)).toBe(`${BASE}/${U}/1-0-g-t.jpg`);
    expect(postThumbUrl(`${BASE}/${U}/1-0-g.webp`)).toBe(`${BASE}/${U}/1-0-g-t.jpg`);
    expect(postThumbUrl(`${BASE}/${U}/1-0-g.jpeg?x=1`)).toBe(`${BASE}/${U}/1-0-g-t.jpg?x=1`);
  });

  it("every photo from before, from the phone app, or from elsewhere is left alone", () => {
    for (const url of [
      // Real shapes of live photos on 1 Dec 2026.
      `${BASE}/${U}/1790647020177-0.jpg`,
      `${BASE}/8366c3be-7902-4cd1-9da7-3e53688b0637/1780515434322.jpeg`,
      `${BASE}/${U}/1792917675802-1.webp`,
      "https://fyaioseridqabockidyp.supabase.co/storage/v1/object/public/post-videos/u/1-0-poster.jpg",
      "https://images.example.com/a-g.jpg/b.jpg",
      `${BASE}/${U}/1-0-g-t.jpg`,
    ]) {
      expect(postThumbUrl(url)).toBe(url);
    }
    expect(postThumbUrl(null)).toBeNull();
    expect(postThumbUrl(undefined)).toBeNull();
  });

  it("the copy's short edge is 480, and nothing is scaled up", () => {
    expect(POST_THUMB_SHORT_EDGE).toBe(480);
    expect(thumbSize(1080, 1350)).toEqual({ width: 480, height: 600 });
    expect(thumbSize(2048, 1536)).toEqual({ width: 640, height: 480 });
    expect(thumbSize(400, 900)).toEqual({ width: 400, height: 900 });
    expect(thumbSize(10000, 481)).toEqual({ width: 9979, height: 480 });
    expect(thumbSize(0, 10)).toEqual({ width: 0, height: 0 });
  });
});

function fakeBucket(refuse?: (path: string) => boolean) {
  const calls: { path: string; size: number; type: string }[] = [];
  const bucket: PhotoBucket = {
    upload: async (path, body, options) => {
      calls.push({ path, size: body.size, type: options.contentType });
      expect(options.upsert).toBe(false);
      return { error: refuse?.(path) ? { message: `refused ${path}` } : null };
    },
    getPublicUrl: (path) => ({ data: { publicUrl: `${BASE}/${path}` } }),
  };
  return { bucket, calls };
}

const photo = new Blob([new Uint8Array(230_000)], { type: "image/jpeg" });
const smallCopy: MakeThumb = async () => new Blob([new Uint8Array(35_000)], { type: "image/jpeg" });
const args = (bucket: PhotoBucket, makeThumb: MakeThumb) => ({
  bucket,
  userId: U,
  stamp: 1796000000000,
  index: 0,
  body: photo,
  ext: "jpg",
  contentType: "image/jpeg",
  makeThumb,
});

describe("uploadPostPhoto", () => {
  it("stores the copy first, then the photo under the marked name, and returns the photo's URL", async () => {
    const { bucket, calls } = fakeBucket();
    const res = await uploadPostPhoto(args(bucket, smallCopy));
    expect(calls).toEqual([
      { path: `${U}/1796000000000-0-g-t.jpg`, size: 35_000, type: "image/jpeg" },
      { path: `${U}/1796000000000-0-g.jpg`, size: 230_000, type: "image/jpeg" },
    ]);
    expect(res).toEqual({
      ok: true,
      url: `${BASE}/${U}/1796000000000-0-g.jpg`,
      paths: [`${U}/1796000000000-0-g-t.jpg`, `${U}/1796000000000-0-g.jpg`],
    });
    // And a grid reading that URL is sent to the copy that was stored.
    if (res.ok) expect(postThumbUrl(res.url)).toBe(`${BASE}/${calls[0].path}`);
  });

  it("no copy stored means the old name, so no reader is ever sent to a missing file", async () => {
    for (const makeThumb of [
      (async () => null) as MakeThumb,
      (async () => {
        throw new Error("no canvas");
      }) as MakeThumb,
      (async () => new Blob([new Uint8Array(300_000)])) as MakeThumb,
    ]) {
      const { bucket, calls } = fakeBucket();
      const res = await uploadPostPhoto(args(bucket, makeThumb));
      expect(calls.map((c) => c.path)).toEqual([`${U}/1796000000000-0.jpg`]);
      expect(res).toEqual({ ok: true, url: `${BASE}/${U}/1796000000000-0.jpg`, paths: [`${U}/1796000000000-0.jpg`] });
      if (res.ok) expect(postThumbUrl(res.url)).toBe(res.url);
    }
  });

  it("a copy the bucket refuses also means the old name", async () => {
    const { bucket } = fakeBucket((p) => p.endsWith("-g-t.jpg"));
    const res = await uploadPostPhoto(args(bucket, smallCopy));
    expect(res).toEqual({ ok: true, url: `${BASE}/${U}/1796000000000-0.jpg`, paths: [`${U}/1796000000000-0.jpg`] });
  });

  it("a refused photo fails the upload and still reports the copy, so it can be cleaned up", async () => {
    const { bucket } = fakeBucket((p) => p.endsWith("-g.jpg"));
    const res = await uploadPostPhoto(args(bucket, smallCopy));
    expect(res).toEqual({
      ok: false,
      error: { message: `refused ${U}/1796000000000-0-g.jpg` },
      paths: [`${U}/1796000000000-0-g-t.jpg`],
    });
  });
});

/** Wiring, which needs a browser or a phone to run. Comments and imports stripped first. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import .*$/gm, "");

describe("the web uploader", () => {
  const src = code("src/components/upload/UploadProvider.tsx");
  it("uploads post photos through uploadPostPhoto with the canvas copy", () => {
    // The bucket is bucketFor now (putObject: real bytes, stoppable), and the
    // shrink happens one line earlier so the bar measures the shrunk bytes.
    expect(src).toMatch(/await uploadPostPhoto\(\{\s*bucket: bucketFor\("post-images", \{ sizes, index: i, expected: shrunk\.size \}\),/);
    expect(src).toContain("makeThumb: thumbInCanvas,");
    expect(src).toContain("const shrunk = await shrinkForUpload(pick.file);");
    expect(src).toContain("body: shrunk,");
  });
  it("keeps everything it stored, copy included, for clean-up before deciding it failed", () => {
    expect(src).toMatch(
      /for \(const path of photo\.paths\) stored\.push\(\{ bucket: "post-images", path \}\);\s*if \(!photo\.ok\) throw photo\.error;/,
    );
    expect(src).toContain("url: photo.url,");
  });
});

describe("tiles draw the copy; anything bigger keeps the photo", () => {
  it("profile grid: the tile is the copy, the long-press peek is the photo", () => {
    const src = code("src/components/profile/ProfileGrids.tsx");
    expect(src).toContain('<OptimizedImage src={postThumbUrl(cover)} alt={p.caption ?? "Post"}');
    expect(src).toContain("image: cover,");
  });
  it("rehypes grid", () => {
    expect(code("src/components/profile/RehypesGrid.tsx")).toContain("<OptimizedImage src={postThumbUrl(it.cover)} alt=");
  });
  it("search results: the tile is the copy, the peek is the photo", () => {
    const src = code("src/components/search/PostResultsGrid.tsx");
    expect(src).toMatch(/src=\{postThumbUrl\(img\)\}/);
    expect(src).toContain("image: img,");
  });
  it("post tiles", () => {
    expect(code("src/components/feed/PostTileGrid.tsx")).toContain('<img src={postThumbUrl(image)} alt="" loading="lazy"');
  });
  it("notification thumbnails", () => {
    expect(code("src/app/(app)/notifications/page.tsx")).toContain(
      "[p.id, postThumbUrl(p.image_urls?.[0] ?? p.image_url ?? null)]",
    );
  });
  it("the phone app's profile grid, so both clients draw the same file", () => {
    // Since 14 Dec 2026 the tile's picture is drawn by Cover (posts and
    // rehyped posts alike), from the gallery's first photo.
    const src = code("apps/mobile/app/u/[username].tsx");
    expect(src).toContain("source={{ uri: postThumbUrl(uri) }}");
    expect(src).toMatch(/const cover = firstMedia\(tile\.post\);[\s\S]*<Cover uri=\{cover\}/);
  });
});
