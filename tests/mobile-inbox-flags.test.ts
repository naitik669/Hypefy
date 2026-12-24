import { describe, it, expect } from "vitest";
import { loadInbox } from "../apps/mobile/src/messages/load";

/*
 * The phone's inbox read conversations and the OTHER members, never your own
 * membership row. So it could not know what the web's loader
 * (src/app/(app)/messages/load-rows.ts) reads from that row:
 *   - blocked_at: a chat you blocked stayed in the phone's list;
 *   - request_accepted = false: a message request sat among your chats,
 *     with no way to accept, decline or block it;
 *   - muted_at: a muted chat still wore an unread badge;
 *   - pinned_at: pinned chats were not pinned.
 * Found reading the web inbox against the phone's, 14 Dec 2026.
 */

type Answer = { data: unknown; error: unknown };

function fakeClient(mine: unknown[], myError: unknown = null) {
  const asked: string[] = [];
  const convs = [
    { id: "c1", last_message_at: "2026-12-14T10:00:00Z", type: "direct", title: null },
    { id: "c2", last_message_at: "2026-12-14T09:00:00Z", type: "direct", title: null },
    { id: "c3", last_message_at: "2026-12-14T08:00:00Z", type: "direct", title: null },
    { id: "c4", last_message_at: "2026-12-14T07:00:00Z", type: "direct", title: null },
  ];
  const summary = convs.map((c) => ({
    conversation_id: c.id,
    last_body: "hi",
    last_kind: "text",
    last_created_at: c.last_message_at,
    last_sender_id: "them",
    unread_count: 2,
  }));
  function builder(table: string): unknown {
    let cols = "";
    const b: Record<string, unknown> = {
      select(c: string) {
        cols = c;
        asked.push(`${table}:${c}`);
        return b;
      },
      eq: () => b,
      neq: () => b,
      in: () => b,
      order: () => b,
      limit: () => b,
      then(res: (a: Answer) => unknown) {
        if (table === "conversations") return Promise.resolve(res({ data: convs, error: null }));
        if (cols.includes("profiles(")) return Promise.resolve(res({ data: [], error: null }));
        return Promise.resolve(res({ data: myError ? null : mine, error: myError }));
      },
    };
    return b;
  }
  return {
    asked,
    client: {
      from: (t: string) => builder(t),
      rpc: async (fn: string) =>
        fn === "my_chat_levels"
          ? { data: convs.map((c) => ({ conversation_id: c.id, level: "normal" })), error: null }
          : { data: summary, error: null },
    },
  };
}

const MINE = [
  { conversation_id: "c1", request_accepted: true, blocked_at: null, muted_at: null, pinned_at: null },
  { conversation_id: "c2", request_accepted: true, blocked_at: "2026-12-01T00:00:00Z", muted_at: null, pinned_at: null },
  { conversation_id: "c3", request_accepted: false, blocked_at: null, muted_at: null, pinned_at: null },
  { conversation_id: "c4", request_accepted: true, blocked_at: null, muted_at: "2026-12-02T00:00:00Z", pinned_at: "2026-12-03T00:00:00Z" },
];

describe("the phone's inbox reads your own membership, as the web's does", () => {
  it("asks for the same columns of your row as the web", async () => {
    const f = fakeClient(MINE);
    await loadInbox(f.client as never, "me");
    expect(f.asked).toContain(
      "conversation_members:conversation_id, request_accepted, blocked_at, muted_at, pinned_at",
    );
  });

  it("leaves out a chat you blocked", async () => {
    const rows = await loadInbox(fakeClient(MINE).client as never, "me");
    expect(rows.map((r) => r.id)).toEqual(["c1", "c3", "c4"]);
  });

  it("marks a request, a mute and a pin", async () => {
    const rows = await loadInbox(fakeClient(MINE).client as never, "me");
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.c1).toMatchObject({ isRequest: false, muted: false, pinned: false });
    expect(by.c3).toMatchObject({ isRequest: true, muted: false, pinned: false });
    expect(by.c4).toMatchObject({ isRequest: false, muted: true, pinned: true });
  });

  it("a group is never a request, as on the web", async () => {
    const f = fakeClient(MINE);
    const client = f.client as { from: (t: string) => unknown };
    const real = client.from;
    client.from = (t: string) => {
      const b = real(t) as Record<string, unknown>;
      if (t !== "conversations") return b;
      const then = b.then as (r: (a: Answer) => unknown) => unknown;
      b.then = (res: (a: Answer) => unknown) =>
        then((a: Answer) =>
          res({
            ...a,
            data: (a.data as { id: string; type: string }[]).map((c) =>
              c.id === "c3" ? { ...c, type: "group" } : c,
            ),
          }),
        );
      return b;
    };
    const rows = await loadInbox(client as never, "me");
    expect(rows.find((r) => r.id === "c3")?.isRequest).toBe(false);
  });

  it("a refusal on your row is said, not swallowed", async () => {
    await expect(
      loadInbox(fakeClient(MINE, { message: "permission denied" }).client as never, "me"),
    ).rejects.toThrow(/permission denied/);
  });
});
