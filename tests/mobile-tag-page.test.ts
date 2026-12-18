import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { followNotice, loadTagPage, toggleTagFollow, type TagClient } from "../apps/mobile/src/tags/page";
import type { TagPage } from "../packages/core/src/tag-lookup";

/**
 * A hashtag's page on the phone (18 Dec 2026): the web's /tag/[tag]. What
 * is under the tag is core's findTag (the web's, tested with it); these
 * drive what the phone adds: the follow read and the follow switch.
 */

type Op = [string, ...unknown[]];
function fake(answer: (table: string, ops: Op[]) => { data: unknown; error: unknown }, rpcAnswer = { data: true as unknown, error: null as unknown }) {
  const calls: { table: string; ops: Op[] }[] = [];
  const rpcs: [string, unknown][] = [];
  const client = {
    from(table: string) {
      const ops: Op[] = [];
      calls.push({ table, ops });
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) {
        b[m] = (...args: unknown[]) => {
          ops.push([m, ...args]);
          return b;
        };
      }
      b.maybeSingle = () => Promise.resolve(answer(table, ops));
      return b;
    },
    rpc(fn: string, args: unknown) {
      rpcs.push([fn, args]);
      return Promise.resolve(rpcAnswer);
    },
  } as unknown as TagClient;
  return { client, calls, rpcs };
}

const PAGE: TagPage = { tag: "cats", shots: [], top: [], recent: [], shotCount: 0, postCount: 0 };

describe("loadTagPage", () => {
  it("is null when the link is not a tag (the web's notFound), and asks nothing more", async () => {
    const w = fake(() => ({ data: null, error: null }));
    expect(await loadTagPage(w.client, "me", "not a tag!", async () => null)).toBeNull();
    expect(w.calls).toEqual([]);
  });

  it("reads your follow of the CLEANED tag from hashtag_follows", async () => {
    const w = fake(() => ({ data: { tag: "cats" }, error: null }));
    let asked = "";
    const view = await loadTagPage(w.client, "me", "%23Cats", async (_db, raw) => {
      asked = raw;
      return PAGE;
    });
    expect(asked).toBe("%23Cats");
    expect(view!.following).toBe(true);
    expect(w.calls[0].table).toBe("hashtag_follows");
    expect(w.calls[0].ops).toContainEqual(["eq", "user_id", "me"]);
    expect(w.calls[0].ops).toContainEqual(["eq", "tag", "cats"]);
  });

  it("not following when there is no row; a refused read fails loudly", async () => {
    expect((await loadTagPage(fake(() => ({ data: null, error: null })).client, "me", "cats", async () => PAGE))!.following).toBe(false);
    await expect(loadTagPage(fake(() => ({ data: null, error: { message: "denied" } })).client, "me", "cats", async () => PAGE)).rejects.toThrow(/denied/);
  });

  it("uses core's findTag when none is given (the web's lookup, not a copy)", () => {
    const src = readFileSync(join(__dirname, "../apps/mobile/src/tags/page.ts"), "utf8");
    expect(src).toMatch(/find: \(db: never, raw: string\) => Promise<TagPage \| null> = findTag as never/);
    expect(src).toMatch(/import \{ findTag, type TagPage \} from "@hypefy\/core\/tag-lookup";/);
  });
});

describe("toggleTagFollow", () => {
  it("flips through toggle_hashtag_follow and answers where it ended up", async () => {
    const on = fake(() => ({ data: null, error: null }), { data: true, error: null });
    expect(await toggleTagFollow(on.client, "cats")).toBe(true);
    expect(on.rpcs).toEqual([["toggle_hashtag_follow", { p_tag: "cats" }]]);
    expect(await toggleTagFollow(fake(() => ({ data: null, error: null }), { data: false, error: null }).client, "cats")).toBe(false);
  });

  it("is null when refused, so the button goes back", async () => {
    expect(await toggleTagFollow(fake(() => ({ data: null, error: null }), { data: true, error: { message: "no" } }).client, "cats")).toBeNull();
  });

  it("says the web's words", () => {
    expect(followNotice("cats", true)).toBe("Following #cats. More of it in your feed.");
    expect(followNotice("cats", false)).toBe("Unfollowed #cats");
  });
});

function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
}
const read = (f: string) => code(readFileSync(join(__dirname, "../apps/mobile", f), "utf8"));

describe("the screen (JSX, read as source)", () => {
  it("draws the web's sections and their names", () => {
    const src = read("app/tag/[tag].tsx");
    expect(src).toMatch(/<SettingsHeader title="Tag" \/>/);
    expect(src).toMatch(/\{counts \|\| "Nothing here yet"\}/);
    expect(src).toMatch(/\{following \? "Following" : "Follow tag"\}/);
    expect(src).toMatch(/<Heading>\{top\.length > 0 \? "Recent" : "Posts"\}<\/Heading>/);
    expect(src).toMatch(/\(shotCount > TAG_PAGE_SIZE \|\| postCount > TAG_PAGE_SIZE\) &&/);
    expect(src).toMatch(/title=\{`Nothing under #\$\{tag\} yet`\}/);
  });

  it("a refused follow puts the button back", () => {
    const src = read("app/tag/[tag].tsx");
    expect(src).toMatch(/if \(now === null\) \{\s*setFollowing\(was\);/);
  });

  it("post tiles open the post page, Shot tiles the reel at that Shot", () => {
    const src = read("src/tiles/ResultGrids.tsx");
    expect(src).toMatch(/pathname: "\/post\/\[id\]", params: \{ id: post\.id \}/);
    expect(src).toMatch(/pathname: "\/shots", params: \{ start: shot\.id \}/);
  });

  it("hands out no gated link: there is no share of /tag/ on the phone", () => {
    expect(read("app/tag/[tag].tsx")).not.toMatch(/Share|tagHref|APP_ORIGIN/);
    expect(read("src/tags/page.ts")).not.toMatch(/tagHref|APP_ORIGIN/);
  });
});
