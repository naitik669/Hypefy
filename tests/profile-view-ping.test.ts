import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * record_profile_view refuses a signed-out caller with a 401, so a shared
 * profile opened by a stranger logged a failed request in the console on
 * every visit. The ping is JSX on a server page, which a test cannot render
 * here, so this reads the page with comments stripped and checks the ping is
 * mounted only under the signed-in, not-the-owner condition, and only once.
 */
describe("the profile-view ping", () => {
  const page = readFileSync("src/app/(app)/u/[username]/page.tsx", "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("is mounted exactly once", () => {
    expect(page.match(/<ProfileViewPing\b/g)?.length).toBe(1);
  });

  it("only for a signed-in visitor who is not the owner", () => {
    expect(page).toMatch(
      /\{\s*currentUser\s*&&\s*currentUser\.id\s*!==\s*profile\.id\s*&&\s*\(?\s*<ProfileViewPing\b/,
    );
  });
});
