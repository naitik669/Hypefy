import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The Shows row against the web's (14 Dec 2026, Naitik's first device look).
 * Two drifts: faces cornered at 30% where the web says rounded-[18px], and
 * the add/shared badges with their ring drawn INSIDE the box, where the
 * web's ring-4 / ring-2 is a box-shadow outside it, so the lime + was a
 * 16 dot instead of a 24 one.
 */
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const web = strip(readFileSync("src/components/home/ShowsRow.tsx", "utf8"));
const row = strip(readFileSync("apps/mobile/src/shows/ShowsRow.tsx", "utf8"));

describe("the Shows row is the web's", () => {
  it("every face is 56 with an 18 corner", () => {
    expect([...web.matchAll(/size=\{56\}[^>]*className="rounded-\[18px\]"/g)].length).toBe(2);
    expect([...row.matchAll(/size=\{56\} src=\{[^}]+\} radius=\{18\} \/>/g)].length).toBe(2);
  });

  it("the + is 24 at -1 with a 4 ring outside it", () => {
    expect(web).toMatch(/absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-ink ring-4 ring-background/);
    expect(row).toMatch(/right: -4 - 4,\s*bottom: -4 - 4,\s*width: 24 \+ 8,\s*height: 24 \+ 8,/);
  });

  it("the shared mark is 20 at -0.5 with a 2 ring outside it", () => {
    expect(web).toMatch(/absolute -bottom-0\.5 -right-0\.5 flex h-5 w-5 items-center justify-center rounded-full bg-elevated ring-2 ring-background/);
    expect(row).toMatch(/right: -2 - 2,\s*bottom: -2 - 2,\s*width: 20 \+ 4,\s*height: 20 \+ 4,/);
  });
});

describe("the same ring, on the onboarding profile slide", () => {
  it("the 68 photo keeps its size, the ring-4 outside it", () => {
    const webSlide = strip(readFileSync("src/components/onboarding/IntroCarousel.tsx", "utf8"));
    const slide = strip(readFileSync("apps/mobile/src/onboarding/MockProfile.tsx", "utf8"));
    expect(webSlide).toMatch(/-mt-9 h-\[68px\] w-\[68px\] shrink-0 overflow-hidden rounded-\[22px\] ring-4 ring-surface/);
    expect(slide).toMatch(/const AVATAR = 68;/);
    expect(slide).toMatch(/marginTop: -36 - 4,\s*marginLeft: -4,\s*marginBottom: -4,\s*width: AVATAR \+ 8,\s*height: AVATAR \+ 8,\s*borderRadius: 22 \+ 4,/);
  });
});
