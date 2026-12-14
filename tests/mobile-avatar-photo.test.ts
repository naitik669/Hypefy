import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { photoUri } from "../apps/mobile/src/avatar-photo";
import { bannerPhoto } from "../apps/mobile/src/profile/banner";
import { PROFILE_COLUMNS } from "../apps/mobile/src/profile/load";

/**
 * The phone fetched `avatar_url` on every screen and drew none of it: every
 * face in the app was the gradient-and-initial fallback, including people
 * who had uploaded a photo. Same for banner photos on profiles. These tests
 * were written failing against that state.
 */

const ROOT = join(__dirname, "..", "apps", "mobile");

/** Comments and JSX comments out, so a mention in prose can't satisfy a check. */
function code(src: string): string {
  return src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** Places that draw a made-up person, or a profile with no photo yet. */
const NO_PHOTO = new Set([
  "src/onboarding/MockPostStack.tsx",
  "src/onboarding/ProfilePreviewCard.tsx",
  "app/setup-profile.tsx",
]);

describe("photoUri", () => {
  it("passes an http(s) url through", () => {
    expect(photoUri("https://x.supabase.co/a.jpg")).toBe("https://x.supabase.co/a.jpg");
    expect(photoUri("http://x/a.jpg")).toBe("http://x/a.jpg");
  });

  it("returns null for nothing, blanks and non-web schemes", () => {
    expect(photoUri(null)).toBeNull();
    expect(photoUri(undefined)).toBeNull();
    expect(photoUri("")).toBeNull();
    expect(photoUri("   ")).toBeNull();
    expect(photoUri("javascript:alert(1)")).toBeNull();
    expect(photoUri("file:///etc/passwd")).toBeNull();
  });

  it("trims", () => {
    expect(photoUri("  https://x/a.jpg ")).toBe("https://x/a.jpg");
  });
});

describe("bannerPhoto (the web's ProfileBanner rule)", () => {
  it("shows a still banner photo to everyone", () => {
    expect(bannerPhoto("https://x/b.jpg", false)).toBe("https://x/b.jpg");
  });

  it("shows a GIF banner only while its owner has Premium", () => {
    expect(bannerPhoto("https://x/b.gif", false)).toBeNull();
    expect(bannerPhoto("https://x/b.gif", true)).toBe("https://x/b.gif");
  });

  it("is null with no url", () => {
    expect(bannerPhoto(null, true)).toBeNull();
  });
});

describe("profile screen reads what the banner needs", () => {
  it("asks for banner_url and is_premium", () => {
    const cols = PROFILE_COLUMNS.split(",").map((c) => c.trim());
    expect(cols).toContain("banner_url");
    expect(cols).toContain("is_premium");
  });

  it("draws the banner photo through bannerPhoto", () => {
    const screen = code(readFileSync(join(ROOT, "app/u/[username].tsx"), "utf8"));
    expect(screen).toMatch(/bannerPhoto\(\s*p\.banner_url\s*,\s*p\.is_premium/);
  });
});

describe("Avatar draws the photo", () => {
  const avatar = code(readFileSync(join(ROOT, "src/avatar.tsx"), "utf8"));

  it("takes a src and draws it with expo-image", () => {
    expect(avatar).toMatch(/from "expo-image"/);
    expect(avatar).toMatch(/src\?: string \| null/);
    expect(avatar).toMatch(/source=\{\{ uri \}\}/);
  });

  it("falls back to the initial when the photo fails", () => {
    expect(avatar).toMatch(/onError=\{\(\) => setFailedUri\(uri\)\}/);
    expect(avatar).toMatch(/const failed = failedUri !== null && failedUri === uri;/);
    expect(avatar).toMatch(/if \(uri && !failed\)/);
  });

  it("every Avatar that has a person behind it passes src", () => {
    const missing: string[] = [];
    for (const file of walk(ROOT)) {
      const rel = file.slice(ROOT.length + 1);
      if (rel === "src/avatar.tsx" || NO_PHOTO.has(rel)) continue;
      const src = code(readFileSync(file, "utf8"));
      for (const m of src.matchAll(/<Avatar\b[\s\S]*?\/>/g)) {
        if (!/\bsrc=\{/.test(m[0])) missing.push(`${rel}: ${m[0].replace(/\s+/g, " ").slice(0, 80)}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("the exemptions still exist, so the list can't rot", () => {
    for (const rel of NO_PHOTO) {
      expect(readFileSync(join(ROOT, rel), "utf8")).toMatch(/<Avatar\b/);
    }
  });
});
