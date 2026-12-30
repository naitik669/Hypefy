import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * What the Home audit found wrong with the web card itself (30 Dec 2026).
 *
 * Four of its findings are about where things sit and how many times they
 * are drawn, which no run test can see: a words-only post put its words
 * under the buttons, past the gap where the photo would have been; every
 * post with a poll put the poll under them too; the three hype faces were
 * drawn twice on a post with a photo, once on it and once below; and a feed
 * largely of people you follow carried a "Following" box on nearly every
 * card.
 */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const CARD = code("src/components/feed/FeedCard.tsx");
const LINE = code("src/components/hype/HypeProofLine.tsx");
const at = (needle: string) => {
  const i = CARD.indexOf(needle);
  expect(i, needle).toBeGreaterThan(-1);
  return i;
};

describe("the order down a card", () => {
  it("a post with no photo has its words above the buttons, not below", () => {
    expect(at("{images.length === 0 && words}")).toBeLessThan(at('<div className="flex items-center justify-between px-4 pt-3">'));
    expect(at("{images.length > 0 && words}")).toBeGreaterThan(at('<div className="flex items-center justify-between px-4 pt-3">'));
  });

  it("the poll is above them on every post, because it is part of the post", () => {
    expect(at("{poll}")).toBeLessThan(at('<div className="flex items-center justify-between px-4 pt-3">'));
    // And drawn once.
    expect([...CARD.matchAll(/\{poll\}/g)]).toHaveLength(1);
  });
});

describe("drawn once", () => {
  it("the hypers' faces are on the photo, so the line below it keeps the names only", () => {
    expect(CARD).toContain("faces={images.length === 0}");
    expect(LINE).toContain("const faces = glass || !wantFaces ? [] : previewers.slice(0, 3);");
  });

  it("Follow goes once you follow, and a sent request still shows", () => {
    expect(CARD).toContain("{uid && uid !== post.user_id && (!following || requested) && (");
  });
});
