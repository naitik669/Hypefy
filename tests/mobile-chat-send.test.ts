// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChatMessage } from "../apps/mobile/src/messages/load";
import { SEND_LIMIT_MS, settleRows, settleSent, standIn, withUnsent, wordsToKeep } from "../apps/mobile/src/messages/outgoing";
import { begin, box, button, disk, door, end, enter, host, hold, later, leave, live, msg, open, put, restart, server, settle, tap, vaultLocks, write } from "./helpers/phone-chat";

/**
 * A text sent from the phone is on screen at once, once, and never sent a
 * second time by itself. Before 25 Dec 2026 nothing was drawn until the
 * server's row came back through the channel, and the box was shut meanwhile.
 *
 * The real screen, over a server that writes the row when the test says.
 */
const RETRY = "Not sent. Tap to retry.";
const NO_SIGNAL = { data: null, error: { message: "TypeError: Network request failed", code: "" } };

/** Sends the server has been given and not answered. */
let given: { body: string; reply: unknown; land(): ChatMessage; answer(a?: unknown): Promise<void> }[] = [];
let landed = 0;
const echo = (row: ChatMessage) => act(async () => live.say("INSERT", "messages", row as never));

const bubbles = () => [...host.querySelectorAll("article")].map((a) => a.textContent!).reverse();
/** How many bubbles say this. */
const count = (text: string) => bubbles().filter((b) => b.includes(text)).length;
const send = async (text: string) => {
  await write(text);
  await enter();
};
const drafted = () => (JSON.parse(disk.files["chat-drafts.json"] ?? "{}") as Record<string, Record<string, string>>).me?.c1;

beforeEach(() => {
  begin();
  given = [];
  landed = 100;
  server.rpc = (fn, args) => {
    if (fn !== "send_message") return Promise.resolve({ data: null, error: null });
    return new Promise((done) => {
      let row: ChatMessage | null = null;
      given.push({
        body: args!.p_body as string,
        reply: args!.p_reply_to_id,
        land() {
          row = msg((landed += 1), { sender_id: "me", body: args!.p_body as string, reply_to_id: (args!.p_reply_to_id as string) ?? null });
          put(row);
          return row;
        },
        answer: (a) => act(async () => done((a as never) ?? { data: row, error: null })),
      });
    });
  };
});
afterEach(end);

describe("a sent text", () => {
  it("is drawn at once, with the box empty and open for the next", async () => {
    await open();
    await send("hello");
    expect(count("hello")).toBe(1);
    expect(host.textContent).toContain("Sending…");
    expect(box().value).toBe("");
    expect(box().readOnly).toBe(false);
    await write("next");
    await given[0].land();
    await given[0].answer();
    expect(box().value).toBe("next");
    expect(host.textContent).not.toContain("Sending…");
  });

  it("an empty box sends nothing", async () => {
    await open();
    await send("   ");
    expect(given).toEqual([]);
    expect(bubbles()).toEqual([]);
  });

  it.each([
    ["the answer first", ["answer", "echo"]],
    ["the channel first", ["echo", "answer"]],
  ])("is one bubble, the same one, with %s", async (_, order) => {
    await open();
    await send("hello");
    const drawn = host.querySelector("article");
    const row = given[0].land();
    for (const step of order) {
      if (step === "answer") await given[0].answer();
      else await echo(row);
      expect(count("hello")).toBe(1);
      expect(host.querySelector("article")).toBe(drawn);
    }
  });

  it("twice, the same words, is two messages in either order", async () => {
    await open();
    await send("ok");
    await send("ok");
    expect(count("ok")).toBe(2);
    const first = given[0].land();
    await given[0].answer();
    await settle();
    const second = given[1].land();
    await echo(second);
    await echo(first);
    await given[1].answer();
    expect(count("ok")).toBe(2);
    expect(host.textContent).not.toContain("Sending…");
  });

  it("waits for the one before it, so they arrive as written", async () => {
    await open();
    await send("one");
    await send("two");
    expect(given.map((g) => g.body)).toEqual(["one"]);
    await given[0].answer(NO_SIGNAL);
    await settle();
    expect(given.map((g) => g.body)).toEqual(["one", "two"]);
  });

  it("carries the message it answers, and lets go of it", async () => {
    put(msg(1));
    await open();
    await hold("words 1.");
    await tap("Reply");
    await send("yes");
    expect(given[0].reply).toBe("m1");
    expect(host.textContent).not.toContain("Replying to");
  });

  it("cannot be held while it is only on this phone", async () => {
    await open();
    await send("hello");
    await hold("hello");
    expect(button("Reply")).toBeUndefined();
    given[0].land();
    await given[0].answer();
    await hold("hello");
    expect(button("Reply")).toBeTruthy();
  });

  it("Hey, in an empty chat, is drawn at once too", async () => {
    await open();
    await tap("Hey");
    expect(given.map((g) => g.body)).toEqual(["Hey"]);
    expect(host.textContent).toContain("Sending…");
  });
});

describe("a text that did not go", () => {
  it("stays, says so, and is not sent again by itself", async () => {
    await open();
    await send("hello");
    await given[0].answer(NO_SIGNAL);
    expect(count("hello")).toBe(1);
    expect(button(RETRY)).toBeTruthy();
    expect(host.textContent).not.toMatch(/Network|Couldn't send/);
    await later();
    await act(async () => live.joined());
    await settle(120_000);
    expect(given).toHaveLength(1);
  });

  it("goes when tapped, as the same bubble", async () => {
    await open();
    await send("hello");
    const drawn = host.querySelector("article");
    await given[0].answer(NO_SIGNAL);
    await tap(RETRY);
    expect(given).toHaveLength(2);
    expect(button(RETRY)).toBeUndefined();
    given[1].land();
    await given[1].answer();
    expect(count("hello")).toBe(1);
    expect(host.querySelector("article")).toBe(drawn);
  });

  it("that had arrived after all is found, not sent twice", async () => {
    await open();
    await send("hello");
    given[0].land();
    await given[0].answer(NO_SIGNAL);
    await tap(RETRY);
    expect(given).toHaveLength(1);
    expect(count("hello")).toBe(1);
    expect(button(RETRY)).toBeUndefined();
  });

  it("is not tried while nobody can say whether it arrived", async () => {
    await open();
    await send("hello");
    await given[0].answer(NO_SIGNAL);
    server.fails = true;
    await tap(RETRY);
    expect(given).toHaveLength(1);
    expect(button(RETRY)).toBeTruthy();
  });

  it("is not left as Sending when the look for it is never answered", async () => {
    await open();
    await send("hello");
    await given[0].answer(NO_SIGNAL);
    server.slow = new Promise(() => {});
    await tap(RETRY);
    expect(button(RETRY)).toBeUndefined();
    await settle(SEND_LIMIT_MS);
    expect(button(RETRY)).toBeTruthy();
    // And the next look is not kept waiting for that one.
    server.slow = null;
    await tap(RETRY);
    expect(given).toHaveLength(2);
  });

  it("refused by the server, says the plain words as well", async () => {
    await open();
    await send("hello");
    await given[0].answer({ data: null, error: { message: "blocked", code: "P0001" } });
    expect(host.textContent).toContain("Couldn't send. Try again.");
    expect(host.textContent).not.toContain("blocked");
    expect(count("hello")).toBe(1);
  });

  it("is given up on in the end, and not left as Sending", async () => {
    await open();
    let signal: AbortSignal | undefined;
    server.rpc = () =>
      Object.assign(Promise.resolve(NO_SIGNAL), {
        abortSignal: (s: AbortSignal) => ((signal = s), new Promise((done) => s.addEventListener("abort", () => done(NO_SIGNAL)))),
      }) as never;
    await send("hello");
    await settle(SEND_LIMIT_MS - 1);
    expect(signal?.aborted).toBe(false);
    expect(host.textContent).toContain("Sending…");
    await settle(1);
    expect(button(RETRY)).toBeTruthy();
  });
});

describe("leaving with a text that did not go", () => {
  const reopen = async () => {
    await leave();
    restart();
    await open();
  };

  it("puts its words back in the box", async () => {
    await open();
    await send("hello");
    await given[0].answer(NO_SIGNAL);
    await reopen();
    expect(box().value).toBe("hello");
  });

  it("but not over something newer", async () => {
    await open();
    await send("hello");
    await given[0].answer(NO_SIGNAL);
    await write("something else");
    await reopen();
    expect(box().value).toBe("something else");
  });

  it("also when it fails after you left", async () => {
    await open();
    await send("hello");
    await settle(1000);
    await leave();
    expect(drafted()).toBeUndefined();
    await given[0].answer(NO_SIGNAL);
    await settle(1000);
    expect(drafted()).toBe("hello");
    restart();
    await open();
    expect(box().value).toBe("hello");
  });

  it("and keeps nothing once it has gone", async () => {
    await open();
    await send("hello");
    await given[0].answer(NO_SIGNAL);
    await tap(RETRY);
    given[1].land();
    await given[1].answer();
    await reopen();
    expect(box().value).toBe("");
    expect(count("hello")).toBe(1);
  });

  it("writes nothing of a locked chat to the phone", async () => {
    Object.assign(door, { level: "locked", shut: false });
    await open();
    await send("a secret");
    await given[0].answer(NO_SIGNAL);
    await send("another");
    await leave();
    await settle(1000);
    await given[1].answer(NO_SIGNAL);
    await settle(1000);
    expect(disk.files).toEqual({});
    restart();
    await open();
  });
});

describe("a locked chat shut with texts still unsent", () => {
  it("draws none of them, and has them again after the PIN", async () => {
    Object.assign(door, { level: "locked", shut: false });
    put(msg(1, { sender_id: "me", body: "ok" }));
    await open();
    await send("ok");
    await given[0].answer(NO_SIGNAL);
    await send("on its way");
    await act(async () => vaultLocks());
    expect(host.textContent).not.toMatch(/ok|on its way/);
    given[1].land();
    await given[1].answer();
    await tap("PIN");
    expect(count("on its way")).toBe(1);
    expect(host.textContent).not.toContain("Sending…");
    // The old "ok" is not taken for the one that failed.
    expect(count("ok")).toBe(2);
    expect(button(RETRY)).toBeTruthy();
  });
});

describe("a text that fails while its locked chat is shut", () => {
  it("says so once the PIN is in", async () => {
    Object.assign(door, { level: "locked", shut: false });
    await open();
    await send("hello");
    await act(async () => vaultLocks());
    await given[0].answer(NO_SIGNAL);
    await tap("PIN");
    expect(count("hello")).toBe(1);
    expect(button(RETRY)).toBeTruthy();
  });
});

describe("whose row is it", () => {
  const mine = (key: string, body: string, list: ChatMessage[] = [], after = "2026-12-25T10:00:00Z") =>
    standIn({ key, conversationId: "c1", me: "me", body, replyToId: null, now: "2026-12-25T10:05:00Z", shown: list, after });
  const row = (id: string, body: string, at = "2026-12-25T10:06:00Z") => msg(1, { id, sender_id: "me", body, created_at: at });

  it("the answer whose bubble went to its twin takes the twin's", () => {
    const list = [{ ...mine("a", "ok"), _status: "failed" as const }, mine("b", "ok")];
    const one = settleRows(list, [row("r1", "ok")], "me");
    const both = settleSent(one, "b", row("r2", "ok", "2026-12-25T10:07:00Z"), "me");
    expect(both.map((m) => m.id)).toEqual(["r1", "r2"]);
    expect(both.every((m) => m._status === undefined)).toBe(true);
  });

  it("a row that comes while one is on its way is that one's, not the one that failed", () => {
    const list = [{ ...mine("a", "ok"), _status: "failed" as const }, mine("b", "ok")];
    const next = settleRows(list, [row("r1", "ok")], "me");
    expect(next.map((m) => [m._key, m._status])).toEqual([["b", undefined], ["a", "failed"]]);
  });

  it("an answer whose row is already there under its twin leaves one of it", () => {
    const list = settleRows([mine("a", "ok"), mine("b", "ok")], [row("r2", "ok")], "me");
    const answered = settleSent(list, "b", row("r2", "ok"), "me");
    expect(answered.map((m) => m.id)).toEqual(["r2"]);
    expect(settleSent(answered, "a", row("r1", "ok", "2026-12-25T10:05:30Z"), "me").map((m) => m.id)).toEqual(["r1", "r2"]);
  });

  it("someone else saying the same is their message", () => {
    expect(settleRows([mine("a", "ok")], [{ ...row("r1", "ok"), sender_id: "ana" }], "me")).toHaveLength(2);
  });

  it("the same words answering something else are another message", () => {
    expect(settleRows([mine("a", "ok")], [{ ...row("r1", "ok"), reply_to_id: "m1" }], "me")).toHaveLength(2);
  });

  it("read before it was written, a row is not it", () => {
    expect(withUnsent([row("old", "ok", "2026-12-25T09:00:00Z")], [mine("a", "ok")], "me").map((m) => m.id)).toEqual(["old", "a"]);
  });

  it("only what failed, and only into an empty box", () => {
    const failed = { ...mine("a", "one"), _status: "failed" as const };
    expect(wordsToKeep("", [failed, mine("b", "two"), { ...failed, body: "three" }])).toBe("one\nthree");
    expect(wordsToKeep("typed", [failed])).toBe("typed");
  });

  it("a phone whose clock is behind still puts it last", () => {
    expect(mine("a", "ok", [row("r1", "x", "2027-01-01T00:00:00Z")]).created_at).toBe("2027-01-01T00:00:00Z");
  });
});
