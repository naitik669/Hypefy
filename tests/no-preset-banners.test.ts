import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProfileBanner } from "@/components/profile/ProfileBanner";
import { EMPTY_BANNER } from "@/lib/profile";

/**
 * The preset colour banners are gone (Naitik, 23 Dec 2026): a banner is a
 * photo or plain dark grey, on both clients.
 */

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const draw = (props: Parameters<typeof ProfileBanner>[0]) => renderToStaticMarkup(createElement(ProfileBanner, props));

describe("a banner with no photo is plain grey", () => {
  it("draws the grey, no picture and no gradient", () => {
    expect(EMPTY_BANNER).toBe("#1a1a1a");
    for (const html of [draw({}), draw({ bannerUrl: null, isPremium: true })]) {
      expect(html).toContain("background:#1a1a1a");
      expect(html).not.toMatch(/<img|gradient/);
    }
  });

  it("draws a photo, and nothing behind it", () => {
    const html = draw({ bannerUrl: "https://x/b.jpg" });
    expect(html).toContain('src="https://x/b.jpg"');
    expect(html).not.toContain("background:");
  });

  it("a GIF after Premium lapses is the grey too", () => {
    const html = draw({ bannerUrl: "https://x/b.gif", isPremium: false });
    expect(html).toContain("background:#1a1a1a");
    expect(html).not.toContain("<img");
  });

  it("the phone draws the same grey in both places a banner appears", () => {
    for (const file of ["apps/mobile/src/profile/BannerArt.tsx", "apps/mobile/app/u/[username].tsx"]) {
      expect(strip(readFileSync(file, "utf8")), file).toMatch(/banner(Art)?: \{[^}]*backgroundColor: EMPTY_BANNER/);
    }
  });
});

describe("no client draws, writes or offers a preset", () => {
  // PUBLIC_PROFILE_COLUMNS must equal the database's column grant
  // (launch-hardening.test.ts), so it still names banner_id, once.
  const withoutGrantList = (f: string) => {
    const src = strip(readFileSync(f, "utf8"));
    return f === "packages/core/src/profile.ts" ? src.replace("avatar_hue, banner_id, banner_url", "") : src;
  };
  const files = execSync("git ls-files -co --exclude-standard src apps/mobile/app apps/mobile/src packages/core/src", { encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith("database.types.ts"))
    .filter((f) => {
      try {
        return readFileSync(f, "utf8").length > 0;
      } catch {
        return false; // deleted in the working tree
      }
    });

  it("looked at real files", () => {
    expect(files.length).toBeGreaterThan(300);
    expect(files).toContain("src/components/settings/EditProfileForm.tsx");
    expect(files).toContain("apps/mobile/app/settings/profile.tsx");
  });

  it("none mentions a preset banner in code", () => {
    const left = files.filter((f) => /\bbanner_id\b|\bbannerId\b|lime-pulse|\bBANNERS\b|bannerGradient|BannerPicker/.test(withoutGrantList(f)));
    expect(left).toEqual([]);
  });
});
