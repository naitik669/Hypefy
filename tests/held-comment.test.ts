import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { HELD_INSET, heldPlacement } from "@hypefy/core/held-comment";
import { MELT_MS, MELT_TINT } from "@hypefy/core/comment-melt";

/**
 * Holding a comment lifts it where it stands, and the comment you just left
 * melts back into the thread (his notes 8 and 4, 30 Dec 2026).
 */

const screen = { width: 390, height: 844 };
/** A comment half way up the thread. */
const row = { left: 16, top: 300, width: 358, height: 72 };

describe("where a held comment lifts to", () => {
  it("covers the comment itself, 6px proud of it on every side", () => {
    // The numbers, not the constant: a test written in terms of HELD_INSET
    // cannot see HELD_INSET change.
    expect(HELD_INSET).toBe(6);
    expect(heldPlacement(row, 4, screen).card).toEqual({ left: 10, top: 294, width: 370, height: 84 });
  });

  it("opens its options under the comment when there is room", () => {
    const place = heldPlacement(row, 4, screen);
    expect(place.below).toBe(true);
    expect(place.menu.top).toBe(place.card.top + place.card.height + 10);
    expect(place.menu.left).toBe(place.card.left);
  });

  it("opens them above when the comment is near the bottom", () => {
    const low = { ...row, top: 700 };
    const place = heldPlacement(low, 5, screen);
    expect(place.below).toBe(false);
    // Above, and clear of the top of the screen.
    expect(place.menu.top).toBeGreaterThanOrEqual(10);
    expect(place.menu.top + 5 * 46 + 24).toBeLessThanOrEqual(place.card.top);
    // The comment has not been dragged off screen to make room.
    expect(place.card.top).toBeLessThanOrEqual(low.top);
  });

  it("lifts the comment back onto the screen only when the options cannot fit above it", () => {
    // A comment at the very top with a long menu and no room below.
    const place = heldPlacement({ left: 16, top: 8, width: 358, height: 700 }, 6, screen);
    expect(place.below).toBe(false);
    expect(place.menu.top).toBeGreaterThanOrEqual(10);
    expect(place.card.top).toBeGreaterThan(8);
  });

  it("never hangs off the side", () => {
    const place = heldPlacement({ left: 0, top: 300, width: 390, height: 60 }, 3, screen);
    expect(place.card.left).toBeGreaterThanOrEqual(10);
    expect(place.menu.left).toBeGreaterThanOrEqual(10);
  });
});

describe("both clients lift it the same way", () => {
  const web = readFileSync("src/components/feed/HeldCommentMenu.tsx", "utf8");
  const phone = readFileSync("apps/mobile/src/comments/CommentsView.tsx", "utf8");

  it("each places the card and the menu from heldPlacement", () => {
    for (const source of [web, phone]) expect(source).toContain("heldPlacement(");
    // Nothing centres it on the screen any more.
    expect(web).not.toContain("items-center justify-center");
    expect(phone).not.toContain('heldWrap: { flex: 1, alignItems: "center"');
  });

  it("the comment is on #262626 and deleting is in its own red card", () => {
    expect(web).toContain('bg-[#262626]');
    expect(web).toContain('bg-[#3a1d1d]');
    expect(phone).toContain('backgroundColor: "#262626"');
    expect(phone).toContain('heldDanger: { backgroundColor: "#3a1d1d" }');
  });
});

describe("the wash on your new comment", () => {
  it("drains over the same time on both, from the same lime", () => {
    expect(MELT_MS).toBe(3200);
    const css = readFileSync("src/app/globals.css", "utf8");
    const melt = css.slice(css.indexOf("@keyframes comment-melt"));
    expect(melt).toContain(MELT_TINT);
    expect(melt.slice(0, melt.indexOf("}\n}") + 3)).toContain("rgba(163, 230, 53, 0)");
    expect(css).toContain(`animation: comment-melt ${MELT_MS / 1000}s ease-out both;`);
    // The phone drives the same values rather than its own copy.
    expect(readFileSync("apps/mobile/src/motion/Melt.tsx", "utf8")).toContain("duration: MELT_MS");
  });

  it("is only the row's colour: nothing moves or changes size when it ends", () => {
    const sheet = readFileSync("src/components/feed/CommentsSheet.tsx", "utf8");
    const fresh = sheet.slice(sheet.indexOf('? "animate-comment-melt'), sheet.indexOf('? "animate-comment-melt') + 80);
    for (const shifty of ["-mx-", "px-", "py-", "ring"]) expect(fresh).not.toContain(shifty);
  });
});
