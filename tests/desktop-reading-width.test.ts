import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Every signed-in page reads at Home's 520px on a desktop (9 Dec audit: the
 * other pages stretched to the 680px column). The shell does it once, around
 * the page, so no page can miss it; the admin desk opts out. JSX, so read
 * with comments stripped. Measured against the built CSS in a browser.
 */
const strip = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const shell = strip(readFileSync("src/app/(app)/layout.tsx", "utf8"));

describe("the desktop reading width", () => {
  it("wraps every page in a 520px box with a line each side, from lg only", () => {
    const decl = shell.match(/const pageWidth = pathname\.startsWith\("\/admin"\)\s*\? undefined\s*: "([^"]+)";/);
    expect(decl).not.toBeNull();
    const cls = decl![1].split(" ");
    expect(cls.sort()).toEqual(
      ["lg:border-border/60", "lg:border-x", "lg:max-w-[520px]", "lg:min-h-dvh", "lg:mx-auto", "lg:w-full"],
    );
    // Every class waits for lg, so a phone and a tablet are untouched.
    for (const c of cls) expect(c.startsWith("lg:")).toBe(true);
  });

  it("puts the box around the page itself, inside the scrolling area", () => {
    expect(shell).toMatch(/<div data-desktop-page className=\{pageWidth\}>\s*<SwipeNav>\{children\}<\/SwipeNav>\s*<\/div>/);
  });

  it("keeps the People grid at two across in that width", () => {
    const grid = strip(readFileSync("src/components/people/PeopleGrid.tsx", "utf8"));
    expect(grid).toContain('window.matchMedia("(min-width: 768px) and (max-width: 1023.98px)")');
    expect(grid).toContain("md:grid-cols-4 md:gap-4 md:px-6 lg:grid-cols-2");
  });
});
