// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * No pop-up tips, and one plain "Add your page" card (1 Dec 2026).
 *
 * Naitik asked for the "click this, click that" tutorials to go: four
 * pointer notes on Home (Shows, double-tap to hype, hold the bookmark, hold
 * the +), the note pointing at the Spotlight deck in Messages, and an unused
 * one-card tip component. All were removed rather than cut down. Each thing
 * they explained is still reachable by a plain tap (the Create screen, the
 * bookmark's playlists, the hype button) and the words are defined on /help.
 *
 * He also asked for the empty Spotlight card in Messages to be one card, not
 * a fanned stack, with a grey button and the words beneath the +.
 */

const strip = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/^\s*import[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|css)$/.test(name)) out.push(p);
  }
  return out;
}

describe("the tips are gone, from both clients", () => {
  const files = [...walk("src"), ...walk("apps/mobile/src"), ...walk("apps/mobile/app"), ...walk("packages/core/src")];

  it("nothing points at a control any more", () => {
    // A pointer note found its control by data-coach; with nothing left to
    // find it by, nothing can be pointed at.
    const offenders = files.filter((f) => /data-coach\b|\[data-coach/.test(strip(readFileSync(f, "utf8"))));
    expect(offenders).toEqual([]);
  });

  it("nothing renders a tip, a pointer or a coach mark", () => {
    const offenders = files.filter((f) =>
      /<(HintPointer|PointerNote|SpotlightPointer|FeatureHints?)\b/.test(strip(readFileSync(f, "utf8"))),
    );
    expect(offenders).toEqual([]);
  });

  it("the modules that drew and timed them are deleted, not left dormant", () => {
    for (const f of [
      "src/components/ui/CoachMarks.tsx",
      "src/components/ui/FeatureHint.tsx",
      "src/components/diary/SpotlightPointer.tsx",
      "src/lib/hint-schedule.ts",
      "src/lib/spotlight-nudge.ts",
      "packages/core/src/hint-schedule.ts",
      "packages/core/src/spotlight-nudge.ts",
    ]) {
      expect(existsSync(f), f).toBe(false);
    }
  });

  it("their ring and note animations went with them", () => {
    const css = strip(readFileSync("src/app/globals.css", "utf8"));
    expect(css).not.toMatch(/coach-ring|hint-in/);
  });
});

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));

describe("the empty Spotlight card in Messages", () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const { FloatingPages } = await import("@/components/diary/FloatingPages");
    await act(async () => root.render(createElement(FloatingPages, { pages: [], introWaitMs: 5000, introHoldMs: 5000 })));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  const deck = () => host.querySelector("a") as HTMLAnchorElement;

  it("is one card: nothing stacked behind it", () => {
    const card = deck().querySelectorAll("[data-empty-page]");
    expect(card).toHaveLength(1);
    // The card is the link's only child: no blank pages fanned out behind.
    expect(deck().children).toHaveLength(1);
    expect(deck().children[0]).toBe(card[0]);
    expect(deck().querySelector('[class*="page-fan"], [class*="page-lean"]')).toBeNull();
  });

  it("has a grey + and no lime anywhere on it", () => {
    const plus = deck().querySelector("[data-empty-plus]") as HTMLElement;
    expect(plus.className.split(/\s+/)).toContain("bg-white/[0.12]");
    expect(plus.querySelector("svg")).not.toBeNull();
    const lime = [deck(), ...deck().querySelectorAll("*")].filter((el) => /\baccent\b|-accent\b|accent-/.test(el.getAttribute("class") ?? ""));
    // The link's own focus ring is the only accent, and only on keyboard focus.
    expect(lime).toEqual([deck()]);
    expect(deck().getAttribute("class")).toMatch(/focus-visible:outline-accent/);
  });

  it("puts the words beneath the +, in a column", () => {
    const card = deck().querySelector("[data-empty-page]") as HTMLElement;
    expect(card.className.split(/\s+/)).toContain("flex-col");
    const kids = [...card.children];
    expect(kids.map((k) => k.hasAttribute("data-empty-plus") ? "plus" : k.hasAttribute("data-empty-words") ? "words" : "?")).toEqual(["plus", "words"]);
  });

  it("says what tapping does and how long a page lasts, and nothing else", () => {
    const words = deck().querySelector("[data-empty-words]") as HTMLElement;
    expect([...words.children].map((c) => c.textContent)).toEqual(["Add your page", "Up for 24 hours"]);
    expect(deck().textContent).toBe("Add your pageUp for 24 hours");
    expect(deck().getAttribute("aria-label")).toBe("Write your page in Spotlight");
  });
});
