import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  loadThreadHeader,
  loadReactions,
  toggleReaction,
  unsendMessage,
  editMessage,
  markRead,
  setMuted,
  blockChat,
  leaveChat,
  sendMessage,
  REACTION_COLUMNS,
  type ChatMessage,
} from "../apps/mobile/src/messages/load";
import {
  groupReactions,
  toggleReactionRows,
  quoteSnippet,
  heldActions,
  mergeUpdate,
} from "../apps/mobile/src/messages/thread";
import * as rows from "@hypefy/core/chat-rows";
import * as webThread from "../src/lib/chat-thread";
import { EDIT_WINDOW_MS } from "@hypefy/core/chat-gestures";

/**
 * The phone's chat against the web's RealChatView (15 Dec parity pass):
 * who is in the chat and how far they have read, every write the thread
 * makes, the hold menu's rules, reactions, and the quote words. Driven
 * wherever it can run; only sizes, words and wiring are read as source.
 */

const SCREEN = "apps/mobile/app/messages/[id].tsx";
const WEB = "src/components/messages/RealChatView.tsx";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function code(path: string): string {
  return read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

function styleBlock(src: string, key: string): string {
  const m = src.match(new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`));
  if (!m) throw new Error(`no style ${key}`);
  return m[1];
}

/** A recording stub: every chained call is logged; the chain resolves to `answer(what)`. */
function db(answer: (what: string) => Record<string, unknown>) {
  const log: string[] = [];
  function chain(what: string): unknown {
    const proxy: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(answer(what)).then(ok, bad),
    };
    for (const m of ["select", "eq", "neq", "in", "order", "limit", "maybeSingle", "update"]) {
      proxy[m] = (...args: unknown[]) => {
        log.push(`${what}.${m}(${JSON.stringify(args)})`);
        return chain(what);
      };
    }
    return proxy;
  }
  return {
    log,
    client: {
      from: (t: string) => {
        log.push(`from(${t})`);
        return chain(t);
      },
      rpc: (fn: string, args?: unknown) => {
        log.push(`rpc(${fn},${JSON.stringify(args ?? null)})`);
        return chain(`rpc:${fn}`);
      },
    },
  };
}

const person = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  display_name: id.toUpperCase(),
  username: id,
  avatar_hue: 10,
  avatar_url: null,
  is_verified: false,
  is_premium: false,
  avatar_decoration: null,
  name_font: null,
  name_glow: null,
  nameplate: null,
  last_seen_at: "2026-12-15T06:00:00Z",
  show_activity: true,
  hide_read_receipts: false,
  ...extra,
});

const member = (id: string, extra: Record<string, unknown> = {}, profile: Record<string, unknown> = {}) => ({
  user_id: id,
  last_read_at: null,
  muted_at: null,
  profiles: person(id, profile),
  ...extra,
});

function headerDb(conv: { type: string | null; title: string | null }, members: unknown[]) {
  return db((w) => (w === "conversations" ? { data: conv, error: null } : { data: members, error: null }));
}

describe("the rows are laid out by the web's own rules", () => {
  it("core's chat-rows is what the web's chat-thread exports", () => {
    expect(webThread.showsFace).toBe(rows.showsFace);
    expect(webThread.faceLift).toBe(rows.faceLift);
    expect(webThread.dayLabel).toBe(rows.dayLabel);
    expect(webThread.timeLabel).toBe(rows.timeLabel);
    expect(webThread.sameDay).toBe(rows.sameDay);
    expect(webThread.QUICK).toBe(rows.QUICK);
    expect(webThread.TIME_BELOW).toBe(rows.TIME_BELOW);
  });

  it("and the phone's thread draws with them, not copies", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/showsFace\(\{ \.\.\.item, kind \}/);
    expect(src).toMatch(/lift: faceLift\(\{ kind \}, reacts\.length > 0, showTime\)/);
    expect(src).toMatch(/\{dayLabel\(message\.created_at\)\}/);
    expect(src).toMatch(/const when = timeLabel\(message\.created_at\);/);
    expect(src).toMatch(/\{QUICK\.map\(\(e\) =>/);
  });
});

describe("who is in the chat", () => {
  it("reads every member once, splits you off, and takes your mute from your own row", async () => {
    const { client, log } = headerDb({ type: "direct", title: null }, [
      member("me", { muted_at: "2026-12-10T00:00:00Z", last_read_at: "2026-12-15T05:00:00Z" }),
      member("ana", { last_read_at: "2026-12-15T04:00:00Z" }),
    ]);
    const h = await loadThreadHeader(client as never, "c1", "me");
    expect(Object.keys(h.members)).toEqual(["ana"]);
    expect(h.readers).toEqual([{ userId: "ana", lastReadAt: "2026-12-15T04:00:00Z", hideReadReceipts: false }]);
    expect(h.muted).toBe(true);
    expect(h.title).toBe("ANA");
    expect(h.other?.id).toBe("ana");
    expect(h.isGroup).toBe(false);
    expect(h.memberCount).toBe(2);
    expect(h.lastSeenAt).toBe("2026-12-15T06:00:00Z");
    expect(log).toContain(`conversation_members.eq(${JSON.stringify(["conversation_id", "c1"])})`);
    expect(log.some((l) => l.startsWith("conversation_members.neq"))).toBe(false);
  });

  it("is not muted when your row says so, and hides a last-seen its owner hides", async () => {
    const { client } = headerDb({ type: "direct", title: null }, [
      member("me"),
      member("ana", {}, { show_activity: false }),
    ]);
    const h = await loadThreadHeader(client as never, "c1", "me");
    expect(h.muted).toBe(false);
    expect(h.lastSeenAt).toBeNull();
  });

  it("carries each reader's own hide-receipts setting", async () => {
    const { client } = headerDb({ type: "group", title: "Crew" }, [
      member("me"),
      member("ana", {}, { hide_read_receipts: true }),
      member("bo"),
    ]);
    const h = await loadThreadHeader(client as never, "c1", "me");
    expect(h.readers.map((r) => [r.userId, r.hideReadReceipts])).toEqual([
      ["ana", true],
      ["bo", false],
    ]);
    expect(h.title).toBe("Crew");
    expect(h.isGroup).toBe(true);
    expect(h.wearer).toBeNull();
  });

  it("names an untitled group for its first three, then +N, as the web's thread page", async () => {
    const { client } = headerDb({ type: "group", title: null }, ["me", "a", "b", "c", "d"].map((id) => member(id)));
    const h = await loadThreadHeader(client as never, "c1", "me");
    expect(h.title).toBe("A, B, C +1");
    expect(h.memberCount).toBe(5);
  });

  it("asks for the columns the receipts and presence read", () => {
    const src = read("apps/mobile/src/messages/load.ts");
    expect(src).toMatch(/"user_id, last_read_at, muted_at, profiles\([^)]*last_seen_at, show_activity, hide_read_receipts, nameplate\)"/);
  });
});

describe("every write the thread makes", () => {
  it("reactions: toggle_reaction with the web's arguments, and a refusal is said", async () => {
    const ok = db(() => ({ data: null, error: null }));
    expect(await toggleReaction(ok.client as never, "m1", "😂")).toEqual({ ok: true });
    expect(ok.log).toEqual([`rpc(toggle_reaction,${JSON.stringify({ p_message_id: "m1", p_emoji: "😂" })})`]);
    const no = db(() => ({ data: null, error: { message: "x" } }));
    expect(await toggleReaction(no.client as never, "m1", "😂")).toEqual({ ok: false, error: "Couldn't react to that." });
  });

  it("unsend, edit, read, block and leave each call the web's function and report a refusal", async () => {
    const cases: [string, (c: never) => Promise<boolean>, string, unknown][] = [
      ["unsend", (c) => unsendMessage(c, "m1"), "unsend_message", { p_message_id: "m1" }],
      ["edit", (c) => editMessage(c, "m1", "new"), "edit_message", { p_message_id: "m1", p_body: "new" }],
      ["read", (c) => markRead(c, "c1"), "mark_conversation_read", { p_conversation_id: "c1" }],
      ["block", (c) => blockChat(c, "c1"), "block_message_request", { p_conversation_id: "c1" }],
      ["leave", (c) => leaveChat(c, "c1"), "leave_conversation", { p_conversation_id: "c1" }],
    ];
    for (const [what, call, fn, args] of cases) {
      const ok = db(() => ({ data: null, error: null }));
      expect(await call(ok.client as never), what).toBe(true);
      expect(ok.log, what).toEqual([`rpc(${fn},${JSON.stringify(args)})`]);
      const no = db(() => ({ data: null, error: { message: "refused" } }));
      expect(await call(no.client as never), `${what} swallowed a refusal`).toBe(false);
    }
  });

  it("mute writes muted_at on your own row only, and unmute clears it", async () => {
    const on = db(() => ({ data: [{ conversation_id: "c1" }], error: null }));
    expect(await setMuted(on.client as never, "c1", "me", true, () => "T")).toBe(true);
    expect(on.log).toEqual([
      "from(conversation_members)",
      `conversation_members.update(${JSON.stringify([{ muted_at: "T" }])})`,
      `conversation_members.eq(${JSON.stringify(["conversation_id", "c1"])})`,
      `conversation_members.eq(${JSON.stringify(["user_id", "me"])})`,
      `conversation_members.select(${JSON.stringify(["conversation_id"])})`,
    ]);
    const off = db(() => ({ data: [{ conversation_id: "c1" }], error: null }));
    await setMuted(off.client as never, "c1", "me", false, () => "T");
    expect(off.log[1]).toBe(`conversation_members.update(${JSON.stringify([{ muted_at: null }])})`);
    const no = db(() => ({ data: null, error: { message: "x" } }));
    expect(await setMuted(no.client as never, "c1", "me", true)).toBe(false);
  });

  /*
   * 24 Dec 2026, defect: an update RLS filters out (the restrictive
   * second_factor policy, or a chat you have left) changes no row and
   * returns no error, and the phone said "muted". The web's chat info
   * asks for the row back and treats none as a refusal; this does too.
   */
  it("an update that changed no row is a refusal, not a mute", async () => {
    const none = db(() => ({ data: [], error: null }));
    expect(await setMuted(none.client as never, "c1", "me", true)).toBe(false);
    const nothing = db(() => ({ data: null, error: null }));
    expect(await setMuted(nothing.client as never, "c1", "me", false)).toBe(false);
  });

  it("a reply carries the message it answers, as the web sends it", async () => {
    const a = db(() => ({ data: "m9", error: null }));
    await sendMessage(a.client as never, "c1", "yes", "m1");
    expect(a.log[0]).toBe(
      `rpc(send_message,${JSON.stringify({ p_conversation_id: "c1", p_body: "yes", p_kind: "text", p_reply_to_id: "m1" })})`,
    );
    const b = db(() => ({ data: "m9", error: null }));
    await sendMessage(b.client as never, "c1", "yes");
    expect(b.log[0]).toBe(`rpc(send_message,${JSON.stringify({ p_conversation_id: "c1", p_body: "yes", p_kind: "text" })})`);
  });

  it("the web sends the same argument name", () => {
    expect(read(WEB)).toMatch(/p_reply_to_id: replyId \?\? undefined/);
  });

  it("reads reactions for the messages shown, and asks nothing for none", async () => {
    const a = db(() => ({ data: [{ message_id: "m1", user_id: "u", emoji: "❤️" }], error: null }));
    expect(await loadReactions(a.client as never, ["m1", "m2"])).toHaveLength(1);
    expect(a.log).toEqual([
      "from(message_reactions)",
      `message_reactions.select(${JSON.stringify([REACTION_COLUMNS])})`,
      `message_reactions.in(${JSON.stringify(["message_id", ["m1", "m2"]])})`,
    ]);
    const none = db(() => ({ data: [], error: null }));
    expect(await loadReactions(none.client as never, [])).toEqual([]);
    expect(none.log).toEqual([]);
    const bad = db(() => ({ data: null, error: { message: "x" } }));
    await expect(loadReactions(bad.client as never, ["m1"])).rejects.toThrow();
  });
});

describe("reactions, as the web counts and toggles them", () => {
  const R = (message_id: string, user_id: string, emoji: string) => ({ message_id, user_id, emoji });

  it("groups by emoji per message, counting, and marks yours", () => {
    const g = groupReactions([R("m1", "a", "❤️"), R("m1", "me", "❤️"), R("m1", "b", "😂"), R("m2", "a", "👍")], "me");
    expect(g.get("m1")).toEqual([
      { emoji: "❤️", count: 2, mine: true },
      { emoji: "😂", count: 1, mine: false },
    ]);
    expect(g.get("m2")).toEqual([{ emoji: "👍", count: 1, mine: false }]);
  });

  it("one per person: a new emoji replaces yours, the same one takes it back, others stay", () => {
    const start = [R("m1", "a", "❤️"), R("m1", "me", "😂"), R("m2", "me", "👍")];
    expect(toggleReactionRows(start, "m1", "me", "❤️")).toEqual([R("m1", "a", "❤️"), R("m2", "me", "👍"), R("m1", "me", "❤️")]);
    expect(toggleReactionRows(start, "m1", "me", "😂")).toEqual([R("m1", "a", "❤️"), R("m2", "me", "👍")]);
    expect(toggleReactionRows([], "m1", "me", "😮")).toEqual([R("m1", "me", "😮")]);
  });
});

describe("what a reply quotes", () => {
  it("says the web's words for every kind the web names", () => {
    const giphy = { giphy: { id: "g", url: "https://media.giphy.com/x.gif", w: 1, h: 1 } };
    const cases: Partial<ChatMessage>[] = [
      { kind: "text", body: "hello" },
      { kind: "text", body: "↪️ Forwarded: hello" },
      { kind: "text", body: null },
      { kind: "image", body: "x" },
      { kind: "gif", body: "https://g/x.gif", metadata: null },
      { kind: "gif", body: "https://g/x.gif", metadata: giphy },
      { kind: "sticker", body: null },
      { kind: "sticker_pack", body: null },
      { kind: "video", body: null },
      { kind: "voice", body: null },
      { kind: "shot", body: null },
      { kind: "post", body: null },
      { kind: "oneshot", body: null },
      { kind: "poll", body: "Pizza?" },
      { kind: "poll", body: null },
      { kind: "text", body: "gone", is_unsent: true },
    ];
    for (const c of cases) {
      const m = { is_unsent: false, metadata: null, ...c } as ChatMessage;
      expect(quoteSnippet(m), JSON.stringify(c)).toBe(
        webThread.msgSnippet({ kind: m.kind ?? "text", body: m.body, is_unsent: !!m.is_unsent, metadata: m.metadata }),
      );
    }
  });
});

describe("the hold menu", () => {
  const NOW = Date.parse("2026-12-15T07:00:00Z");
  const msg = (extra: Partial<ChatMessage>) =>
    ({
      id: "m1",
      conversation_id: "c1",
      sender_id: "me",
      body: "hi",
      kind: "text",
      created_at: new Date(NOW - 60_000).toISOString(),
      is_unsent: false,
      removed_at: null,
      metadata: null,
      ...extra,
    }) as ChatMessage;

  it("yours, fresh: Reply, Copy, Edit, Unsend — the web's order", () => {
    expect(heldActions(msg({}), "me", NOW)).toEqual(["reply", "copy", "edit", "unsend"]);
  });

  it("theirs: Reply, Copy, Report — never Edit or Unsend", () => {
    expect(heldActions(msg({ sender_id: "ana" }), "me", NOW)).toEqual(["reply", "copy", "report"]);
  });

  it("Edit closes with the server's window, and is for text only", () => {
    const old = msg({ created_at: new Date(NOW - EDIT_WINDOW_MS - 1).toISOString() });
    expect(heldActions(old, "me", NOW)).toEqual(["reply", "copy", "unsend"]);
    expect(heldActions(msg({ kind: "gif" }), "me", NOW)).not.toContain("edit");
    // An album is editable on the web (its caption, "Edit caption"), which the
    // phone does not offer: it cannot draw an album to edit.
    expect(heldActions(msg({ kind: "album", body: "{}" }), "me", NOW)).not.toContain("edit");
  });

  it("Copy only where there are words", () => {
    expect(heldActions(msg({ body: null, kind: "sticker" }), "me", NOW)).toEqual(["reply", "unsend"]);
  });

  it("the web's menu has the same conditions", () => {
    const web = read(WEB);
    expect(web).toMatch(/\{menu\.msg\.body && menu\.msg\.kind !== "album" && <CtxItem icon=\{<Copy/);
    expect(web).toMatch(/canEdit\(menu\.msg, currentUserId, menu\.at\) && menu\.msg\.kind === "text"/);
    expect(web).toMatch(/\{mine \? \(\s*<CtxItem danger icon=\{<Trash2 size=\{17\} \/>\} label="Unsend"/);
  });

  it("is docked bottom, on the sender's side, over a black/40 scrim", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/const side = mine \? \{ right: 12, alignItems: "flex-end" as const \} : \{ left: 12, alignItems: "flex-start" as const \};/);
    expect(src).toMatch(/bottom=\{insets\.bottom \+ 16\}/);
    expect(styleBlock(src, "scrim")).toMatch(/backgroundColor: "rgba\(0,0,0,0\.4\)"/);
    expect(styleBlock(src, "actions")).toMatch(/width: 176/);
  });

  it("the edit window is judged when the message was held, as the web's menu.at", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/setHeld\(\{ message: item, at: Date\.now\(\) \}\)/);
    expect(src).toMatch(/heldActions\(held\.message, me, held\.at\)/);
  });

  it("unsending asks first, in the web's words", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/const prompt = unsendPrompt\(1\);\s*Alert\.alert\(prompt\.title, prompt\.body,/);
  });
});

describe("the server's changes reach an open chat", () => {
  it("an update merges into its own row only", () => {
    const a = { id: "a", body: "1" } as ChatMessage;
    const b = { id: "b", body: "2" } as ChatMessage;
    const next = mergeUpdate([a, b], { id: "b", is_unsent: true, body: null } as ChatMessage);
    expect(next[0]).toBe(a);
    expect(next[1]).toMatchObject({ id: "b", is_unsent: true, body: null });
  });

  it("listens for updates to messages and members on this chat, as the web", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/event: "UPDATE", schema: "public", table: "messages", filter: `conversation_id=eq\.\$\{id\}`/);
    expect(src).toMatch(/event: "UPDATE", schema: "public", table: "conversation_members", filter: `conversation_id=eq\.\$\{id\}`/);
    expect(src).toMatch(/setMessages\(\(prev\) => \(prev \? mergeUpdate\(prev, next\) : prev\)\)/);
  });

  it("opening a chat marks it read, and so does someone else's message arriving", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/apply\(result\);\s*if \(result\.kind === "ok"\) await markRead\(supabase as never, id\);/);
    expect(src).toMatch(/if \(meRef\.current && next\.sender_id !== meRef\.current\) void markRead\(supabase as never, id\);/);
  });

  it("a refused reaction is put back and said, not swallowed", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/if \(!done\.ok\) \{\s*setReactions\(before\);\s*say\(done\.error, "error"\);/);
  });

  it("a refused edit puts the message back", () => {
    const src = code(SCREEN);
    expect(src).toMatch(
      /if \(!\(await editMessage\(supabase as never, before\.id, newBody\)\)\) \{\s*setMessages\(\(p\) => \(p \? p\.map\(\(x\) => \(x\.id === before\.id \? before : x\)\) : p\)\);/,
    );
  });
});

describe("drawn to the web's sizes", () => {
  const src = code(SCREEN);

  it("the bubble: rounded-2xl with a rounded-md tail, px-3.5 pt-2 pb-5, min 80", () => {
    const b = styleBlock(src, "bubble");
    expect(b).toMatch(/minWidth: 80/);
    expect(b).toMatch(/borderRadius: 16/);
    expect(b).toMatch(/paddingHorizontal: 14/);
    expect(b).toMatch(/paddingTop: 8/);
    expect(b).toMatch(/paddingBottom: 20/);
    expect(styleBlock(src, "tailMine")).toMatch(/borderBottomRightRadius: 6/);
    expect(styleBlock(src, "tailTheirs")).toMatch(/borderBottomLeftRadius: 6/);
    expect(styleBlock(src, "column")).toMatch(/maxWidth: "80%"/);
  });

  it("the time sits inside, bottom-right, at 9px; yours in accent-ink/45", () => {
    expect(styleBlock(src, "timeRow")).toMatch(/position: "absolute", right: 10, bottom: 6/);
    expect(styleBlock(src, "time")).toMatch(/fontSize: 9/);
    expect(styleBlock(src, "timeMine")).toMatch(/rgba\(10,10,10,0\.45\)/);
  });

  it("the header is 56 under the inset with a 36 face; the composer's keys are 44", () => {
    expect(src).toMatch(/height: 56 \+ insets\.top/);
    expect(src).toMatch(/<AvatarFrame wearer=\{header\.wearer\} size=\{36\}>/);
    expect(styleBlock(src, "send")).toMatch(/width: 44,\s*height: 44,\s*borderRadius: 14/);
    expect(styleBlock(src, "input")).toMatch(/height: 44,\s*borderRadius: 16/);
    expect(styleBlock(src, "stickerButton")).toMatch(/width: 34,\s*height: 34,\s*borderRadius: 12/);
  });

  it("reaction chips bite 10px into the bubble's bottom edge", () => {
    expect(styleBlock(src, "chips")).toMatch(/marginTop: -10/);
    expect(styleBlock(src, "chip")).toMatch(/borderWidth: 2,\s*borderColor: "rgba\(0,0,0,0\.45\)"/);
  });

  it("the words under your newest message come from core's receiptFor", () => {
    expect(src).toMatch(/receiptFor\(myLast, header\.readers, \{/);
    expect(src).toMatch(/receipt\.kind === "sending" \? "Sending…" : receipt\.kind === "sent" \? "Sent" : receipt\.label/);
    expect(styleBlock(src, "receiptSeen")).toMatch(/color: palette\.accent/);
  });

  it("the send key only appears when there is something to send", () => {
    expect(src).toMatch(/\{\(hasText \|\| attached \|\| editing\) && \(\s*<Pressable/);
  });
});

describe("differences from the web are written where they are", () => {
  const doc = read(SCREEN);
  it.each([
    ["no call button", /no native WebRTC module/],
    ["no microphone", /cannot record or play one yet/],
    ["the header opens the profile", /chat's info page/],
    ["one-line box", /The box is one line/],
  ])("%s", (_what, shape) => {
    expect(doc).toMatch(shape);
  });

  it("and the header has no Call button", () => {
    expect(code(SCREEN)).not.toMatch(/accessibilityLabel="Call"/);
  });
});
