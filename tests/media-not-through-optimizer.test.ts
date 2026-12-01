import { describe, it, expect } from "vitest";
import { getImgProps } from "next/dist/shared/lib/get-img-props";
import { imageConfigDefault } from "next/dist/shared/lib/image-config";
import defaultLoader from "next/dist/shared/lib/image-loader";
import nextConfig from "../next.config";

/**
 * User media must never be routed through Vercel's Image Optimization API.
 *
 * On 1 Dec 2026 every avatar, post photo, Show photo and Shot poster on
 * app.hypefy.chat drew blank. The files were all there: each one answered
 * 200 straight from Supabase storage. What failed was /_next/image, which
 * answered 402 OPTIMIZED_IMAGE_REQUEST_PAYMENT_REQUIRED for 62 of 63 images
 * measured, because the Hobby plan's optimisation quota was spent. next/image
 * swallows that: the <img> never fires onLoad, OptimizedImage keeps it at
 * opacity 0 over a grey placeholder, and the page shows a blank tile.
 *
 * So this drives Next's own prop builder with the config the app ships and
 * checks the URL the browser would actually request. It does not read
 * next.config as text.
 */

const shipped = (nextConfig as { images?: Record<string, unknown> }).images ?? {};
const config = { ...imageConfigDefault, ...shipped, allSizes: [...imageConfigDefault.deviceSizes, ...imageConfigDefault.imageSizes].sort((a, b) => a - b) };

function requestedUrls(props: Record<string, unknown>) {
  const { props: img } = getImgProps(props as never, {
    defaultLoader,
    imgConf: config as never,
    showAltText: false,
    blurComplete: false,
  });
  return [img.src, ...(img.srcSet ? String(img.srcSet).split(", ").map((s) => s.split(" ")[0]) : [])];
}

const avatar =
  "https://fyaioseridqabockidyp.supabase.co/storage/v1/object/public/avatars/u/avatar-1.jpg";
const post =
  "https://fyaioseridqabockidyp.supabase.co/storage/v1/object/public/post-images/u/1-0.jpg";

describe("media is fetched from storage, not from the image optimiser", () => {
  it("an avatar as Avatar.tsx draws it", () => {
    const urls = requestedUrls({ src: avatar, alt: "a", width: 40, height: 40, sizes: "40px" });
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u).toBe(avatar);
  });

  it("a post or Shot poster as OptimizedImage draws it", () => {
    const urls = requestedUrls({ src: post, alt: "p", fill: true, sizes: "100vw" });
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u).toBe(post);
  });

  it("and the bundled onboarding art too, which draws from the same quota", () => {
    const urls = requestedUrls({ src: "/onboarding/maya.webp", alt: "m", width: 400, height: 400 });
    for (const u of urls) expect(u).not.toContain("/_next/image");
  });
});
