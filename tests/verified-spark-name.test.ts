import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PREMIUM_PERKS } from "../packages/core/src/billing/plans";
import { PREMIUM_ALSO } from "../packages/core/src/billing/wall";

/**
 * The badge is called the "Verified Spark badge" in the app (Naitik,
 * 1 Dec 2026). The plan is still called "Verified" — only the badge got a
 * name — so these check the badge's own wording and leave the plan's alone.
 *
 * Source is read with comments stripped, so a comment that mentions the
 * name cannot stand in for the label that shows it.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"])\/\/.*$/gm, "$1")
    .replace(/\{\s*\}/g, "");
}

const NAME = "Verified Spark badge";

describe("the badge is called the Verified Spark badge", () => {
  it("in the pill a tap on a badge opens", () => {
    const src = code("src/components/ui/VerifiedBadge.tsx");
    expect(src).toContain(`const label = mine ? "Your badge" : "${NAME}";`);
  });

  it("in the profile sheet, both its title and what it says", () => {
    const src = code("src/components/billing/VerifiedBadgeButton.tsx");
    expect(src).toContain(`<p className="mt-3 text-lg font-extrabold">${NAME}</p>`);
    expect(src).toContain(`The ${NAME} comes with Verified and with Premium.`);
  });

  it("on the plans page and in Premium's list of perks", () => {
    // Run rather than read: the wall's words are built from this.
    expect(PREMIUM_ALSO).toContain(NAME);
    expect(code("src/components/billing/PremiumPlans.tsx")).toMatch(/Also yours: \{PREMIUM_ALSO\}/);
    expect(PREMIUM_PERKS[0].title).toBe(NAME);
    expect(PREMIUM_PERKS[0].sub).toBe("The blue spark next to your name, everywhere");
  });

  it("and the badge itself announces it, on the web and on the phone", () => {
    expect(code("src/components/ui/VerifiedStar.tsx")).toContain(`aria-label="${NAME}"`);
    expect(code("apps/mobile/src/glyphs.tsx")).toContain(`accessibilityLabel="${NAME}"`);
  });

  it("nothing on screen still calls it a star", () => {
    for (const f of [
      "src/components/ui/VerifiedBadge.tsx",
      "src/components/billing/VerifiedBadgeButton.tsx",
      "src/components/billing/PremiumPlans.tsx",
      "src/components/billing/BadgeWall.tsx",
      "packages/core/src/billing/wall.ts",
      "packages/core/src/billing/plans.ts",
    ]) {
      expect(code(f), f).not.toMatch(/blue star|"Verified Badge"|"Verified badge"/);
    }
  });
});
