// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * Shots on the desktop (his pick 5B, 3 Dec): a squircle clip with nothing on
 * it, the words to its left, the actions to its right, and the comments
 * opening BESIDE the clip so it stays in view. The phone is untouched.
 *
 * The hook and the sheet's marker are run. ReelsFeed is 2,400 lines that need
 * a session, video and Supabase, so its JSX is read — comments stripped first.
 */

vi.mock("@/lib/useFocusTrap", () => ({ useFocusTrap: () => ({ current: null }) }));

const strip = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const reels = strip(readFileSync("src/components/shots/ReelsFeed.tsx", "utf8"));
const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** The className on the element carrying a data marker. */
const classOf = (marker: string) => {
  const at = reels.indexOf(marker);
  expect(at, marker).toBeGreaterThan(-1);
  const tag = reels.slice(reels.lastIndexOf("<", at), reels.indexOf(">", at));
  return (tag.match(/className="([^"]+)"/)?.[1] ?? "").split(/\s+/);
};

let root: Root | undefined;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host.remove();
  document.body.innerHTML = "";
});

describe("useWideShots", () => {
  async function read(matches: boolean) {
    const queries: string[] = [];
    window.matchMedia = ((q: string) => {
      queries.push(q);
      return { matches, addEventListener() {}, removeEventListener() {} };
    }) as never;
    const { useWideShots, WIDE_SHOTS_QUERY } = await import("@/lib/wide-shots");
    let seen: boolean | undefined;
    function Probe() {
      seen = useWideShots();
      return null;
    }
    root = createRoot(host);
    await act(async () => root!.render(createElement(Probe)));
    return { seen, queries, WIDE_SHOTS_QUERY };
  }

  it("is the window's answer to the same test that makes a sheet a panel", async () => {
    const yes = await read(true);
    expect(yes.seen).toBe(true);
    expect(yes.queries).toContain(yes.WIDE_SHOTS_QUERY);
    expect(yes.WIDE_SHOTS_QUERY).toBe("(min-width: 1024px) and (pointer: fine)");
    expect(css).toContain("@media (min-width: 1024px) and (pointer: fine)");
    act(() => root?.unmount());
    expect((await read(false)).seen).toBe(false);
  });
});

describe("the comments open beside the clip on the desktop", () => {
  it("the stage shrinks for the comments only on the phone", () => {
    expect(reels).toMatch(/const stageShrinks = commentsOpen && !wide;/);
    // Every geometry decision goes through it; none reads commentsOpen directly.
    expect(reels).not.toMatch(/shotStage\(commentsOpen/);
    expect(reels.match(/shotStage\(stageShrinks, pinchScale\)/g)?.length).toBe(2);
    expect(reels).not.toMatch(/commentsOpen \? "" : "inset-x-0 h-full w-full"/);
  });

  it("the comment sheet is told to sit beside, and the phone's make-room signal is off there", () => {
    expect(reels).toMatch(/reportTop=\{wide \? undefined : SHEET_TOP\}\s*beside=\{wide\}/);
  });

  it("a sheet marked beside carries the marker the CSS places", async () => {
    const { BottomSheet } = await import("@/components/ui/BottomSheet");
    root = createRoot(host);
    await act(async () =>
      root!.render(createElement(BottomSheet, { open: true, onClose() {}, beside: true } as never, createElement("p", null, "x"))),
    );
    expect(document.querySelector("[data-sheet-veil]")!.hasAttribute("data-sheet-beside")).toBe(true);
    act(() => root?.unmount());
    root = createRoot(host);
    await act(async () => root!.render(createElement(BottomSheet, { open: true, onClose() {} } as never, createElement("p", null, "x"))));
    expect(document.querySelector("[data-sheet-veil]")!.hasAttribute("data-sheet-beside")).toBe(false);
  });

  it("the CSS starts the panel past the clip's right edge, inside the desktop media block", () => {
    const block = css.slice(css.indexOf("@media (min-width: 1024px) and (pointer: fine)"));
    const rule = block.match(/\[data-sheet-veil\]\[data-sheet-beside\]\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/justify-content:\s*flex-start/);
    expect(rule).toContain("padding-left: calc(50vw + var(--col-shift) + min(608px, 100dvh - 48px) * 9 / 32 + 22px)");
  });
});

describe("the clip's desktop shape", () => {
  it("is a centred 9:16 squircle no taller than 608px", () => {
    const c = classOf("data-shot-clip");
    expect(c).toEqual(
      expect.arrayContaining([
        "lg:absolute",
        "lg:left-1/2",
        "lg:top-1/2",
        "lg:h-[min(608px,calc(100dvh-48px))]",
        "lg:w-[calc(min(608px,calc(100dvh-48px))*9/16)]",
        "lg:-translate-x-1/2",
        "lg:-translate-y-1/2",
      ]),
    );
    // The phone keeps the full stage.
    expect(c).toEqual(expect.arrayContaining(["h-full", "w-full"]));
  });

  it("puts the actions outside the clip on the right, and the words outside on the left", () => {
    expect(classOf("data-shot-actions")).toEqual(expect.arrayContaining(["lg:left-[calc(100%+22px)]", "lg:right-auto"]));
    expect(classOf("data-shot-words")).toEqual(expect.arrayContaining(["lg:right-[calc(100%+22px)]", "lg:left-auto", "lg:w-[200px]"]));
  });

  // 8 Dec: "Reposts on shots on desktop should be inside the shot canvas".
  it("keeps the reposts (the rehype faces) on the clip on the desktop, and in the words on the phone", () => {
    expect(classOf("data-shot-reposts")).toEqual(expect.arrayContaining(["absolute", "left-4", "z-20"]));
    // Exactly one deck element, used in two places chosen by width.
    expect(reels.match(/<RehypeDeck\b/g)).toHaveLength(1);
    const at = reels.indexOf("data-shot-reposts");
    expect(reels.slice(reels.lastIndexOf("{", at) - 20, at)).toMatch(/\{wide && \(\s*<div\s*$/);
    // On the clip: inside the clip's section, not inside the words beside it.
    const clip = reels.indexOf("data-shot-clip");
    const words = reels.indexOf("data-shot-words");
    expect(at).toBeGreaterThan(clip);
    expect(at).toBeLessThan(words);
    const wordsBody = reels.slice(words, reels.indexOf("</Link>", words));
    expect(wordsBody).toContain("{!wide && rehypeDeck && <div");
    expect(reels.slice(at, reels.indexOf("</div>", at))).toContain("{rehypeDeck}");
  });

  it("lets the words reach past the column's side without showing the Shots above and below", () => {
    const stage = reels.slice(reels.indexOf('className="fixed inset-x-0 top-0 bottom-[var(--nav-edge)]'));
    const cls = stage.slice(0, stage.indexOf('"', 12)).split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["lg:overflow-x-visible", "lg:overflow-y-clip"]));
  });

  it("gives a mouse visible up and down buttons that page the reel", () => {
    expect(classOf("data-shot-arrows")).toEqual(expect.arrayContaining(["hidden", "lg:flex"]));
    const arrows = reels.slice(reels.indexOf("data-shot-arrows"), reels.indexOf("data-shot-arrows") + 1200);
    expect(arrows).toMatch(/onClick=\{\(\) => step\(-1\)\}[\s\S]*onClick=\{\(\) => step\(1\)\}/);
  });
});
