import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadInbox } from "../apps/mobile/src/messages/load";
import { chatDoor } from "../apps/mobile/src/vault/api";
import { recentChats } from "../apps/mobile/src/nav/hold-items";

/*
 * A chat locked or hidden on the web was listed openly on the phone, by
 * name and face, and opened there with no PIN: the phone never asked
 * my_chat_levels. Its own comments, and a line on the screen, said such
 * chats were invisible. Found 24 Dec 2026 reading the web's Vault to port it.
 */

type Answer = { data: unknown; error: unknown };
const LEVELS = [
  { conversation_id: "open", level: "normal" },
  { conversation_id: "shut", level: "locked" },
  { conversation_id: "secret", level: "hidden" },
];

function fake(answers: Record<string, Answer>) {
  const asked: { table: string; column: string; ids: string[] }[] = [];
  const rpcs: { fn: string; args?: Record<string, unknown> }[] = [];
  const convs = ["open", "shut", "secret"].map((id) => ({ id, last_message_at: "2026-12-24T10:00:00Z", type: "direct", title: null }));
  const from = (table: string) => {
    let ids: string[] | null = null;
    const b: Record<string, unknown> = {
      in(column: string, v: string[]) {
        ids = v;
        asked.push({ table, column, ids: v });
        return b;
      },
      then: (res: (a: Answer) => unknown) =>
        Promise.resolve(
          res({ data: table === "conversations" ? convs.filter((c) => !ids || ids.includes(c.id)) : [], error: null }),
        ),
    };
    for (const k of ["select", "eq", "neq", "order", "limit"]) b[k] = () => b;
    return b;
  };
  const rpc = async (fn: string, args?: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    return answers[fn] ?? { data: [], error: null };
  };
  return { client: { from, rpc } as never, asked, rpcs };
}

describe("a locked or hidden chat does not show in the phone's Messages", () => {
  it("is not in the list, nor in the hold menu read from it", async () => {
    const rows = await loadInbox(fake({ my_chat_levels: { data: LEVELS, error: null } }).client, "me");
    expect(rows.map((r) => r.id)).toEqual(["open"]);
    expect(recentChats(rows).map((c) => c.chat)).toEqual(["open"]);
  });

  it("has nothing asked about it: no name, no face, no last message", async () => {
    const f = fake({ my_chat_levels: { data: LEVELS, error: null } });
    await loadInbox(f.client, "me");
    expect(f.asked.map((a) => a.ids)).toEqual([["open"], ["open"]]);
    expect(f.rpcs.find((r) => r.fn === "get_inbox_summary")?.args).toEqual({ p_conversation_ids: ["open"] });
  });

  it("when the levels cannot be read, it says so and lists nothing", async () => {
    const f = fake({ my_chat_levels: { data: null, error: { message: "no levels" } } });
    await expect(loadInbox(f.client, "me")).rejects.toThrow(/no levels/);
  });
});

describe("a locked chat is behind the PIN however it is reached", () => {
  const door = (levels: Answer, open: Answer, id: string) =>
    chatDoor(fake({ my_chat_levels: levels, vault_unlocked: open }).client, id);
  const ok = (data: unknown): Answer => ({ data, error: null });

  it("is shut until the PIN has been entered", async () => {
    expect(await door(ok(LEVELS), ok(false), "shut")).toEqual({ level: "locked", shut: true });
    expect(await door(ok(LEVELS), ok(false), "secret")).toEqual({ level: "hidden", shut: true });
    expect(await door(ok(LEVELS), ok(true), "shut")).toEqual({ level: "locked", shut: false });
  });

  it("an ordinary chat never is", async () => {
    expect(await door(ok(LEVELS), ok(false), "open")).toEqual({ level: "normal", shut: false });
  });

  it("a question that failed is an error, not an open door", async () => {
    const bad: Answer = { data: null, error: { message: "refused" } };
    await expect(door(bad, ok(true), "shut")).rejects.toThrow(/refused/);
    await expect(door(ok(LEVELS), bad, "shut")).rejects.toThrow(/refused/);
  });

  it("the chat screen asks, and neither shows nor marks read what is behind the door", () => {
    const src = readFileSync("apps/mobile/app/messages/[id].tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const load = src.slice(src.indexOf("const fetchAll"), src.indexOf("const apply"));
    expect(load).toMatch(/chatDoor\(supabase as never, id\)/);
    expect(load).toMatch(/if \(door\.shut\) return \{ kind: "shut" as const/);
    const put = src.slice(src.indexOf("const apply"), src.indexOf("supabase\n      .channel("));
    const shut = put.slice(put.indexOf('result.kind === "shut"'), put.indexOf("setMessages(result.messages)"));
    expect(shut).toMatch(/setMessages\(null\)/);
    expect(shut).toMatch(/return;/);
    expect(put).toMatch(/if \(result\.kind === "ok"\) await markRead/);
  });
});
