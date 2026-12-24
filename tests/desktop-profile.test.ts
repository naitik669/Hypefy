// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * A profile on a desktop (his pick "Cover", 24 Dec): a tall banner with the
 * photo, name, numbers and buttons on it, the song, bio and tags beside the
 * Showcase under it, the grids three across. The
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

  it.each(["banner", "body", "top", "avatar", "identity", "intro", "tags", "actions"])(
    "header has data-ph-%s on an element",
    (name) => {
      expect(header).toMatch(new RegExp(`<div [^>]*data-ph-${name}[ >]`));
    },
  );

  it("marks the Rehypes grid and both tab bars", () => {
    expect(code("src/components/profile/RehypesGrid.tsx")).toMatch(/<div [^>]*data-profile-grid="posts"/);
    for (const f of ["ProfileTabs", "PublicProfileTabs"]) {
      expect(code(`src/components/profile/${f}.tsx`), f).toMatch(/<div className="sticky [^>]*data-profile-tabbar>/);
    }
  });

  it("marks both post grids and the Shots grid", () => {
    expect(grids.match(/<div [^>]*data-profile-grid="posts"/g)?.length).toBe(2);
    expect(grids).toMatch(/<div [^>]*data-profile-grid="shots"/);
  });
});

describe("the rows under the header carry the hook too", () => {
  it.each(["src/app/(app)/profile/page.tsx", "src/app/(app)/u/[username]/page.tsx"])("%s: the chips", (path) => {
    expect(code(path)).toMatch(/<div [^>]*data-ph-row="chips"[^>]*>\s*<StreakBadges /);
  });

  it("only Library and Settings are marked as already in the rail", () => {
    const own = code("src/app/(app)/profile/page.tsx");
    const hidden = [...own.matchAll(/<Link\b[^>]*>/g)].filter((m) => m[0].includes("data-ph-in-rail"));
    expect(hidden.map((m) => m[0].match(/href="([^"]+)"/)?.[1])).toEqual(["/library", "/settings"]);
  });

  it("the song and bio wrapper has no box on a phone", () => {
    expect(code("src/components/profile/ProfileHeader.tsx")).toMatch(/<div className="contents" data-ph-intro>/);
  });

  it("the Showcase", () => {
    expect(code("src/components/showcase/ShowcaseRail.tsx")).toMatch(/return \(\s*<div [^>]*data-ph-row="showcase"[ >]/);
  });
});

describe("the cover stylesheet", () => {
  const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const start = css.indexOf(":root:has([data-profile-wide]) [data-ph-banner]");
  const block = css.slice(css.lastIndexOf("@media", start), css.indexOf("\n}\n", start));
  const rule = (sel: string) => {
    // The selector as a whole line, alone or at the end of a list.
    const at = block.indexOf(`:root:has([data-profile-wide]) ${sel} {`);
    expect(at, sel).toBeGreaterThan(-1);
    return block.slice(at, block.indexOf("}", at));
  };

  it("applies only with a mouse and room", () => {
    expect(block.startsWith("@media (min-width: 1024px) and (pointer: fine)")).toBe(true);
    // Every profile rule is in that block, so none can reach a phone.
    expect(css.split("[data-profile-wide]").length).toBe(block.split("[data-profile-wide]").length);
  });

  it("lays the page itself out as the grid, with the header's boxes gone", () => {
    expect(rule(":has(> [data-profile-header])")).toMatch(/display:\s*grid/);
    const gone = block.match(/([^{}]*)\{\s*display:\s*contents;\s*\}/)?.[1] ?? "";
    for (const box of ["[data-profile-header]", "[data-ph-body]", "[data-ph-top]", "[data-ph-identity]"]) {
      expect(gone, box).toContain(`:root:has([data-profile-wide]) ${box}`);
    }
  });

  it("puts photo, name, handle, numbers and buttons on the banner's rows", () => {
    expect(rule("[data-ph-banner]")).toMatch(/grid-area:\s*1 \/ 1 \/ 5 \/ -1;/);
    expect(rule("[data-ph-avatar]")).toMatch(/grid-area:\s*1 \/ 2 \/ 5 \/ 4;/);
    expect(rule("[data-ph-identity] > span")).toMatch(/grid-row:\s*2;/);
    expect(rule("[data-ph-identity] > p")).toMatch(/grid-row:\s*3;/);
    expect(block).toMatch(/\[data-ph-top\] > :last-child \{\s*grid-row:\s*4;/);
    expect(rule("[data-ph-actions]")).toMatch(/grid-area:\s*2 \/ 4 \/ 5 \/ 5;/);
  });

  it("keeps the banner picture from stretching those rows", () => {
    expect(rule("[data-ph-banner] > *")).toMatch(/position:\s*absolute;/);
  });

  it("fades the banner so the words on it can be read", () => {
    expect(rule("[data-ph-banner]::after")).toMatch(/linear-gradient\(to top, rgb\(10 10 10 \/ 0\.92\)/);
  });

  it("puts the bio, tags and chips on the left and the Showcase on the right, under it", () => {
    expect(rule("[data-ph-identity] > [data-ph-intro]")).toMatch(/grid-row:\s*5;/);
    expect(rule("[data-ph-tags]")).toMatch(/grid-area:\s*6 \/ 2 \/ 7 \/ 3;/);
    expect(rule('[data-ph-row="chips"]')).toMatch(/grid-area:\s*6 \/ 3 \/ 7 \/ 4;/);
    expect(rule('[data-ph-row="showcase"]')).toMatch(/grid-area:\s*5 \/ 4 \/ 8 \/ 5;/);
  });

  it("holds those rows so the tabs always start below them", () => {
    expect(rule(":has(> [data-profile-header])::before")).toMatch(/grid-area:\s*5 \/ 1 \/ 8 \/ -1;/);
  });

  // 24 Dec, from his screenshot: the labels ran together as
  // "PostsFollowersFollowing", because the counts share a phone's full row
  // equally and here their column is only as wide as the words.
  it("keeps the counts apart, each as wide as its own label", () => {
    expect(block).toMatch(/\[data-ph-top\] > :last-child \{[^}]*column-gap:\s*20px/);
    expect(rule("[data-ph-top] > :last-child > *")).toMatch(/flex:\s*none/);
  });

  it("gives the worded buttons room either side of the words", () => {
    expect(rule("[data-ph-actions] > .flex-1")).toMatch(/flex:\s*1 0 auto/);
    expect(rule("[data-ph-actions] > .flex-1")).toMatch(/padding-inline:\s*20px/);
  });

  it("drops the buttons the rail already has", () => {
    expect(rule("[data-ph-in-rail]")).toMatch(/display:\s*none/);
  });

  it("lays the grids three across, a hairline apart, in tall square-cornered tiles", () => {
    expect(rule("[data-profile-grid]")).toMatch(/grid-template-columns:\s*repeat\(3,/);
    expect(rule("[data-profile-grid]")).toMatch(/gap:\s*1px;/);
    expect(rule("[data-profile-grid] > *")).toMatch(/border-radius:\s*0;/);
    expect(rule('[data-profile-grid="posts"]')).toMatch(/grid-auto-rows:[^;]*\/ 3 \* 4 \/ 3\);/);
  });

  it("keeps the tabs and the tiles the same width, no wider than a tile copy can fill", () => {
    expect(rule("[data-profile-tabbar]")).toMatch(/width:\s*min\(1000px, 100% - 48px\);/);
    expect(rule("[data-profile-grid]")).toMatch(/width:\s*min\(1000px, 100% - 48px\);/);
    expect(rule('[data-profile-grid="posts"]')).toMatch(/width:\s*min\(1000px, 100cqw - 36px\);/);
  });
});
