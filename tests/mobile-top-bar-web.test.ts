import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/*
 * The phone's Home top bar against the web's (TopBar.tsx + the wordmark in
 * FeedTabDropdown.tsx). Naitik, 14 Dec 2026, on the installed app: "we need
 * pixel to pixel accuracy". Each assertion reads the web class it copies, so
 * a change on the web side fails here too.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\/.*$/gm, "");
}

function styleBlock(src: string, key: string): string {
  const m = src.match(new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`));
  return m ? m[1] : "";
}

const WEB_BAR = code("src/components/layout/TopBar.tsx");
const WEB_MARK = code("src/components/layout/FeedTabDropdown.tsx");
const CSS = readFileSync("src/app/globals.css", "utf8");
const PHONE = code("apps/mobile/src/TopBar.tsx");

describe("the phone's top bar is the web's", () => {
  it("wordmark is text-xl, extrabold, tracking-tight (20px, -0.5)", () => {
    expect(WEB_MARK).toContain('className="relative text-xl font-extrabold tracking-tight"');
    const mark = styleBlock(PHONE, "mark");
    expect(mark).toMatch(/fontSize: type\.xl\b/);
    expect(mark).toMatch(/fontFamily: family\.extrabold/);
    expect(mark).toMatch(/letterSpacing: -0\.5\b/);
  });

  it("the accent dot hangs past the word, out of the flow, so the WORD is centred", () => {
    expect(WEB_MARK).toContain('className="absolute left-full top-0 text-accent"');
    expect(styleBlock(PHONE, "markDot")).toMatch(/position: "absolute", left: "100%", top: 0/);
    // A sibling of the word inside the centred box, not nested in its Text,
    // where it would sit in the flow and push the word left.
    expect(PHONE).toMatch(
      /<View style=\{styles\.markBox\}[^>]*>\s*<Text style=\{styles\.mark\}>Hypefy<\/Text>\s*<Text style=\{styles\.markDot\}[^>]*>\.<\/Text>\s*<\/View>/,
    );
    expect(styleBlock(PHONE, "markBox")).toMatch(/position: "relative"/);
  });

  it("the bar is chrome-bar on a touch screen, with a 1px border/60 under it", () => {
    expect(WEB_BAR).toContain("border-b border-border/60 chrome-bar");
    expect(CSS).toMatch(/\.chrome-bar \{\s*background-color: rgb\(10 10 10 \/ 0\.96\);/);
    const bar = styleBlock(PHONE, "bar");
    expect(bar).toMatch(/backgroundColor: "rgba\(10,10,10,0\.96\)"/);
    expect(bar).toMatch(/borderBottomWidth: 1\b/);
    expect(bar).toMatch(/borderBottomColor: "rgba\(42,42,42,0\.6\)"/);
  });

  it("flanks are w-20 and the compass is a 40 round button with a 22 icon", () => {
    expect(WEB_BAR).toContain('className="flex w-20 items-center"');
    expect(WEB_BAR).toContain("<Compass size={22} strokeWidth={2.2} />");
    expect(WEB_BAR).toContain("flex h-10 w-10 items-center justify-center rounded-full");
    expect(PHONE).toMatch(/const FLANK = 80;/);
    expect(styleBlock(PHONE, "action")).toMatch(/width: 40,\s*height: 40/);
    expect(PHONE).toMatch(/<DestinationIcon href="\/discover"[^>]*size=\{22\}/);
  });
});
