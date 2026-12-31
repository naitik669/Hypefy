// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * The post above the comments (his notes 3 and 7, 30 Dec 2026): it stands in
 * the room the sheet leaves, and hands over to a card at the top of the
 * sheet as the sheet is pulled up.
 *
 * 31 Dec, after Naitik saw it on his phone: the handover used to be a
 * thumbnail drawn OVER the sheet, which landed on the sheet's title and on
 * the first comment because nothing reserved room for it. The card is part
 * of the sheet now, so the test's job is to prove the floating layer holds
 * nothing but the standing post.
 *
 * Nothing about that is in React — it is one calc() per property against the
 * two custom properties the sheet writes while it moves — so the test reads
 * those expressions and works them out at both ends of the travel, against
 * the screen the design was drawn on (412 x 892).
 */

const SCREEN = { width: 412, height: 892 };

/**
 * Works out a CSS expression the way a browser would, for the values the
 * sheet reports. Only what these styles use: calc, px, vw, vh, clamp, and
 * the two properties.
 */
function px(expression: string, vars: { top: number; p: number }): number {
  const filled = expression
    .replace(/var\(--comments-top[^)]*\)/g, `${vars.top}px`)
    .replace(/var\(--comments-p[^)]*\)/g, `${vars.p}`)
    .replace(/(\d+(?:\.\d+)?)vw/g, (_m, n) => `${(Number(n) / 100) * SCREEN.width}px`)
    .replace(/(\d+(?:\.\d+)?)vh/g, (_m, n) => `${(Number(n) / 100) * SCREEN.height}px`)
    .replace(/px/g, "")
    .replace(/calc/g, "");
  // CSS's clamp(min, value, max), handed in rather than rewritten: the
  // expressions nest, and a regex cannot find its own closing bracket.
  const clamp = (lo: number, value: number, hi: number) => Math.min(Math.max(value, lo), hi);
  return Number(new Function("clamp", `return (${filled});`)(clamp));
}

let root: Root;
let host: HTMLDivElement;
const POST = {
  thumb: "https://example.test/roof.jpg",
  name: "Maya",
  username: "maya",
  caption: "the roof at golden hour",
  avatarHue: 200,
  avatarSrc: null,
};

async function draw(post: typeof POST | (Omit<typeof POST, "thumb"> & { thumb: null })) {
  const { CommentStage } = await import("@/components/feed/CommentStage");
  await act(async () => root.render(createElement(CommentStage, { post })));
}
const part = (name: string) => document.querySelector(`[data-stage-${name}]`) as HTMLElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

/** Where the sheet's top edge is at each end, for a photo post. */
const REST = { top: 412, p: 1 };
const FULL = { top: 44, p: 0 };

describe("the post above the comments", () => {
  it("stands where the drawing has it while the sheet rests", async () => {
    await draw(POST);
    const photo = part("photo").style;
    // 16 in from both edges rather than a width, so it is the drawing's 380
    // on the screen it was drawn on and the full width less 32 on any other.
    expect(px(photo.left, REST)).toBe(16);
    expect(px(photo.right, REST)).toBe(16);
    expect(px(photo.top, REST)).toBe(66);
    // 330 tall: exactly the room between it and the resting sheet, so it
    // holds on a screen of another height rather than only on this one.
    expect(px(photo.height, REST)).toBe(330);
    expect(px(photo.borderRadius, REST)).toBe(28);
  });

  it("nothing in this layer is ever drawn where the sheet is", async () => {
    // The whole of the fault Naitik found: a part of the post that travelled
    // down into the sheet, over the title and the first comment.
    await draw(POST);
    const photo = part("photo").style;
    for (const end of [REST, FULL]) {
      expect(px(photo.top, end)).toBe(66);
      expect(px(photo.top, end) + px(photo.height, end)).toBe(end.top - 16);
    }
    expect(part("line")).toBeNull();
    expect(part("band")).toBeNull();
  });

  it("the standing post fades out as the sheet rises, and the card takes over", async () => {
    await draw(POST);
    expect(px(part("name").style.getPropertyValue("--fade"), REST)).toBe(1);
    expect(px(part("photo").style.getPropertyValue("--fade"), REST)).toBe(1);
    expect(px(part("name").style.getPropertyValue("--fade"), FULL)).toBe(0);
    expect(px(part("photo").style.getPropertyValue("--fade"), FULL)).toBe(0);
    // Gone before the card arrives, which is his "fade in from 60%".
    const half = { top: 228, p: 0.5 };
    expect(px(part("name").style.getPropertyValue("--fade"), half)).toBeCloseTo(0.25, 2);
  });

  it("the card is laid out by the sheet, so the thread starts under it", async () => {
    const { StageCard } = await import("@/components/feed/CommentStage");
    await act(async () => root.render(createElement(StageCard, { post: POST })));
    const card = document.querySelector("[data-stage-card]") as HTMLElement;
    // Its height is what makes the room, and it is nought while the sheet
    // rests: no part of it is positioned over anything.
    expect(card.className).not.toContain("absolute");
    expect(card.className).not.toContain("fixed");
    expect(px(card.style.height, REST)).toBe(0);
    expect(px(card.style.height, FULL)).toBe(108);
    expect(px(card.style.getPropertyValue("--fade"), REST)).toBe(0);
    expect(px(card.style.getPropertyValue("--fade"), FULL)).toBe(1);
    expect(card.textContent).toContain("Maya");
    expect(card.textContent).toContain("the roof at golden hour");
  });

  it("shows the words themselves when the post has no photo", async () => {
    await draw({ ...POST, thumb: null });
    expect(part("photo")).toBeNull();
    expect(part("words").textContent).toBe("the roof at golden hour");
    expect(px(part("words").style.getPropertyValue("--fade"), REST)).toBe(1);
  });

  it("never takes a touch: the sheet under it is being dragged", async () => {
    await draw(POST);
    expect((document.querySelector("[data-comment-stage]") as HTMLElement).className).toContain("pointer-events-none");
  });
});
