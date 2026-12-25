import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

/**
 * A route that serves both the website and the phone holds a client that is
 * typed (the cookie one) OR untyped (the bearer one). For a function the
 * generated types lack, whether that compiles depends on which of the two
 * TypeScript visited first, so it passed on main and failed one Vercel build
 * in several (25 Dec 2026, second_factor_ok). Every function such a route
 * calls has to be in the types.
 */
const TYPES = readFileSync("packages/core/src/supabase/database.types.ts", "utf8");
const FUNCTIONS = TYPES.slice(TYPES.indexOf("    Functions: {"));

describe("routes with a cookie or a bearer client", () => {
  const routes = execSync("git ls-files 'src/app/api/**/route.ts'", { encoding: "utf8" })
    .split("\n")
    .filter((f) => f && /bearerToken\(/.test(readFileSync(f, "utf8")));
  it("are found", () => expect(routes).toContain("src/app/api/account/delete/route.ts"));
  it.each(routes)("%s calls only functions the types know", (f) => {
    const called = [...readFileSync(f, "utf8").matchAll(/\bsupabase\.rpc\(\s*"(\w+)"/g)].map((m) => m[1]);
    for (const fn of called) expect(FUNCTIONS, fn).toMatch(new RegExp(`^      ${fn}: `, "m"));
  });
});
