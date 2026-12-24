// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * A profile on a desktop (his pick PF1, 16 Dec): the banner across the page,
 * photo, name, numbers and buttons in one band, the grids five across. The
 * layout is CSS keyed on DesktopWideMark; phones never get the mark.
 */

const wide = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/wide-shots", () => ({ useWideShots: () => wide.value }));

// Comments and imports stripped, so neither can satisfy an assertion.
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import .*$/gm, "");

let root: Root | undefined;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
});

async function renderMark(isWide: boolean) {
  wide.value = isWide;
  const { DesktopWideMark } = await import("@/components/profile/DesktopWideMark");
  root = createRoot(host);
  await act(async () => root!.render(createElement(DesktopWideMark)));
}

describe("DesktopWideMark", () => {
  it("marks the page wide and as a profile on a desktop", async () => {
    await renderMark(true);
    const mark = host.querySelector("span[hidden]");
    expect(mark?.hasAttribute("data-desktop-wide")).toBe(true);
    expect(mark?.hasAttribute("data-profile-wide")).toBe(true);
  });

  it("renders nothing on a phone", async () => {
    await renderMark(false);
    expect(host.innerHTML).toBe("");
  });
});

describe("profile header and grids carry the hooks the CSS keys on", () => {
  const header = code("src/components/profile/ProfileHeader.tsx");
  const grids = code("src/components/profile/ProfileGrids.tsx");

  it("renders the mark inside the header", () => {
    expect(header).toMatch(/data-profile-header>\s*<DesktopWideMark \/>/);
  });

  it.each(["banner", "body", "top", "avatar", "identity", "tags", "actions"])(
    "header has data-ph-%s on an element",
    (name) => {
      expect(header).toMatch(new RegExp(`<div [^>]*data-ph-${name}[ >]`));
    },
  );

  it("marks both post grids and the Shots grid", () => {
    expect(grids.match(/<div [^>]*data-profile-grid="posts"/g)?.length).toBe(2);
    expect(grids).toMatch(/<div [^>]*data-profile-grid="shots"/);
  });
});

describe("the rows under the header carry the hook too", () => {
  it.each(["src/app/(app)/profile/page.tsx", "src/app/(app)/u/[username]/page.tsx"])("%s: the chips", (path) => {
    expect(code(path)).toMatch(/<div [^>]*data-ph-row[^>]*>\s*<StreakBadges /);
  });

  it("the Showcase", () => {
    expect(code("src/components/showcase/ShowcaseRail.tsx")).toMatch(/return \(\s*<div [^>]*data-ph-row[ >]/);
  });
});

describe("the PF1 stylesheet", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const start = css.indexOf(":root:has([data-profile-wide]) [data-ph-banner]");
  const block = css.slice(css.lastIndexOf("@media", start), css.indexOf("\n}\n", start));
  const rule = (sel: string) => {
    const at = block.indexOf(`:root:has([data-profile-wide]) ${sel} {`);
    expect(at, sel).toBeGreaterThan(-1);
    return block.slice(at, block.indexOf("}", at));
  };

  it("applies only with a mouse and room", () => {
    expect(block.startsWith("@media (min-width: 1024px) and (pointer: fine)")).toBe(true);
  });

  it("makes the banner a 240px band", () => {
    expect(rule("[data-ph-banner] > *")).toMatch(/height:\s*240px/);
    expect(rule("[data-ph-banner] > *")).toMatch(/aspect-ratio:\s*auto/);
  });

  it("puts photo, name, numbers and buttons in one row", () => {
    expect(rule("[data-ph-body]")).toMatch(/display:\s*grid/);
    expect(rule("[data-ph-top]")).toMatch(/display:\s*contents/);
    expect(rule("[data-ph-avatar]")).toMatch(/grid-column:\s*1;/);
    expect(rule("[data-ph-identity]")).toMatch(/grid-column:\s*2;/);
    expect(rule("[data-ph-top] > :last-child")).toMatch(/grid-column:\s*3;/);
    expect(rule("[data-ph-actions]")).toMatch(/grid-column:\s*4;/);
  });

  // 24 Dec, from his screenshot: the labels ran together as
  // "PostsFollowersFollowing", because the counts share a phone's full row
  // equally and here their column is only as wide as the words.
  it("keeps the counts apart, each as wide as its own label", () => {
    expect(rule("[data-ph-top] > :last-child")).toMatch(/column-gap:\s*28px/);
    expect(rule("[data-ph-top] > :last-child > *")).toMatch(/flex:\s*none/);
  });

  it("gives the worded buttons room either side of the words", () => {
    expect(rule("[data-ph-actions] > .flex-1")).toMatch(/flex:\s*1 0 auto/);
    expect(rule("[data-ph-actions] > .flex-1")).toMatch(/padding-inline:\s*20px/);
  });

  it("starts the chips and the Showcase where the photo starts", () => {
    const inset = rule("[data-ph-body]").match(/padding:\s*0 (\d+px)/)?.[1];
    expect(inset).toBe("48px");
    expect(rule("[data-ph-row]")).toMatch(/padding-inline:\s*48px/);
  });

  it("under 1200px moves the numbers and the buttons to their own row", () => {
    const at = css.indexOf("@media (min-width: 1024px) and (max-width: 1199.98px) and (pointer: fine)");
    expect(at).toBeGreaterThan(-1);
    const narrow = css.slice(at, css.indexOf("\n}\n", at));
    const placed = (sel: string) => {
      const i = narrow.indexOf(`:root:has([data-profile-wide]) ${sel} {`);
      expect(i, sel).toBeGreaterThan(-1);
      return narrow.slice(i, narrow.indexOf("}", i));
    };
    expect(placed("[data-ph-identity]")).toMatch(/grid-column:\s*2 \/ span 3;/);
    expect(placed("[data-ph-top] > :last-child")).toMatch(/grid-row:\s*3;/);
    expect(placed("[data-ph-actions]")).toMatch(/grid-row:\s*3;/);
  });

  it("lays the grids five across", () => {
    expect(rule("[data-profile-grid]")).toMatch(/repeat\(5,/);
  });
});
