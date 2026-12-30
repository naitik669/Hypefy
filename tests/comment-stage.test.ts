// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * The post above the comments (his notes 3 and 7, 30 Dec 2026): it stands in
 * the room the sheet leaves and shrinks into the sheet's own header as the
 * sheet is pulled up.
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
    expect(px(photo.left, REST)).toBe(16);
    expect(px(photo.top, REST)).toBe(66);
    expect(px(photo.width, REST)).toBe(380);
    // 330 tall: exactly the room between it and the resting sheet, so it
    // holds on a screen of another height rather than only on this one.
    expect(px(photo.height, REST)).toBe(330);
    expect(px(photo.borderRadius, REST)).toBe(28);
  });

  it("ends as a 92px thumbnail inside the sheet's header", async () => {
    await draw(POST);
    const photo = part("photo").style;
    expect(px(photo.left, FULL)).toBe(16);
    expect(px(photo.top, FULL)).toBe(44 + 68);
    expect(px(photo.width, FULL)).toBe(92);
    expect(px(photo.height, FULL)).toBe(92);
    expect(px(photo.borderRadius, FULL)).toBe(18);
  });

  it("swaps the big name for the name and caption beside the thumbnail", async () => {
    await draw(POST);
    // Resting: the name over the post, nothing in the sheet.
    expect(px(part("name").style.getPropertyValue("--fade"), REST)).toBe(1);
    expect(px(part("line").style.getPropertyValue("--fade"), REST)).toBe(0);
    expect(px(part("band").style.getPropertyValue("--fade"), REST)).toBe(0);
    // All the way up: the other way round.
    expect(px(part("name").style.getPropertyValue("--fade"), FULL)).toBe(0);
    expect(px(part("line").style.getPropertyValue("--fade"), FULL)).toBe(1);
    expect(px(part("band").style.getPropertyValue("--fade"), FULL)).toBe(1);
    // And they do not cross over in the middle: the big one has gone before
    // the small one arrives (his "fade in from 60%").
    const half = { top: 228, p: 0.5 };
    expect(px(part("name").style.getPropertyValue("--fade"), half)).toBeCloseTo(0.25, 2);
    expect(px(part("line").style.getPropertyValue("--fade"), half)).toBe(0);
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
