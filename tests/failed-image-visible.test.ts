import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * A picture that fails to load must look failed, not blank.
 *
 * On 1 Dec 2026 most avatars, post photos and Shot posters drew as empty
 * grey tiles (the image optimiser was answering 402). OptimizedImage only
 * ever learned about success: it held the <img> at opacity 0 until onLoad,
 * and on an error onLoad never comes, so the tile stayed invisible over
 * its placeholder forever and nothing was logged anywhere.
 *
 * This mounts the real component, fires the browser's error event on its
 * <img>, and checks what the person would see.
 */

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

// A host next/image may not touch, so the plain <img> branch renders.
const OTHER = "https://example.com/p.jpg";
// The Supabase host, so the next/image branch renders.
const STORAGE =
  "https://fyaioseridqabockidyp.supabase.co/storage/v1/object/public/post-images/u/1-0.jpg";

async function mountAndFail(src: string) {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { OptimizedImage } = await import("@/components/ui/OptimizedImage");
  await act(async () => root.render(createElement(OptimizedImage, { src, alt: "a photo", sizes: "100vw" })));
  const img = host.querySelector("img");
  expect(img).not.toBeNull();
  await act(async () => void img!.dispatchEvent(new Event("error")));
  return warn;
}

describe("a picture that was here before React", () => {
  for (const [label, src] of [["plain <img> branch", OTHER], ["next/image branch", STORAGE]] as const) {
    it(`${label}: shows, though its load event has been and gone`, async () => {
      vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(600);
      const { OptimizedImage } = await import("@/components/ui/OptimizedImage");
      await act(async () => root.render(createElement(OptimizedImage, { src, alt: "a photo", sizes: "100vw" })));
      expect(host.querySelector("img")!.className).toContain("animate-img-in");
      expect(host.querySelector("img")!.className).not.toContain("opacity-0");
    });
  }
});

describe("a failed image is visible as failed", () => {
  for (const [label, src] of [["plain <img> branch", OTHER], ["next/image branch", STORAGE]] as const) {
    it(`${label}: shows a failed state with words, not an invisible tile`, async () => {
      await mountAndFail(src);
      const failed = host.querySelector('[data-image-state="failed"]');
      expect(failed).not.toBeNull();
      expect(failed!.getAttribute("role")).toBe("img");
      expect(failed!.getAttribute("aria-label")).toContain("a photo");
      expect(failed!.textContent).toContain("Couldn't load");
      // The invisible <img> is gone, not left on top.
      expect(host.querySelector("img")).toBeNull();
    });

    it(`${label}: and says which URL failed in the console`, async () => {
      const warn = await mountAndFail(src);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0].join(" "))).toContain(src);
    });
  }

  it("an image that loads shows no failed state", async () => {
    const { OptimizedImage } = await import("@/components/ui/OptimizedImage");
    await act(async () => root.render(createElement(OptimizedImage, { src: OTHER, alt: "a", sizes: "100vw" })));
    await act(async () => void host.querySelector("img")!.dispatchEvent(new Event("load")));
    expect(host.querySelector('[data-image-state="failed"]')).toBeNull();
    expect(host.querySelector("img")).not.toBeNull();
  });
});
