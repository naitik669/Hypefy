import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * /api/readiness reports which services and jobs are switched on, and the
 * report queue against the /grievance deadlines. The 8 Dec 2026 audit found
 * it linked from nowhere, like /creator before it: built, and never seen.
 * JSX cannot be run here, so this reads the source with comments stripped.
 */
const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const code = (p: string) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

const settings = code("src/app/(app)/settings/page.tsx");
const row = code("src/components/settings/SettingsCard.tsx");

describe("the readiness check is reachable from Settings", () => {
  // Only the admin block: a link anywhere else on the page would be a
  // different (and wrong) guarantee.
  const start = settings.indexOf("{isAdmin && (");
  const end = settings.indexOf("<SignOutButton", start);
  const adminBlock = settings.slice(start, end);

  it("inside the admin-only Moderation card, once", () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(adminBlock.match(/href="\/api\/readiness"/g)).toHaveLength(1);
    expect(settings.match(/\/api\/readiness/g)).toHaveLength(1);
  });

  it("as a plain document link, not client navigation to an API route", () => {
    const el = adminBlock.slice(adminBlock.lastIndexOf("<SettingsRow", adminBlock.indexOf('href="/api/readiness"')));
    const tag = el.slice(0, el.indexOf("/>"));
    expect(tag).toMatch(/\n\s*document\n/);
    // And the row honours it: an <a>, not next/link, when asked.
    expect(row).toMatch(/const Tag = document \? "a" : Link;/);
    expect(row).toMatch(/<Tag\s+href=\{href\}/);
  });
});
