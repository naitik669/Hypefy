import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  PEOPLE_EXCLUDED_IDS,
  isExcludedPerson,
  suggestedPeople,
  withoutExcludedPeople,
} from "@hypefy/core/people-excluded";
import { pickExplorePeople, pickExplorePosts } from "@/lib/explore-content";
import { isOpenPath } from "@/lib/invite-gate";

const MODI = "d66a4861-0b57-476d-98f0-214fed7d558d";
const TRUMP = "f85e5a50-2a4f-407b-81db-faaa12a80cf3";
const ZUCK = "21804edc-1a0e-4aec-abbe-7216ff67ab6b";
const DEVTEST = "7cb90d02-e11f-45b0-bad7-92a2e00232a1";
const POSTERTEST = "e7f50710-b0a0-4af2-927f-36d3c4aed041";
const REAL = "11111111-1111-4111-8111-111111111111";
const REAL2 = "22222222-2222-4222-8222-222222222222";

/** Comments and string-free JSX comments out, so a mention in prose cannot satisfy or trip a check. */
function code(src: string): string {
  return src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

describe("the hide list", () => {
  it("names the three impersonation accounts and both test accounts", () => {
    for (const id of [MODI, TRUMP, ZUCK, DEVTEST, POSTERTEST]) expect(isExcludedPerson(id)).toBe(true);
    expect(isExcludedPerson(REAL)).toBe(false);
    expect(isExcludedPerson(null)).toBe(false);
  });

  it("drops listed people by whichever field holds them", () => {
    const posts = [{ user_id: MODI }, { user_id: REAL }, { user_id: null }];
    expect(withoutExcludedPeople(posts, (p) => p.user_id)).toEqual([{ user_id: REAL }, { user_id: null }]);
  });
});

describe("suggestedPeople", () => {
  function fakeRpc(rows: unknown, error: unknown = null) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    return {
      calls,
      client: {
        rpc: (fn: string, args: Record<string, unknown>) => {
          calls.push({ fn, args });
          return Promise.resolve({ data: rows, error });
        },
      },
    };
  }

  it("leaves out everyone on the list and keeps the rest in order", async () => {
    const { client } = fakeRpc([{ id: MODI }, { id: REAL }, { id: ZUCK }, { id: REAL2 }, { id: TRUMP }]);
    const { data } = await suggestedPeople(client, 12);
    expect(data).toEqual([{ id: REAL }, { id: REAL2 }]);
  });

  it("asks for spares so the rail stays full, then cuts to the limit", async () => {
    const { client, calls } = fakeRpc([{ id: MODI }, { id: REAL }, { id: REAL2 }]);
    const { data } = await suggestedPeople(client, 1);
    expect(calls).toEqual([{ fn: "get_suggested_people", args: { p_limit: 1 + PEOPLE_EXCLUDED_IDS.size } }]);
    expect(data).toEqual([{ id: REAL }]);
  });

  it("passes a failure through rather than turning it into an empty list", async () => {
    const boom = { message: "permission denied" };
    const { client } = fakeRpc(null, boom);
    await expect(suggestedPeople(client, 12)).resolves.toEqual({ data: null, error: boom });
  });

  /*
   * The defect this exists for: /explore kept its own query and never met
   * the list. Any file that calls the database function directly skips the
   * list, so only the wrapper may name it. Comments are stripped first, and
   * the check is on the function's name as a string anywhere in code, not on
   * one spelling of the call, so `const fn = "get_suggested_people"` is
   * caught too.
   */
  it("is the only code that names get_suggested_people", () => {
    const allowed = new Set([
      join("packages", "core", "src", "people-excluded.ts"),
      join("packages", "core", "src", "supabase", "database.types.ts"),
    ]);
    const offenders = ["src", join("apps", "mobile", "src"), join("packages", "core", "src")]
      .flatMap((d) => walk(d))
      .filter((f) => !allowed.has(f))
      .filter((f) => /get_suggested_people/.test(code(readFileSync(f, "utf8"))));
    expect(offenders).toEqual([]);
  });

  it("the wrapper itself calls the function by that name", () => {
    expect(code(readFileSync("packages/core/src/people-excluded.ts", "utf8"))).toMatch(
      /rpc\("get_suggested_people"/,
    );
  });
});

describe("the public /explore page", () => {
  it("features no post by anyone on the list, and no post without a picture", () => {
    const rows = [
      { id: "a", user_id: MODI, image_urls: ["m.jpg"] },
      { id: "b", user_id: REAL, image_urls: ["r.jpg"] },
      { id: "c", user_id: REAL, image_urls: [], image_url: null },
      { id: "d", user_id: POSTERTEST, image_url: "p.jpg" },
      { id: "e", user_id: REAL2, image_url: "r2.jpg" },
    ];
    expect(pickExplorePosts(rows, 24).map((p) => p.id)).toEqual(["b", "e"]);
    expect(pickExplorePosts(rows, 1).map((p) => p.id)).toEqual(["b"]);
  });

  it("lists nobody on the list", () => {
    const rows = [{ id: TRUMP }, { id: REAL }, { id: DEVTEST }, { id: REAL2 }];
    expect(pickExplorePeople(rows, 12)).toEqual([{ id: REAL }, { id: REAL2 }]);
  });

  it("the page reads people by id and authors by user_id, so the list has something to match", () => {
    const page = code(readFileSync("src/app/(app)/explore/page.tsx", "utf8"));
    expect(page).toMatch(/\.from\("posts"\)\s*\.select\(\s*"id, user_id,/);
    expect(page).toMatch(/\.from\("profiles"\)\s*\.select\("id, username,/);
    expect(page).toMatch(/pickExplorePosts\(/);
    expect(page).toMatch(/pickExplorePeople\(/);
  });

  it("every link in its footer opens for a signed-out stranger", () => {
    const page = code(readFileSync("src/app/(app)/explore/page.tsx", "utf8"));
    const footer = page.slice(page.indexOf("<footer"), page.indexOf("</footer>"));
    const hrefs = [...footer.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThanOrEqual(4);
    expect(hrefs.filter((h) => !isOpenPath(h))).toEqual([]);
  });
});
