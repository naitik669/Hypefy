import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadChatCandidates, matchPeople, startChat, PEOPLE_COLUMNS } from "../apps/mobile/src/messages/new-chat";

/*
 * The phone could not start a chat at all (no get_or_create_dm anywhere in
 * apps/mobile, 14 Dec 2026); the web's /messages/new is ported here. The
 * module takes its client, so it is driven.
 */

const WEB = readFileSync("src/app/(app)/messages/new/page.tsx", "utf8");

type Answer = { data: unknown; error: { message: string } | null };

function fake(answers: Record<string, Answer>, rpc: Answer = { data: "conv-1", error: null }) {
  const asked: string[] = [];
  const rpcs: [string, unknown][] = [];
  function builder(table: string) {
    const parts: string[] = [table];
    const b: Record<string, unknown> = {};
    for (const op of ["select", "eq", "in", "not", "limit"]) {
      b[op] = (...args: unknown[]) => {
        parts.push(`${op}(${JSON.stringify(args)})`);
        return b;
      };
    }
    b.then = (res: (a: Answer) => unknown) => {
      const key = parts.join(".");
      asked.push(key);
      const hit = Object.entries(answers).find(([k]) => key.startsWith(k));
      return Promise.resolve(res(hit ? hit[1] : { data: [], error: null }));
    };
    return b;
  }
  return {
    asked,
    rpcs,
    client: {
      from: (t: string) => builder(t),
      rpc: async (fn: string, args: unknown) => {
        rpcs.push([fn, args]);
        return rpc;
      },
    },
  };
}

describe("who you can start a chat with", () => {
  it("the web's three reads, merged, without you, finished profiles only", async () => {
    const f = fake({
      'follows.select(["following_id"])': { data: [{ following_id: "a" }, { following_id: "me" }], error: null },
      'follows.select(["follower_id"])': { data: [{ follower_id: "b" }, { follower_id: "a" }], error: null },
      'notifications.select(["actor_id"])': { data: [{ actor_id: "c" }, { actor_id: null }], error: null },
      profiles: { data: [{ id: "a" }], error: null },
    });
    expect(await loadChatCandidates(f.client as never, "me")).toEqual([{ id: "a" }]);
    expect(f.asked).toContain(
      `profiles.select(["${PEOPLE_COLUMNS}"]).in(["id",["a","b","c"]]).eq(["profile_completed",true]).limit([120])`,
    );
    expect(f.asked).toContain('follows.select(["following_id"]).eq(["follower_id","me"]).limit([200])');
    expect(f.asked).toContain('follows.select(["follower_id"]).eq(["following_id","me"]).limit([200])');
    expect(f.asked).toContain(
      'notifications.select(["actor_id"]).eq(["user_id","me"]).not(["actor_id","is",null]).limit([50])',
    );
    // The same reads as the web's page.
    expect(WEB).toContain('.select("id, display_name, username, avatar_hue, avatar_url")');
    expect(WEB).toContain('.eq("profile_completed", true)');
  });

  it("nobody followed asks for no profiles", async () => {
    const f = fake({});
    expect(await loadChatCandidates(f.client as never, "me")).toEqual([]);
    expect(f.asked.some((k) => k.startsWith("profiles"))).toBe(false);
  });

  it("a refused read is said, not shown as nobody", async () => {
    const f = fake({ 'follows.select(["following_id"])': { data: null, error: { message: "denied" } } });
    await expect(loadChatCandidates(f.client as never, "me")).rejects.toThrow(/denied/);
  });

  it("search matches name or username", () => {
    const ppl = [
      { id: "1", display_name: "Dev", username: "devraj", avatar_hue: 1, avatar_url: null },
      { id: "2", display_name: "Asha", username: "ash", avatar_hue: 1, avatar_url: null },
    ];
    expect(matchPeople(ppl, " RAJ ").map((p) => p.id)).toEqual(["1"]);
    expect(matchPeople(ppl, "asha").map((p) => p.id)).toEqual(["2"]);
    expect(matchPeople(ppl, "")).toHaveLength(2);
  });
});

describe("starting it", () => {
  it("one person opens the DM", async () => {
    const f = fake({});
    expect(await startChat(f.client as never, ["a"], "ignored")).toEqual({ ok: true, id: "conv-1" });
    expect(f.rpcs).toEqual([["get_or_create_dm", { p_other: "a" }]]);
  });

  it("two or more make a group, named or not", async () => {
    const f = fake({});
    await startChat(f.client as never, ["a", "b"], "  ");
    await startChat(f.client as never, ["a", "b"], " Crew ");
    expect(f.rpcs).toEqual([
      ["create_group", { p_title: null, p_member_ids: ["a", "b"] }],
      ["create_group", { p_title: "Crew", p_member_ids: ["a", "b"] }],
    ]);
  });

  it("a refusal comes back in the web's words", async () => {
    const f = fake({}, { data: null, error: { message: "dm_restricted" } });
    expect(await startChat(f.client as never, ["a"], "")).toEqual({
      ok: false,
      message: "They only take DMs from people they follow.",
    });
    expect(WEB).toContain("dmStartErrorText(error?.message)");
  });
});

describe("it is reachable", () => {
  it("the + on Messages opens it", () => {
    expect(readFileSync("apps/mobile/app/(tabs)/messages.tsx", "utf8")).toContain('router.push("/messages/new")');
  });
  it("and a started chat replaces it, so Back returns to Messages", () => {
    const src = readFileSync("apps/mobile/app/messages/new.tsx", "utf8");
    expect(src).toMatch(/const result = await startChat\(supabase as never, \[\.\.\.selected\], groupName\);/);
    expect(src).toMatch(/router\.replace\(\{ pathname: "\/messages\/\[id\]", params: \{ id: result\.id \} \}\)/);
  });
});
