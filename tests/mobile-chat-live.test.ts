// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THREAD_PAGE, loadNewer, type ChatMessage } from "../apps/mobile/src/messages/load";
import { oneAtATime } from "../apps/mobile/src/messages/outgoing";
import { channels, phoneScreen, reactNative } from "./helpers/phone-screen";

/**
 * An open chat on the phone reads what it missed: after the channel dropped,
 * and after the app was in the back. Before 25 Dec 2026 it listened and never
 * looked back, so a message sent while the phone slept was not there until
 * the chat was closed and opened again.
 *
 * The real screen, run whole, over a server kept in memory.
 */
const rn = reactNative();
let live = channels();

type Row = Partial<ChatMessage> & { id: string };
const server = { rows: [] as ChatMessage[], asked: [] as string[], fails: false, slow: null as Promise<void> | null };
const door = { level: "normal", shut: false, asked: 0 };
let vaultLocks: () => void = () => {};

const at = (n: number) => `2026-12-25T10:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}.000000+00:00`;
const msg = (n: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `m${n}`, conversation_id: "c1", sender_id: "ana", body: `words ${n}.`, kind: "text", created_at: at(n),
  is_unsent: false, removed_at: null, metadata: null, reply_to_id: null, ...over,
});
const put = (...rows: Row[]) => void server.rows.push(...(rows as ChatMessage[]));

function table(name: string) {
  const f: { gte?: string; lt?: string; ids?: string[]; asc?: boolean; limit?: number } = {};
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    in: (_c: string, ids: string[]) => ((f.ids = ids), q),
    gte: (_c: string, v: string) => ((f.gte = v), q),
    lt: (_c: string, v: string) => ((f.lt = v), q),
    order: (_c: string, o: { ascending: boolean }) => ((f.asc = o.ascending), q),
    limit: (n: number) => ((f.limit = n), q),
    then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
      (async () => {
        server.asked.push(name === "messages" ? `messages${f.gte ? ` from ${f.gte}` : ""}` : `${name} ${f.ids?.join(",")}`);
        if (server.fails) return { data: null, error: { message: "no signal" } };
        if (name !== "messages") return { data: [], error: null };
        const found = server.rows
          .filter((r) => (!f.gte || r.created_at >= f.gte) && (!f.lt || r.created_at < f.lt))
          .sort((a, b) => (a.created_at < b.created_at ? -1 : 1) * (f.asc ? 1 : -1))
          .slice(0, f.limit);
        await server.slow;
        return { data: found, error: null };
      })().then(ok, bad),
  };
  return q;
}
const rpcs: string[] = [];
const supabase = {
  auth: { getUser: async () => ({ data: { user: { id: "me" } }, error: null }) },
  from: table,
  rpc: async (fn: string) => (rpcs.push(fn), { data: null, error: null }),
  channel: (n: string) => live.client.channel(n),
  removeChannel: (c: never) => live.client.removeChannel(c),
};
const header = {
  title: "Ana", other: null, wearer: null, isGroup: false, memberCount: 2, members: {}, readers: [],
  lastSeenAt: null, muted: false, themeId: null, bubbleStyles: {},
};
const load = await import("../apps/mobile/src/messages/load");
const { default: Thread } = phoneScreen("apps/mobile/app/messages/[id].tsx", ["messages/outgoing", "messages/thread", "messages/media", "messages/cards", "messages/bubbles", "messages/dm-stickers"], {
  "react-native": rn.module,
  "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
  "expo-router": { router: { back() {}, push() {}, replace() {} }, useLocalSearchParams: () => ({ id: "c1" }) },
  "lucide-react-native": {},
  "@/supabase": { supabase },
  "@/auth/who": { signedIn: (r: { data: { user: unknown } }) => r.data.user },
  "@/messages/load": { ...load, loadThreadHeader: async () => header },
  "@/vault/session": {
    askDoor: async () => ((door.asked += 1), { level: door.level, shut: door.shut }),
    vaultLock: { subscribe: (fn: () => void) => ((vaultLocks = fn), () => {}) },
  },
  "@/vault/VaultGate": { VaultGate: ({ onOpen }: { onOpen: () => void }) => createElement("button", { "aria-label": "PIN", onClick: onOpen }) },
  "@/settings/notice": { useNotice: () => [null, () => {}] },
  "@/theme": { base: {}, palette: {}, family: {}, type: {} },
}) as { default: () => null };

let host: HTMLDivElement;
let root: Root;
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const open = async () => {
  await act(async () => root.render(createElement(Thread)));
  await settle();
};
/** Long enough after opening that a catch-up asks everything again. */
const later = () => settle(11_000);
const words = () => [...host.querySelectorAll("article")].map((a) => a.textContent!.match(/(words \d+)\./)?.[1]).reverse();

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  Object.assign(server, { rows: [], asked: [], fails: false, slow: null });
  Object.assign(door, { level: "normal", shut: false, asked: 0 });
  rpcs.length = 0;
  live = channels();
  rn.state("active");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("an open chat catches up", () => {
  it("when the channel joins again after a drop", async () => {
    put(msg(1));
    await open();
    await act(async () => live.joined());
    await later();
    put(msg(2), msg(3));
    expect(words()).toEqual(["words 1"]);
    await act(async () => live.joined());
    await settle();
    expect(words()).toEqual(["words 1", "words 2", "words 3"]);
  });

  it("when the app comes back to the front, and not when it leaves", async () => {
    put(msg(1));
    await open();
    await later();
    put(msg(2));
    await act(async () => rn.state("background"));
    await settle();
    expect(words()).toEqual(["words 1"]);
    await act(async () => rn.state("active"));
    await settle();
    expect(words()).toEqual(["words 1", "words 2"]);
    expect(rpcs.filter((r) => r === "mark_conversation_read")).toHaveLength(2);
  });

  it("past one page, each message once", async () => {
    put(msg(1));
    await open();
    await later();
    for (let n = 2; n <= THREAD_PAGE * 2 + 10; n++) put(msg(n));
    await act(async () => live.say("INSERT", "messages", msg(5) as never));
    await act(async () => rn.state("active"));
    await settle();
    expect(words()).toEqual(Array.from({ length: THREAD_PAGE * 2 + 10 }, (_, i) => `words ${i + 1}`));
  });

  it("fills the gap even when something newer came through the channel first", async () => {
    put(msg(1));
    await open();
    await later();
    put(msg(2), msg(3));
    server.fails = true;
    await act(async () => live.joined());
    await settle();
    server.fails = false;
    await act(async () => live.say("INSERT", "messages", msg(3) as never));
    expect(words()).toEqual(["words 1", "words 3"]);
    await act(async () => rn.state("active"));
    await settle();
    expect(words()).toEqual(["words 1", "words 2", "words 3"]);
  });

  it("counts as read only what it read, not what the channel put in meanwhile", async () => {
    put(msg(1));
    await open();
    await later();
    let go = () => {};
    server.slow = new Promise((r) => (go = r));
    await act(async () => rn.state("active"));
    put(msg(2), msg(3));
    await act(async () => live.say("INSERT", "messages", msg(3) as never));
    await act(async () => go());
    await act(async () => rn.state("active"));
    await settle();
    expect(words()).toEqual(["words 1", "words 2", "words 3"]);
  });

  it("with what arrived while the chat was still being read", async () => {
    put(msg(1));
    let go = () => {};
    server.slow = new Promise((r) => (go = r));
    await act(async () => root.render(createElement(Thread)));
    await settle();
    put(msg(2));
    await act(async () => live.say("INSERT", "messages", msg(2) as never));
    await act(async () => go());
    await settle();
    expect(words()).toEqual(["words 1", "words 2"]);
  });

  it("a row the channel repeats is drawn once", async () => {
    put(msg(1));
    await open();
    for (let i = 0; i < 2; i++) await act(async () => live.say("INSERT", "messages", msg(2, { sender_id: "me" }) as never));
    expect(words()).toEqual(["words 1", "words 2"]);
  });

  it("and reads the reactions again, on the server's rows", async () => {
    put(msg(1));
    await open();
    await later();
    server.asked.length = 0;
    await act(async () => rn.state("active"));
    await settle();
    expect(server.asked).toEqual([`messages from ${at(1)}`, "message_reactions m1"]);
  });
});

describe("a chat that is locked stays shut", () => {
  it("a catch-up behind the PIN asks for nothing", async () => {
    Object.assign(door, { level: "locked", shut: false });
    put(msg(1));
    await open();
    await later();
    await act(async () => vaultLocks());
    server.asked.length = 0;
    put(msg(2));
    await act(async () => rn.state("active"));
    await act(async () => live.joined());
    await settle();
    expect(server.asked).toEqual([]);
    expect(host.textContent).not.toMatch(/words/);
    expect(host.querySelector('[aria-label="PIN"]')).toBeTruthy();
  });

  it("locked on another device while this one was away, it shuts instead of showing more", async () => {
    put(msg(1));
    await open();
    await later();
    put(msg(2));
    Object.assign(door, { level: "locked", shut: true });
    await act(async () => rn.state("active"));
    await settle();
    expect(host.textContent).not.toMatch(/words/);
    expect(host.querySelector('[aria-label="PIN"]')).toBeTruthy();
  });

  it("an answer on its way when the vault locks is dropped", async () => {
    Object.assign(door, { level: "locked", shut: false });
    put(msg(1));
    await open();
    await later();
    let go = () => {};
    server.slow = new Promise((r) => (go = r));
    await act(async () => rn.state("active"));
    await act(async () => vaultLocks());
    await act(async () => go());
    await settle();
    expect(host.textContent).not.toMatch(/words/);
  });
});

describe("the channels stay up", () => {
  it("a new message does not take the reactions channel down", async () => {
    put(msg(1));
    await open();
    const before = live.all.length;
    await act(async () => live.say("INSERT", "messages", msg(2) as never));
    await act(async () => live.say("INSERT", "messages", msg(3) as never));
    expect(live.all).toHaveLength(before);
    server.asked.length = 0;
    await act(async () => live.say("INSERT", "message_reactions"));
    await settle();
    // And it still asks about the messages that came since.
    expect(server.asked).toEqual(["message_reactions m1,m2,m3"]);
  });

  it("both close with the screen", async () => {
    await open();
    expect(live.open()).toHaveLength(2);
    await act(async () => root.unmount());
    expect(live.open()).toEqual([]);
    root = createRoot(host);
  });
});

describe("reading what is newer", () => {
  it("does not lose a message that shares its moment with the last of a page", async () => {
    server.rows = Array.from({ length: THREAD_PAGE + 1 }, (_, i) => msg(i, { created_at: at(Math.min(i, THREAD_PAGE - 1)) }));
    expect(await loadNewer({ from: table } as never, "c1", at(0))).toHaveLength(THREAD_PAGE + 1);
  });

  it("a refused read is an error, not nothing new", async () => {
    server.fails = true;
    await expect(loadNewer({ from: table } as never, "c1", at(0))).rejects.toThrow();
  });

  it("asked while running, it runs once more after, and only once", async () => {
    const ends: (() => void)[] = [];
    const run = vi.fn(() => new Promise<number>((r) => ends.push(() => r(ends.length))));
    const ask = oneAtATime<number>();
    const [a, b, c] = [ask(run), ask(run), ask(run)];
    expect(run).toHaveBeenCalledTimes(1);
    ends[0]();
    expect(await a).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    ends[1]();
    expect([await b, await c]).toEqual([2, 2]);
  });
});
