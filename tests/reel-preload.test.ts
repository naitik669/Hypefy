import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { reelPreload } from "@/lib/reel-preload";

/**
 * Every Shot byte is Supabase egress (free tier: 5 GB a month), and iPhone
 * Safari re-downloads a clip every time it is mounted. So the reel fetches
 * the Shot on screen in full, the next one's metadata, and nothing else.
 * Why, with the numbers, is in src/lib/reel-preload.ts.
 */
describe("reelPreload", () => {
  it("loads the Shot on screen in full", () => {
    expect(reelPreload(5, 5)).toBe("auto");
    expect(reelPreload(0, 0)).toBe("auto");
  });

  it("gives the Shot a swipe up lands on its metadata, so it opens on a frame", () => {
    expect(reelPreload(6, 5)).toBe("metadata");
  });

  it("fetches nothing for the one behind or anything further out", () => {
    expect(reelPreload(4, 5)).toBe("none");
    expect(reelPreload(3, 5)).toBe("none");
    expect(reelPreload(7, 5)).toBe("none");
  });

  it("so a window of five slides asks for one full clip, not three", () => {
    const window = [3, 4, 5, 6, 7].map((i) => reelPreload(i, 5));
    expect(window.filter((p) => p === "auto")).toHaveLength(1);
    expect(window.filter((p) => p === "metadata")).toHaveLength(1);
    expect(window.filter((p) => p === "none")).toHaveLength(3);
  });
});

describe("the reel uses it", () => {
  const src = readFileSync("src/components/shots/ReelsFeed.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import .*$/gm, "");

  it("for every Shot slide, and nowhere is a neighbour told to load in full", () => {
    expect(src.match(/preload=\{reelPreload\(i, activeIdx\)\}/g)).toHaveLength(1);
    expect(src).not.toMatch(/preload=\{[^}]*"auto"/);
  });

  it("and the rehype faces load for the Shots that get any video at all", () => {
    expect(src).toContain('useRehypeDeck("shot", reel.id, currentUserId, rehyped, preload !== "none")');
  });
});
