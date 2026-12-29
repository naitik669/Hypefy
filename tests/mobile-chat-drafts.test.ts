// @vitest-environment jsdom
import { act } from "react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRAFTS_FILE, MAX_DRAFT, SAVE_AFTER_MS, createDrafts, keepDraftRules } from "../apps/mobile/src/messages/drafts";
import { chatDoor, setChatLevel } from "../apps/mobile/src/vault/api";
import { onLevels } from "../apps/mobile/src/vault/level-news";
import { account, begin, box, disk, door, end, enter, hold, later, leave, msg, open, put, restart, rn, server, settle, tap, vaultLocks, write } from "./helpers/phone-chat";

/**
 * What was typed in a chat on the phone and not sent is still there when you
 * come back. Before 25 Dec 2026 leaving the chat threw it away.
 */
const saved = () => JSON.parse(disk.files[DRAFTS_FILE] ?? "{}") as Record<string, Record<string, string>>;
const reopen = async () => {
  await leave();
  restart();
  await open();
};

describe("the chat's box", () => {
  beforeEach(begin);
  afterEach(end);

  it("has your words again after leaving, and after the app was closed", async () => {
    await open();
    await write("see you at");
    await reopen();
    expect(box().value).toBe("see you at");
  });

  it("is saved while the chat is still open", async () => {
    await open();
    await write("see you at");
    await settle(SAVE_AFTER_MS);
    expect(saved()).toEqual({ me: { c1: "see you at" } });
  });

  it("emptied, leaves no draft", async () => {
    await open();
    await write("see you at");
    await settle(SAVE_AFTER_MS);
    await write("  ");
    await reopen();
    expect(box().value).toBe("");
    expect(saved()).toEqual({});
  });

  it("sent, leaves no draft", async () => {
    await open();
    await write("see you at");
    await settle(SAVE_AFTER_MS);
    server.rpc = async () => ({ data: msg(9, { sender_id: "me", body: "see you at" }), error: null });
    await enter();
    await reopen();
    expect(box().value).toBe("");
    expect(saved()).toEqual({});
  });

  it("holding an edit, saves none of it, and gives your own words back after", async () => {
    vi.setSystemTime(new Date(msg(1).created_at));
    put(msg(1, { sender_id: "me" }));
    await open();
    await write("half a thought");
    await hold("words 1.");
    await tap("Edit");
    expect(box().value).toBe("words 1.");
    await write("words 1, better");
    await settle(SAVE_AFTER_MS);
    expect(saved()).toEqual({ me: { c1: "half a thought" } });
    await tap("Cancel edit");
    expect(box().value).toBe("half a thought");
  });

  it("belongs to the account that typed it", async () => {
    await open();
    await write("mine");
    await leave();
    restart();
    account.id = "other";
    await open();
    expect(box().value).toBe("");
    await write("theirs");
    await leave();
    restart();
    account.id = "me";
    await open();
    expect(box().value).toBe("mine");
    expect(saved()).toEqual({ me: { c1: "mine" }, other: { c1: "theirs" } });
  });

  it("in a locked chat is never written to the phone", async () => {
    Object.assign(door, { level: "locked", shut: false });
    await open();
    await write("a secret");
    await act(async () => vaultLocks());
    await leave();
    await settle(SAVE_AFTER_MS);
    expect(disk.files).toEqual({});
    restart();
    await open();
  });
});

describe("a chat locked while it is open", () => {
  beforeEach(begin);
  afterEach(end);

  it("saves nothing typed from then on", async () => {
    await open();
    await later();
    Object.assign(door, { level: "locked", shut: false });
    await act(async () => rn.state("active"));
    await settle();
    await write("a secret");
    await settle(SAVE_AFTER_MS);
    expect(disk.files).toEqual({});
  });
});

describe("the running app", () => {
  // The root layout needs the native modules, so its wiring is read as text.
  it("keeps the drafts to their rules, and saves them when it is left", () => {
    const layout = readFileSync("apps/mobile/app/_layout.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(layout).toMatch(/export default function RootLayout\(\)[\s\S]*useDraftRules\(\);/);
    expect(layout).toMatch(/keepDraftRules\(supabase\.auth, onLevels, drafts\)/);
    expect(layout).toMatch(/state === "background"\) void drafts\.flush\(\)/);
  });
});

describe("the drafts file", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function phone(first?: string) {
    const files: Record<string, string> = first === undefined ? {} : { [DRAFTS_FILE]: first };
    const fs = { read: async (n: string) => files[n] ?? null, write: vi.fn(async (n: string, t: string) => void (files[n] = t)) };
    let say: (event: string, session: { user: { id: string } } | null) => void = () => {};
    const auth = { onAuthStateChange: (fn: typeof say) => ((say = fn), { data: { subscription: { unsubscribe() {} } } }) };
    const kept = createDrafts(fs);
    const stop = keepDraftRules(auth, onLevels, kept);
    return { files, fs, kept, stop, say: (event: string, id: string | null) => say(event, id ? { user: { id } } : null), now: () => JSON.parse(files[DRAFTS_FILE] ?? "{}") };
  }
  const client = (levels: { conversation_id: string; level: string }[]) =>
    ({ rpc: async (fn: string) => ({ data: fn === "my_chat_levels" ? levels : null, error: null }) }) as never;

  it("is cleared of the account that signs out, and no other", async () => {
    const p = phone(JSON.stringify({ a: { c1: "one" }, b: { c1: "two" } }));
    p.say("INITIAL_SESSION", "a");
    p.say("SIGNED_OUT", null);
    // The chat screen, still closing, writes once more.
    await p.kept.write("a", "c1", "one");
    await p.kept.flush();
    expect(p.now()).toEqual({ b: { c1: "two" } });
    p.say("SIGNED_IN", "a");
    await p.kept.write("a", "c1", "again");
    expect(await p.kept.read("a", "c1")).toBe("again");
    p.stop();
  });

  it("switching account clears nothing", async () => {
    const p = phone(JSON.stringify({ a: { c1: "one" } }));
    p.say("INITIAL_SESSION", "a");
    p.say("SIGNED_IN", "b");
    p.say("SIGNED_OUT", null);
    await p.kept.flush();
    expect(await p.kept.read("a", "c1")).toBe("one");
    p.stop();
  });

  it.each(["locked", "hidden"] as const)("a chat you make %s loses its draft at once, and gets no other", async (level) => {
    const p = phone(JSON.stringify({ a: { c1: "one", c2: "two" } }));
    p.say("INITIAL_SESSION", "a");
    await setChatLevel(client([]), "c1", level);
    await vi.advanceTimersByTimeAsync(0);
    expect(p.now()).toEqual({ a: { c2: "two" } });
    await p.kept.write("a", "c1", "more");
    await p.kept.swap("a", "c1", "", "more");
    expect(await p.kept.read("a", "c1")).toBe("");
    await setChatLevel(client([]), "c1", "normal");
    await p.kept.write("a", "c1", "more");
    expect(await p.kept.read("a", "c1")).toBe("more");
    p.stop();
  });

  it("a chat locked on another device loses its draft when the server says so", async () => {
    const p = phone(JSON.stringify({ a: { c1: "one", c2: "two" } }));
    p.say("INITIAL_SESSION", "a");
    await chatDoor(client([{ conversation_id: "c1", level: "locked" }]), "c2");
    await vi.advanceTimersByTimeAsync(0);
    expect(p.now()).toEqual({ a: { c2: "two" } });
    p.stop();
  });

  it("is written once after the typing stops, no longer than a message may be", async () => {
    const p = phone();
    for (const text of ["h", "he", "x".repeat(MAX_DRAFT + 5)]) await p.kept.write("a", "c1", text);
    expect(p.fs.write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    expect(p.fs.write).toHaveBeenCalledTimes(1);
    expect(p.now().a.c1).toHaveLength(MAX_DRAFT);
    p.stop();
  });

  it("half written, or refused by the phone, still opens", async () => {
    for (const bad of ["{\"a\":", "null", "[1]", "{\"a\":{\"c1\":5}}"]) {
      const p = phone(bad);
      expect(await p.kept.read("a", "c1")).toBe("");
      p.stop();
    }
    const refused = createDrafts({ read: async () => Promise.reject(new Error("no")), write: async () => Promise.reject(new Error("full")) });
    await refused.write("a", "c1", "still here");
    await refused.flush();
    expect(await refused.read("a", "c1")).toBe("still here");
  });

  it("keeps words handed back only where nothing newer was typed", async () => {
    const p = phone();
    await p.kept.swap("a", "c1", "", "failed words");
    expect(await p.kept.read("a", "c1")).toBe("failed words");
    await p.kept.swap("a", "c1", "failed words", "failed words\nand more");
    expect(await p.kept.read("a", "c1")).toBe("failed words\nand more");
    await p.kept.swap("a", "c1", "", "older");
    expect(await p.kept.read("a", "c1")).toBe("failed words\nand more");
    p.stop();
  });
});
