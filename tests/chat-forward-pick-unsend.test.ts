import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  canSendForward,
  forwardToEach,
  toggleRecipient,
  type DeliverResult,
} from "../packages/core/src/chat-forward-pick";
import { unsendEach, unsendPrompt, unsendable } from "../packages/core/src/chat-unsend";

/**
 * Two DM flows changed on 2 Dec at Naitik's request.
 *
 * Forward: a tap on a name used to SEND. Now a tap picks, and a Send
 * button appears once somebody is picked.
 *
 * Unsend: used to happen at once with an Undo toast. Now a dialog asks
 * first — Unsend or Cancel — for one message or for a selection.
 *
 * The logic is driven here; the sheet and the thread are read only for
 * the wiring, with comments stripped so a comment cannot satisfy them.
 */

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) =>
  s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    // Anchored to the start of a line: an unanchored /* would also match
    // inside strings such as accept="image/*" and eat real code.
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
    .replace(/^\s*\/\/.*$/gm, "");
const sheet = strip(read("src/components/messages/ForwardSheet.tsx"));
const chat = strip(read("src/components/messages/RealChatView.tsx"));

describe("forward: picking", () => {
  it("a tap picks and a second tap unpicks", () => {
    const a = toggleRecipient(new Set(), "u1");
    expect([...a]).toEqual(["u1"]);
    expect([...toggleRecipient(a, "u1")]).toEqual([]);
  });

  it("without changing the set it was given", () => {
    const before = new Set(["u1"]);
    toggleRecipient(before, "u2");
    expect([...before]).toEqual(["u1"]);
  });

  it("Send exists only once somebody is picked, and not mid-send", () => {
    expect(canSendForward(new Set(), false)).toBe(false);
    expect(canSendForward(new Set(["u1"]), false)).toBe(true);
    expect(canSendForward(new Set(["u1"]), true)).toBe(false);
  });
});

describe("forward: sending", () => {
  it("goes to each in order, one finishing before the next starts", async () => {
    const log: string[] = [];
    const out = await forwardToEach(["a", "b", "c"], async (id) => {
      log.push(`start ${id}`);
      await Promise.resolve();
      log.push(`end ${id}`);
      return { ok: true };
    });
    expect(log).toEqual(["start a", "end a", "start b", "end b", "start c", "end c"]);
    expect(out).toEqual({ sent: ["a", "b", "c"], failed: null });
  });

  it("stops at the first failure and says who and why", async () => {
    const tried: string[] = [];
    const out = await forwardToEach(["a", "b", "c"], async (id): Promise<DeliverResult> => {
      tried.push(id);
      return id === "b" ? { ok: false, error: "blocked" } : { ok: true };
    });
    expect(tried).toEqual(["a", "b"]);
    expect(out).toEqual({ sent: ["a"], failed: { id: "b", error: "blocked" } });
  });
});

describe("forward: the sheet", () => {
  it("a row's tap only toggles — it sends nothing", () => {
    expect(sheet).toContain("onClick={() => setPicked((p) => toggleRecipient(p, f.id))}");
    // The old per-row send is gone, not just unused.
    expect(sheet).not.toContain("forwardTo(f)");
    const rows = sheet.slice(sheet.indexOf("visible.map((f) =>"));
    expect(rows).not.toContain("send()");
  });

  it("the Send button is the footer, and only when someone is picked", () => {
    const footer = sheet.slice(sheet.indexOf("footer={"), sheet.indexOf("<div className=\"relative pb-3\">"));
    expect(footer).toContain("canSendForward(picked, busy) || busy ? (");
    expect(footer).toContain("onClick={() => void send()}");
    expect(footer).toContain(": undefined");
  });

  it("sends through forwardToEach, in list order, and unticks whoever got it before a failure", () => {
    const send = sheet.slice(sheet.indexOf("async function send()"));
    expect(send).toContain("await forwardToEach(order, deliverTo)");
    expect(send).toContain("friends.map((f) => f.id).filter((id) => picked.has(id))");
    const fail = send.slice(send.indexOf("if (failed) {"), send.indexOf("toast(`Couldn't send to"));
    expect(fail).toContain("for (const id of sent) next.delete(id);");
  });
});

describe("unsend: who", () => {
  const me = "me";
  const msgs = [
    { id: "1", sender_id: "me", is_unsent: false },
    { id: "2", sender_id: "them", is_unsent: false },
    { id: "3", sender_id: "me", is_unsent: true },
    { id: "4", sender_id: "me" },
  ];

  it("only your own, and not ones already unsent", () => {
    expect(unsendable(msgs, me).map((m) => m.id)).toEqual(["1", "4"]);
  });

  it("nobody signed in unsends nothing", () => {
    expect(unsendable(msgs, null)).toEqual([]);
  });
});

describe("unsend: what the dialog says", () => {
  it("one or several", () => {
    expect(unsendPrompt(1).title).toBe("Unsend message");
    expect(unsendPrompt(3).title).toBe("Unsend 3 messages");
    expect(unsendPrompt(1).confirm).toBe("Unsend");
  });

  it("says when some picked messages aren't yours and stay", () => {
    expect(unsendPrompt(2, 0).body).not.toContain("isn't yours");
    expect(unsendPrompt(2, 1).body).toContain("1 message that isn't yours stays.");
    expect(unsendPrompt(2, 3).body).toContain("3 messages that aren't yours stay.");
  });
});

describe("unsend: running it", () => {
  it("tries every one, and a failure does not stop the rest", async () => {
    const tried: string[] = [];
    const out = await unsendEach(["a", "b", "c"], async (id) => {
      tried.push(id);
      return { error: id === "b" ? { message: "no" } : null };
    });
    expect(tried).toEqual(["a", "b", "c"]);
    expect(out).toEqual({ done: ["a", "c"], failed: ["b"] });
  });

  it("a throw counts as a failure, not a success", async () => {
    const out = await unsendEach(["a"], async () => {
      throw new Error("offline");
    });
    expect(out).toEqual({ done: [], failed: ["a"] });
  });
});

describe("unsend: the thread asks before, and has no Undo", () => {
  it("both ways in open the question", () => {
    expect(chat).toContain('label="Unsend" onClick={() => askUnsend([menu.msg])}');
    expect(chat).toContain("onClick={() => askUnsend(pickedMessages())}");
  });

  it("the server is only called from the confirmation", () => {
    const calls = chat.split('supabase.rpc("unsend_message"').length - 1;
    expect(calls).toBe(1);
    const fn = chat.slice(chat.indexOf("async function unsendConfirmed"));
    expect(fn.slice(0, 300)).toContain('supabase.rpc("unsend_message", { p_message_id: id })');
    expect(chat).toContain("onConfirm={() => (confirmUnsend ? unsendConfirmed(confirmUnsend.msgs) : undefined)}");
  });

  it("rows are marked unsent only for what the server did", () => {
    const fn = chat.slice(chat.indexOf("async function unsendConfirmed"));
    const body = fn.slice(0, fn.indexOf("closeUnsend();"));
    expect(body).toContain("const gone = new Set(done);");
    expect(body).toContain("gone.has(x.id) ? { ...x, is_unsent: true, body: null } : x");
  });

  it("nothing in the thread defers it or offers Undo any more", () => {
    expect(chat).not.toContain("scheduleUndoable");
    expect(chat).not.toContain('label: "Undo"');
  });
});
