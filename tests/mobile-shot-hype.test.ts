import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * A Shot is hyped as a Shot.
 *
 * Defect, found 14 Dec reading the Shots tab: it hyped through useHype,
 * which always sent p_target_type "post". toggle_hype (read on live) then
 * wrote a `hypes` row typed post for a Shot id, updated `posts` where no
 * row has that id, so the Shot's own hype_count never moved, and sent the
 * author a "hyped your post" notification for a post that does not exist.
 * 0 such rows on live, because no device has run the phone build since.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

describe("hyping a Shot on the phone", () => {
  it("the hook sends the target type it is given, post when none is", () => {
    const hook = code("apps/mobile/src/feed/useHype.ts");
    expect(hook).toMatch(/targetType: "post" \| "shot" = "post"/);
    expect(hook).toMatch(/p_target_type: targetType,/);
    expect(hook).not.toMatch(/p_target_type: "post"/);
  });

  it("the Shots tab says it is a Shot", () => {
    const tab = code("apps/mobile/app/(tabs)/shots.tsx");
    expect(tab).toMatch(/useHype\(\s*shot\.id,\s*shot\.user_id,\s*\{[\s\S]*?\},\s*"shot",?\s*\)/);
  });
});
