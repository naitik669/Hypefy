import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createWheelPager } from "@/lib/wheel-page";

/**
 * What a mouse could not do on the desktop (audit, 24 Dec 2026). The menu and
 * layout cases are CSS stacking, which only a browser can run: they were
 * clicked in Chromium, and what is read here is the line each one hangs on.
 */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const css = strip(readFileSync("src/app/globals.css", "utf8"));
const src = (p: string) => strip(readFileSync(p, "utf8"));

describe("a mouse wheel in Shots", () => {
  const run = (events: [number, number, number?][]) => {
    const pager = createWheelPager();
    return events.map(([deltaY, at, deltaMode]) => pager({ deltaY, deltaMode }, at));
  };

  it("one notch is one Shot, either way", () => {
    expect(run([[100, 0], [100, 1000], [-100, 2000]])).toEqual([1, 1, -1]);
    expect(run([[3, 0, 1]])).toEqual([1]);
  });

  it("a trackpad flick and its long tail is one Shot, not several", () => {
    const flick: [number, number][] = [];
    for (let i = 0; i < 60; i++) flick.push([Math.max(1, 60 - i), i * 16]);
    expect(run(flick).filter(Boolean)).toEqual([1]);
  });

  it("a brush of the pad does nothing, and does not add up over time", () => {
    expect(run([[20, 0], [20, 1000], [20, 2000]])).toEqual([0, 0, 0]);
  });

  it("a wheel kept spinning keeps going, at a pace you can follow", () => {
    const spin: [number, number][] = [];
    for (let t = 0; t <= 1300; t += 100) spin.push([100, t]);
    expect(run(spin).filter(Boolean)).toEqual([1, 1, 1]);
  });

  it("the reel turns with it, unless something is open over it", () => {
    const reel = src("src/components/shots/ReelsFeed.tsx");
    expect(reel).toMatch(/onWheel=\{onStageWheel\}/);
    expect(reel).toMatch(/function onStageWheel\([^)]*\) \{\s*if \(sheetOpen \|\| overlayCount\(\) > 0\) return;[\s\S]*?if \(way\) step\(way\);/);
  });
});

describe("what covered the controls", () => {
  it("the empty right-hand column lets clicks through to Settings", () => {
    const aside = src("src/components/layout/DesktopAside.tsx");
    const empty = aside.slice(aside.indexOf('data-desktop-aside="empty"'));
    expect(empty.slice(0, empty.indexOf("/>"))).toMatch(/className="pointer-events-none /);
  });

  it("a chat's header has no blur, which trapped its menus under the messages", () => {
    const frosted = css.indexOf("backdrop-filter: blur(24px);", css.indexOf(".chrome-bar {"));
    const rule = css.search(/\[data-chat-view\] > \.chrome-bar \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;\s*\}/);
    expect(frosted).toBeGreaterThan(-1);
    expect(rule).toBeGreaterThan(frosted);
  });

  it("the menu on a message is placed in the chat, not the window", () => {
    const chat = src("src/components/messages/RealChatView.tsx");
    const block = chat.slice(chat.indexOf("{menu && (() => {"));
    expect(block).toMatch(/<div className="absolute z-\[206\]" style=\{pos\}>/);
  });

  it("the composer's options keep their height, so the pane scrolls to the last one", () => {
    const composer = src("src/components/post/PostComposer.tsx");
    const at = composer.indexOf("onClick={() => setTrackPickerOpen(true)}");
    const card = composer.slice(composer.lastIndexOf("(step === 1 || wide) && (", at), at);
    expect(card).toMatch(/<div className="shrink-0 overflow-hidden rounded-2xl border border-border bg-surface">/);
  });
});
