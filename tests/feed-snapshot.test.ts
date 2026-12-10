import { describe, it, expect } from "vitest";
import {
  anchorOf,
  firstVisible,
  keepFeed,
  readAnchor,
  scrollFor,
  takeFeed,
  withOwn,
  type Own,
} from "@/lib/feed-snapshot";

/**
 * Back to Home puts you on the post you left (measured 9 Dec 2026: it put
 * you at the top, with every appended page gone). These drive the pieces
 * FeedList is built from; the wiring was measured in a browser against the
 * production build.
 */

describe("keepFeed / takeFeed", () => {
  it("gives the feed back to the account that left it, and nobody else", () => {
    keepFeed("me", { posts: [1, 2, 3] });
    expect(takeFeed("me")).toEqual({ posts: [1, 2, 3] });
    expect(takeFeed("someone-else")).toBeNull();
    keepFeed("other", { posts: [9] });
    expect(takeFeed("me")).toBeNull();
  });
});

describe("withOwn", () => {
  const posts = [
    { id: "a", initialHyped: false, initialSaved: false },
    { id: "b", initialHyped: true, initialSaved: false },
    { id: "c" },
  ];

  it("draws a post hyped just before leaving as hyped on the way back", () => {
    const seen = new Map<string, Own>([["a", { hyped: true, saved: false }]]);
    const out = withOwn(posts, seen);
    expect(out[0]).toEqual({ id: "a", initialHyped: true, initialSaved: false });
  });

  it("takes back an un-hype and a save the same way", () => {
    const seen = new Map<string, Own>([["b", { hyped: false, saved: true }]]);
    expect(withOwn(posts, seen)[1]).toEqual({ id: "b", initialHyped: false, initialSaved: true });
  });

  it("leaves posts it knows nothing new about as the same objects", () => {
    const seen = new Map<string, Own>([["b", { hyped: true, saved: false }]]);
    const out = withOwn(posts, seen);
    expect(out[0]).toBe(posts[0]);
    expect(out[1]).toBe(posts[1]);
    expect(out[2]).toBe(posts[2]);
  });
});

describe("anchors", () => {
  it("round-trips a card and its offset, ids with dashes and negative tops included", () => {
    const raw = anchorOf("post-3333-4333-0018", -153.4);
    expect(raw).toBe("post-3333-4333-0018@-153");
    expect(readAnchor(raw)).toEqual({ key: "post-3333-4333-0018", top: -153 });
  });

  it("splits on the last @, so a key may hold one", () => {
    expect(readAnchor(anchorOf("tag-a@b", 5))).toEqual({ key: "tag-a@b", top: 5 });
  });

  it("reads nothing from nothing or junk", () => {
    expect(readAnchor(null)).toBeNull();
    expect(readAnchor("no-offset")).toBeNull();
    expect(readAnchor("@12")).toBeNull();
    expect(readAnchor("post-a@x")).toBeNull();
  });
});

describe("firstVisible", () => {
  const cards = [
    { key: "p1", top: -900, bottom: -300 },
    { key: "p2", top: -300, bottom: 40 }, // under the header
    { key: "p3", top: 40, bottom: 700 },
    { key: "p4", top: 700, bottom: 1300 },
  ];
  it("is the first card whose bottom clears the header", () => {
    expect(firstVisible(cards, 64)).toEqual({ key: "p3", top: 40 });
    expect(firstVisible(cards, 30)).toEqual({ key: "p2", top: -300 });
  });
  it("is nothing when every card is above", () => {
    expect(firstVisible(cards, 5000)).toBeNull();
  });
});

describe("scrollFor", () => {
  it("puts the card back at the offset it had", () => {
    // Card now 2400px down the window at scroll 0; it sat 120px down.
    expect(scrollFor(2400, 0, 120)).toBe(2280);
    // Already partly scrolled: same answer in document terms.
    expect(scrollFor(400, 2000, 120)).toBe(2280);
    // A card that was half under the header.
    expect(scrollFor(2400, 0, -153)).toBe(2553);
  });
  it("never asks for a negative scroll", () => {
    expect(scrollFor(10, 0, 300)).toBe(0);
  });
});
