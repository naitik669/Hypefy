import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  AVATAR_SMALL_EDGE,
  avatarFilesOf,
  avatarFullUrl,
  avatarPaths,
} from "@hypefy/core/avatar-variants";
import { uploadAvatar, type AvatarBucket, type Shrink } from "@/lib/avatar-upload";

/**
 * Avatars are stored twice: a full crop and a small copy, with avatar_url
 * pointing at the small one so every screen downloads ~30 KB, not ~190 KB.
 * Supabase egress on the free tier is 5 GB a month and avatars are on every
 * screen. See packages/core/src/avatar-variants.ts.
 */

const BASE = "https://x.supabase.co/storage/v1/object/public/avatars";
const U = "9b085829-566e-4803-a6c5-601f4f2aac5f";

describe("the two names", () => {
  it("the full crop keeps the name avatars always had; the small one adds the marker", () => {
    expect(avatarPaths(U, 1796000000000)).toEqual({
      full: `${U}/avatar-1796000000000.jpg`,
      small: `${U}/avatar-1796000000000-s384.jpg`,
    });
    expect(AVATAR_SMALL_EDGE).toBe(384);
  });

  it("the full URL of a small copy is its sibling", () => {
    expect(avatarFullUrl(`${BASE}/${U}/avatar-1796000000000-s384.jpg`)).toBe(
      `${BASE}/${U}/avatar-1796000000000.jpg`,
    );
    // A query string survives.
    expect(avatarFullUrl(`${BASE}/${U}/avatar-1-s384.jpg?v=2`)).toBe(`${BASE}/${U}/avatar-1.jpg?v=2`);
  });

  it("an avatar from before the small copy existed is its own full photo, untouched", () => {
    // The real shape of a live avatar on 1 Dec 2026.
    const old = `${BASE}/${U}/avatar-1782682124848.jpg`;
    expect(avatarFullUrl(old)).toBe(old);
    expect(avatarFullUrl(`${BASE}/u/avatar-1780941932871.png`)).toBe(`${BASE}/u/avatar-1780941932871.png`);
    // Somebody else's host, and a group picture.
    expect(avatarFullUrl("https://lh3.googleusercontent.com/a/abc=s96-c")).toBe(
      "https://lh3.googleusercontent.com/a/abc=s96-c",
    );
    expect(avatarFullUrl(`${BASE}/${U}/group-c1-17.jpg`)).toBe(`${BASE}/${U}/group-c1-17.jpg`);
    expect(avatarFullUrl(null)).toBeNull();
    expect(avatarFullUrl(undefined)).toBeNull();
  });

  it("only the marker right before the extension counts", () => {
    // A user folder or a stamp that happens to contain -s384 is not a small copy.
    expect(avatarFullUrl(`${BASE}/a-s384.jpg/avatar-1.jpg`)).toBe(`${BASE}/a-s384.jpg/avatar-1.jpg`);
    expect(avatarFullUrl(`${BASE}/u/avatar-1-s384x.jpg`)).toBe(`${BASE}/u/avatar-1-s384x.jpg`);
  });

  it("replacing an avatar removes both of its files, or the one an old avatar has", () => {
    expect(avatarFilesOf(`${U}/avatar-5-s384.jpg`)).toEqual([`${U}/avatar-5-s384.jpg`, `${U}/avatar-5.jpg`]);
    expect(avatarFilesOf(`${U}/avatar-5.jpg`)).toEqual([`${U}/avatar-5.jpg`]);
  });
});

/** A bucket that records what it was asked and can be told to refuse one path. */
function fakeBucket(refuse?: (path: string) => boolean) {
  const calls: { path: string; size: number; options: unknown }[] = [];
  const bucket: AvatarBucket = {
    upload: async (path, body, options) => {
      calls.push({ path, size: body.size, options });
      return { error: refuse?.(path) ? { message: `refused ${path}` } : null };
    },
    getPublicUrl: (path) => ({ data: { publicUrl: `${BASE}/${path}` } }),
    remove: async () => ({}),
  };
  return { bucket, calls };
}

const crop = new Blob([new Uint8Array(190_000)], { type: "image/jpeg" });
const halve: Shrink = async (b, edge) => {
  expect(edge).toBe(AVATAR_SMALL_EDGE);
  return new Blob([new Uint8Array(Math.floor(b.size / 6))], { type: "image/jpeg" });
};
const now = () => 1796000000000;

describe("uploadAvatar", () => {
  it("stores the full crop, then the small copy, and hands back the small one's URL", async () => {
    const { bucket, calls } = fakeBucket();
    const res = await uploadAvatar({ bucket, userId: U, blob: crop, shrink: halve, now });
    expect(calls.map((c) => c.path)).toEqual([`${U}/avatar-1796000000000.jpg`, `${U}/avatar-1796000000000-s384.jpg`]);
    expect(calls[0].size).toBe(190_000);
    expect(calls[1].size).toBe(31_666);
    expect(res).toEqual({
      ok: true,
      url: `${BASE}/${U}/avatar-1796000000000-s384.jpg`,
      paths: [`${U}/avatar-1796000000000-s384.jpg`, `${U}/avatar-1796000000000.jpg`],
    });
    // And the URL saved leads back to the file the card shows.
    if (res.ok) expect(avatarFullUrl(res.url)).toBe(`${BASE}/${U}/avatar-1796000000000.jpg`);
  });

  it("never upserts: the avatars bucket has no select policy, so an upsert is refused by RLS", async () => {
    const { bucket, calls } = fakeBucket();
    await uploadAvatar({ bucket, userId: U, blob: crop, shrink: halve, now });
    for (const c of calls) {
      expect(c.options).toEqual({ upsert: false, cacheControl: "3600", contentType: "image/jpeg" });
    }
  });

  it("fails only when the full crop fails, and then sends nothing else", async () => {
    const { bucket, calls } = fakeBucket((p) => !p.includes("-s384"));
    const res = await uploadAvatar({ bucket, userId: U, blob: crop, shrink: halve, now });
    expect(res).toEqual({ ok: false, message: `refused ${U}/avatar-1796000000000.jpg` });
    expect(calls).toHaveLength(1);
  });

  it("a small copy that cannot be stored falls back to the full crop, as before this existed", async () => {
    const { bucket } = fakeBucket((p) => p.includes("-s384"));
    const res = await uploadAvatar({ bucket, userId: U, blob: crop, shrink: halve, now });
    expect(res).toEqual({ ok: true, url: `${BASE}/${U}/avatar-1796000000000.jpg`, paths: [`${U}/avatar-1796000000000.jpg`] });
  });

  it("a shrink that throws, or does not shrink, uploads one file and uses it", async () => {
    for (const shrink of [
      (async () => {
        throw new Error("no canvas");
      }) as Shrink,
      (async (b: Blob) => b) as Shrink,
      (async () => new Blob([])) as Shrink,
    ]) {
      const { bucket, calls } = fakeBucket();
      const res = await uploadAvatar({ bucket, userId: U, blob: crop, shrink, now });
      expect(calls).toHaveLength(1);
      expect(res).toEqual({ ok: true, url: `${BASE}/${U}/avatar-1796000000000.jpg`, paths: [`${U}/avatar-1796000000000.jpg`] });
    }
  });
});

/**
 * The wiring, which cannot be run without a browser: which upload each
 * screen calls, and that the large views ask for the full crop. Comments
 * and imports are stripped first, so neither can satisfy an assertion.
 */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import .*$/gm, "");

describe("where avatars are uploaded", () => {
  for (const file of ["src/components/settings/EditProfileForm.tsx", "src/components/onboarding/SetupStepper.tsx"]) {
    it(`${file} uploads avatars through uploadAvatar, not straight into the bucket`, () => {
      const src = code(file);
      expect(src).toMatch(/await uploadAvatar\(\{\s*bucket: supabase\.storage\.from\((bucket|"avatars")\),/);
      expect(src).toContain("shrink: shrinkInCanvas,");
      // No avatar path is built by hand any more.
      expect(src).not.toMatch(/`\$\{userId\}\/avatar-/);
    });
  }

  it("EditProfileForm saves the URL uploadAvatar returned, and removes both old files", () => {
    const src = code("src/components/settings/EditProfileForm.tsx");
    expect(src).toContain("if (res.ok) stored = { url: res.url, paths: res.paths };");
    expect(src).toContain("else setAvatarUrl(stored.url);");
    expect(src).toMatch(/kind === "avatar" \? avatarFilesOf\(previous\) : \[previous\]/);
  });

  it("SetupStepper saves the URL uploadAvatar returned", () => {
    expect(code("src/components/onboarding/SetupStepper.tsx")).toContain('set("avatarUrl", res.url);');
  });
});

describe("the views bigger than an avatar ask for the full crop", () => {
  it("the profile card's photo", () => {
    expect(code("src/components/profile/ProfileCardFaces.tsx")).toContain(
      '<img src={avatarFullUrl(data.avatarUrl)} alt="" className="h-full w-full object-cover" />',
    );
  });

  it("the photo viewer and the saved card", () => {
    const src = code("src/components/profile/ProfileCard.tsx");
    expect(src).toMatch(/<AvatarPreview\s+src=\{avatarFullUrl\(data\.avatarUrl\)\}/);
    expect(src).toContain("avatarUrl: avatarFullUrl(data.avatarUrl),");
  });
});
