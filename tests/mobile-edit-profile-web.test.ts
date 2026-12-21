import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EDIT_HUES,
  saveProfileEdit,
  staleFiles,
  ownedPath,
  replacedFiles,
  swatchStops,
  toggleInterest,
  type EditForm,
} from "../apps/mobile/src/profile/edit";
import type { SetupClient } from "../apps/mobile/src/onboarding/setup";
import { BANNER_SIZE, uploadPhoneBanner, type PhoneBucket } from "../apps/mobile/src/profile/avatar-upload";
import { DEFAULT_ACCENT_ID } from "@hypefy/core/profile-accent";

/**
 * Edit profile on the phone against the web's EditProfileForm (15 Dec
 * parity pass): banner, accent and interests are now edited and saved as
 * the web saves them, replaced files are cleaned up after Save as the web
 * does, and the screen carries the web's words and sizes.
 */

const WEB_FORM = readFileSync("src/components/settings/EditProfileForm.tsx", "utf8");
const WEB_PAGE = readFileSync("src/app/(app)/settings/profile/page.tsx", "utf8");
const WEB_CROPPER = readFileSync("src/components/post/ImageCropper.tsx", "utf8");
const SCREEN = "apps/mobile/app/settings/profile.tsx";

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

function styleBlock(src: string, key: string): string {
  const m = src.match(new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`));
  if (!m) throw new Error(`no style ${key}`);
  return m[1];
}

type Call = { op: string; arg?: unknown };

function fake() {
  const calls: Call[] = [];
  const client = {
    from() {
      const chain = (op: string, arg?: unknown) => {
        calls.push({ op, arg });
        const f = {
          eq: () => f,
          then: (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res),
        };
        return f;
      };
      return { update: (r: Record<string, unknown>) => chain("update", r) };
    },
  };
  return { client: client as unknown as SetupClient, calls };
}

const FORM: EditForm = {
  displayName: "Maya",
  username: "maya",
  bio: "",
  tags: [],
  pronouns: null,
  avatarHue: 150,
  avatarUrl: null,
  bannerId: "lime-pulse",
  bannerUrl: null,
  accentId: "lime",
  interests: [],
};

describe("what is saved, as the web's updateProfile saves it", () => {
  it("drops interests that are not on the list, and repeats", async () => {
    const { client, calls } = fake();
    await saveProfileEdit(client, "u1", { ...FORM, interests: ["Music", "Knitting", "Music"] });
    expect((calls[0].arg as Record<string, unknown>).interests).toEqual(["Music"]);
  });

  it("a retired accent falls back to the default rather than refusing the edit", async () => {
    const { client, calls } = fake();
    await saveProfileEdit(client, "u1", { ...FORM, accentId: "retired" });
    expect((calls[0].arg as Record<string, unknown>).accent_id).toBe(DEFAULT_ACCENT_ID);
    const b = fake();
    await saveProfileEdit(b.client, "u1", { ...FORM, accentId: "pink" });
    expect((b.calls[0].arg as Record<string, unknown>).accent_id).toBe("pink");
  });

  it("the banner photo and preset are both written", async () => {
    const { client, calls } = fake();
    await saveProfileEdit(client, "u1", { ...FORM, bannerId: "violet-haze", bannerUrl: "https://x/b.jpg" });
    expect(calls[0].arg).toMatchObject({ banner_id: "violet-haze", banner_url: "https://x/b.jpg" });
  });

  it("interests toggle with no limit, as the web's InterestPills", () => {
    const many = ["Memes", "Music", "Gaming", "Design", "Startups", "Fashion"];
    expect(toggleInterest(many, "Art")).toEqual([...many, "Art"]);
    expect(toggleInterest(many, "Music")).toEqual(["Memes", "Gaming", "Design", "Startups", "Fashion"]);
  });
});

describe("files replaced during an edit", () => {
  const base = "https://p.supabase.co/storage/v1/object/public";

  it("ownedPath is only ever your own file in that bucket", () => {
    expect(ownedPath(`${base}/avatars/u1/a.jpg?t=1`, "avatars", "u1")).toBe("u1/a.jpg");
    expect(ownedPath(`${base}/avatars/u2/a.jpg`, "avatars", "u1")).toBeNull();
    expect(ownedPath(`${base}/banners/u1/a.jpg`, "avatars", "u1")).toBeNull();
    expect(ownedPath("https://lh3.googleusercontent.com/u1/a.jpg", "avatars", "u1")).toBeNull();
    expect(ownedPath(null, "avatars", "u1")).toBeNull();
  });

  it("an avatar leaves two files behind, a banner one", () => {
    expect(replacedFiles("avatar", `${base}/avatars/u1/avatar-5-s384.jpg`, "u1")).toEqual({
      bucket: "avatars",
      paths: ["u1/avatar-5-s384.jpg", "u1/avatar-5.jpg"],
    });
    expect(replacedFiles("banner", `${base}/banners/u1/banner-5.jpg`, "u1")).toEqual({
      bucket: "banners",
      paths: ["u1/banner-5.jpg"],
    });
    expect(replacedFiles("avatar", "https://elsewhere/x.jpg", "u1")).toBeNull();
  });

  it("after Save: every replaced file goes, once, but never one the profile now points at", () => {
    const replaced = [
      { bucket: "avatars" as const, paths: ["u1/avatar-1-s384.jpg", "u1/avatar-1.jpg"] },
      { bucket: "avatars" as const, paths: ["u1/avatar-2-s384.jpg", "u1/avatar-2.jpg"] },
      { bucket: "banners" as const, paths: ["u1/banner-1.jpg"] },
      { bucket: "banners" as const, paths: ["u1/banner-1.jpg"] },
    ];
    // Back to the first photo: its files are in use again.
    const out = staleFiles(replaced, { avatarUrl: `${base}/avatars/u1/avatar-1-s384.jpg`, bannerUrl: null }, "u1");
    expect(out).toEqual([
      { bucket: "avatars", paths: ["u1/avatar-2-s384.jpg", "u1/avatar-2.jpg"] },
      { bucket: "banners", paths: ["u1/banner-1.jpg"] },
    ]);
    expect(staleFiles([], FORM, "u1")).toEqual([]);
  });

  it("the screen notes the old picture only once the new one is up, and removes only after a save that worked", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/set\("avatarUrl", result\.url\);\s*if \(previous\) replaced\.current\.push\(previous\);/);
    expect(src).toMatch(/set\("bannerUrl", result\.url\);\s*if \(previous\) replaced\.current\.push\(previous\);/);
    expect(src).toMatch(/await supabase\.storage\.from\(stale\.bucket\)\.remove\(stale\.paths\);/);
  });
});

describe("the banner photo", () => {
  function bucket(fail = false) {
    const uploads: { path: string; size: number; options: unknown }[] = [];
    const b: PhoneBucket = {
      upload: (path, body, options) => {
        uploads.push({ path, size: body.byteLength, options });
        return Promise.resolve({ error: fail ? { message: "denied" } : null });
      },
      getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn/${path}` } }),
    };
    return { b, uploads };
  }

  it("one 1080 × 360 JPEG at <uid>/banner-<now>.jpg, never an upsert", async () => {
    const { b, uploads } = bucket();
    const sizes: number[][] = [];
    const res = await uploadPhoneBanner({
      bucket: b,
      userId: "u1",
      uri: "file://x",
      now: () => 7,
      render: async (_u, w, h) => {
        sizes.push([w, h]);
        return new ArrayBuffer(10);
      },
    });
    expect(res).toEqual({ ok: true, url: "https://cdn/u1/banner-7.jpg", paths: ["u1/banner-7.jpg"] });
    expect(sizes).toEqual([[1080, 360]]);
    expect(uploads[0].options).toEqual({ upsert: false, cacheControl: "3600", contentType: "image/jpeg" });
  });

  it("a photo that cannot be read, or a refused upload, is said", async () => {
    const bad = await uploadPhoneBanner({ bucket: bucket().b, userId: "u1", uri: "x", render: () => Promise.reject(new Error("x")) });
    expect(bad).toEqual({ ok: false, message: "Couldn't read that photo. Try another." });
    const refused = await uploadPhoneBanner({ bucket: bucket(true).b, userId: "u1", uri: "x", render: async () => new ArrayBuffer(1) });
    expect(refused).toEqual({ ok: false, message: "denied" });
  });

  it("the size is the web's: its cropper writes 1080 wide, at aspect 3 for a banner", () => {
    expect(WEB_CROPPER).toMatch(/const OUT_DEFAULT = 1080;/);
    expect(WEB_FORM).toMatch(/aspect: kind === "banner" \? 3 : 1/);
    expect(BANNER_SIZE).toEqual({ width: 1080, height: 360 });
    expect(code(SCREEN)).toMatch(/allowsEditing: true,\s*aspect: \[3, 1\]/);
    expect(code(SCREEN)).toMatch(/bucket: supabase\.storage\.from\("banners"\)/);
  });
});

describe("drawn as the web draws it", () => {
  it("the avatar colours are the web form's eight, in its gradient", () => {
    const web = WEB_FORM.match(/const HUES = \[([^\]]*)\]/);
    expect(web).toBeTruthy();
    expect([...EDIT_HUES]).toEqual(web![1].split(",").map((n) => Number(n.trim())));
    expect(WEB_FORM).toMatch(/hsl\(\$\{h\} 75% 52%\), hsl\(\$\{\s*\(h \+ 50\) % 360\s*\} 70% 38%\)/);
    expect(swatchStops(330)).toEqual({ from: { h: 330, s: 75, l: 52 }, to: { h: 20, s: 70, l: 38 } });
  });

  it.each([
    "Update how you appear on Hypefy.",
    "Save changes",
    "Use a preset",
    "Premium: GIF banners play on your profile.",
    "Colours your profile and card for everyone who visits.",
    "Topics you want more of. These shape your feed.",
    "3–20 characters: a–z, 0–9, dot, underscore.",
    "What people call you",
    "Tell people what you&apos;re about.",
  ])("says %s, as the web does", (words) => {
    const web = WEB_FORM + WEB_PAGE;
    const plain = words.replace("&apos;", "'");
    expect(web.includes(words) || web.includes(plain), "the web no longer says it").toBe(true);
    expect(readFileSync(SCREEN, "utf8").includes(plain)).toBe(true);
  });

  // 18 Dec 2026 (Play listing kit): the web's "GIF banners come with
  // Premium." stays off the phone. Premium is sold only on the website, and
  // Play bars in-app messaging that leads to another way to pay.
  it("never tells anyone to get Premium; only an owner hears what it does", () => {
    expect(WEB_FORM).toContain("GIF banners come with Premium.");
    const src = code(SCREEN);
    expect(src).not.toMatch(/come with Premium/);
    expect(src).toMatch(/\{isPremium && <Text style=\{styles\.bannerNote\}>Premium: GIF banners play on your profile\.<\/Text>\}/);
  });

  it("the photo is 80 at rounded 24, lifted 28 into the banner, inside a 4px background ring", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/size=\{80\} src=\{form\.avatarUrl\} radius=\{24\}/);
    const ring = styleBlock(src, "photoRing");
    expect(ring).toMatch(/width: 88,\s*height: 88,\s*marginTop: -32/);
    expect(ring).toMatch(/borderWidth: 4,\s*borderColor: palette\.background/);
  });

  it("the save is the web's 52px pill at the foot, disabled until the form is valid", () => {
    const src = code(SCREEN);
    expect(styleBlock(src, "save")).toMatch(/height: 52/);
    expect(styleBlock(src, "saveBar")).toMatch(/position: "absolute", left: 0, right: 0, bottom: 0/);
    expect(src).toMatch(/disabled=\{pending \|\| uploading \|\| bannerUploading \|\| !formValid\}/);
  });

  it("preset banners are 112 × 64, rounded 12, with a 2px edge", () => {
    expect(styleBlock(code(SCREEN), "presetArt")).toMatch(/width: 112, height: 64, overflow: "hidden", borderRadius: 12, borderWidth: 2/);
  });

  it("differences are written where they are", () => {
    const doc = readFileSync(SCREEN, "utf8");
    expect(doc).toMatch(/No GIF banners/);
    expect(doc).toMatch(/No Profile card row/);
    expect(doc).toMatch(/ImageCropper, which is a browser\s+\*\s+canvas component/);
  });
});
