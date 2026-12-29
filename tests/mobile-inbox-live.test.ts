// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as load from "../apps/mobile/src/messages/load";
import { NEWS_MS, chatStream, createChatStream, keepChatStream } from "../apps/mobile/src/messages/stream";
import * as inboxView from "../apps/mobile/src/messages/inbox-view";
import * as bar from "../apps/mobile/src/nav/bar";
import * as hold from "../apps/mobile/src/nav/hold";
import * as toasts from "../apps/mobile/src/ui/toast";
import * as api from "../apps/mobile/src/vault/api";
import * as levelNews from "../apps/mobile/src/vault/level-news";
import { channels, phoneScreen, reactNative } from "./helpers/phone-surface";

/**
 * Messages and its badge on the phone change by themselves. Before 25 Dec
 * 2026 a friend wrote and nothing moved until you changed tab.
 *
 * The real screens, over the real stream; what a list read answers is here.
 */
type Chat = { id: string; name: string; level: string; unread: number };
const server = { chats: [] as Chat[], unread: 0 as number | null, fails: false, slow: null as Promise<void> | null, reads: [] as string[], rpcs: [] as string[] };
const chat = (id: string, name: string, over: Partial<Chat> = {}): Chat => ({ id, name, level: "normal", unread: 0, ...over });

let live = channels();
const supabase = {
  auth: {
    getUser: async () => ({ data: { user: { id: "me" } } }),
    getSession: async () => ({ data: { session: { user: { id: "me" } } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
  rpc: async (fn: string, args?: Record<string, string>) => {
    server.rpcs.push(fn);
    if (fn === "my_chat_levels") return { data: server.chats.map((c) => ({ conversation_id: c.id, level: c.level })), error: null };
    if (fn === "unread_dm_count" && server.slow) {
      const was = server.unread;
      await server.slow;
      return { data: was, error: null };
    }
    if (fn === "unread_dm_count") return server.unread === null ? { data: null, error: { message: "no signal" } } : { data: server.unread, error: null };
    if (fn === "set_chat_level") server.chats = server.chats.map((c) => (c.id === args!.p_conversation_id ? { ...c, level: args!.p_level } : c));
    return { data: null, error: null };
  },
};
/** The list as it was when asked, however long the answer takes. */
const loadInbox = async (client: never, _user: string, level = "normal") => {
  server.reads.push(level);
  const slow = server.slow;
  if (server.fails) throw new Error("conversations: TypeError: Network request failed");
  const rows = server.chats
    .filter((c) => c.level === level)
    .map((c) => ({ id: c.id, type: "direct", title: c.name, last_message_at: null, other: null, lastBody: null, lastKind: null, lastAt: null, lastSenderId: null, lastMine: false, lastSenderName: null, unread: c.unread, isRequest: false, muted: false, pinned: false }));
  await slow;
  void client;
  return rows;
};

const rn = reactNative();
/** The screen in front, or behind another. */
const focus = { on: true, run: new Set<() => void>() };
let lockVault: () => void = () => {};
let pulled: () => Promise<void> = async () => {};
const nothing = () => {};
const pushed: unknown[] = [];
const stubs = {
  "react-native": { ...rn.module, Animated: { View: ({ children }: { children?: never }) => createElement("div", null, children) } },
  "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
  "expo-router": {
    router: { push: (to: unknown) => void pushed.push(to), replace: nothing },
    useFocusEffect: (fn: () => (() => void) | void) =>
      useEffect(() => {
        let stop: (() => void) | void;
        const run = () => {
          stop?.();
          stop = focus.on ? fn() : undefined;
        };
        run();
        focus.run.add(run);
        return () => {
          focus.run.delete(run);
          stop?.();
        };
      }, [fn]),
  },
  "react-native-svg": { default: () => null, Path: () => null },
  "expo-haptics": { impactAsync: nothing, selectionAsync: nothing, ImpactFeedbackStyle: {} },
  "@/supabase": { supabase },
  "@/auth/who": { signedIn: (r: { data: { user: unknown } }) => r.data.user },
  "@/messages/load": { ...load, loadInbox },
  "@/messages/inbox-view": inboxView,
  "@/messages/stream": { chatStream },
  "@/vault/api": api,
  "@/vault/level-news": levelNews,
  "@/vault/session": { askVault: async () => true, vaultLock: { subscribe: (fn: () => void) => ((lockVault = fn), nothing) } },
  "@/vault/LockedRow": { useLockedRow: () => ({ shown: false, show: nothing, hide: nothing }), LockedRow: () => null },
  "@/vault/VaultHint": { useVaultHint: () => ({ hint: null, hidden: async () => {} }) },
  "@/vault/VaultGate": { VaultGate: () => createElement("button", { "aria-label": "PIN" }) },
  "@/vault/MenuRow": { MenuRow: ({ label, onPress }: { label: string; onPress: () => void }) => createElement("button", { onClick: onPress }, label) },
  "@/library/Sheet": { Sheet: ({ open, title, children }: { open: boolean; title: string; children: never }) => (open ? createElement("dialog", null, title, children) : null) },
  "@/ui/PullToRefresh": { usePullToRefresh: (fn: () => Promise<void>) => ((pulled = fn), { panHandlers: {}, track: nothing, indicator: null }) },
  "@/ui/toast": toasts,
  "@/settings/notice": { useNotice: () => [null, nothing] },
  "@/spotlight/strip": { readOpen: async () => false, writeOpen: async () => {} },
  "@/spotlight/useMyUpdate": { useMyUpdate: () => ({}) },
  "@/theme": { base: {}, palette: {}, family: {}, type: {}, radius: {} },
  "@/nav/hold": hold,
  "@/nav/bar": bar,
  "@/motion/Slide": { useGlide: () => ({ interpolate: () => 0 }) },
  "@/phosphor-paths": { PHOSPHOR_PATHS: new Proxy({}, { get: () => ({ regular: [], fill: [], bold: [] }) }) },
  "@/cosmetics/DisplayName": { DisplayName: ({ name }: { name: string }) => name },
  "@/accounts/saved": { keepSession: async () => {} },
};
const { Inbox } = phoneScreen("apps/mobile/app/(tabs)/messages.tsx", [], stubs) as unknown as { Inbox: (p: { level: string }) => null };
const { BottomBar } = phoneScreen("apps/mobile/src/nav/BottomBar.tsx", ["nav/hold-items"], stubs) as unknown as { BottomBar: (p: Record<string, unknown>) => null };

let host: HTMLDivElement;
let root: Root;
let stream: ReturnType<typeof chatStream.start>;
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const inbox = async (level = "normal") => {
  await act(async () => root.render(createElement(Inbox, { level })));
  await settle();
};
const tabs = ["home", "messages", "shots", "profile"];
const barAt = async (tab: string) => {
  await act(async () => root.render(createElement(BottomBar, { state: { index: tabs.indexOf(tab), routes: tabs.map((name) => ({ name, key: name })) }, insets: { bottom: 0 } })));
  await settle();
};
const front = async (on: boolean) => {
  focus.on = on;
  await act(async () => focus.run.forEach((fn) => fn()));
  await settle();
};
const news = async (event: string, table: string) => {
  await act(async () => live.say(event, table));
  await settle(NEWS_MS);
};
const message = () => news("INSERT", "messages");
const press = async (text: string, how: "click" | "contextmenu" = "click") => {
  const b = [...host.querySelectorAll("button")].find((x) => x.textContent === text || x.getAttribute("aria-label") === text)!;
  await act(async () => void b.dispatchEvent(new MouseEvent(how, { bubbles: true })));
  await settle();
};
const names = () => ["Ana", "Ben", "Cal"].filter((n) => host.textContent!.includes(n));
const badge = () => host.querySelector('[aria-label$="unread conversation"], [aria-label$="unread conversations"]')?.textContent ?? null;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  Object.assign(server, { chats: [chat("a", "Ana"), chat("b", "Ben")], unread: 0, fails: false, slow: null, reads: [], rpcs: [] });
  focus.on = true;
  pushed.length = 0;
  live = channels();
  stream = chatStream.start(live.client as never, "me");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  stream.stop();
  hold.holdMenu.set(null);
  toasts.clearToast();
  vi.useRealTimers();
});

describe("the inbox", () => {
  it("is read once when it opens", async () => {
    await inbox();
    expect(names()).toEqual(["Ana", "Ben"]);
    expect(server.reads).toEqual(["normal"]);
  });

  it("shows a new chat by itself, with one read for a burst", async () => {
    await inbox();
    server.chats.push(chat("c", "Cal"));
    for (let i = 0; i < 5; i++) await act(async () => live.say("INSERT", "messages"));
    await settle(NEWS_MS);
    expect(names()).toEqual(["Ana", "Ben", "Cal"]);
    expect(server.reads).toHaveLength(2);
  });

  it("asks nothing while another screen is in front, and reads when it is back", async () => {
    await inbox();
    await front(false);
    await message();
    expect(server.reads).toHaveLength(1);
    await front(true);
    expect(server.reads).toHaveLength(2);
  });

  it("with no chats, offers people to write to", async () => {
    server.chats = [];
    await inbox();
    expect(host.textContent).toContain("No DMs yet");
    await press("Find people");
    expect(pushed).toEqual(["/people"]);
  });

  it("keeps its chats when a refresh fails, and says so in plain words", async () => {
    await inbox();
    server.fails = true;
    await act(async () => void pulled());
    await settle();
    expect(names()).toEqual(["Ana", "Ben"]);
    expect(toasts.currentToast()?.text).toBe("Couldn't refresh your chats.");
    expect(host.textContent).not.toMatch(/Could not load|Network/);
  });

  it("that never had any shows its error page, and Try again", async () => {
    server.fails = true;
    await inbox();
    expect(host.textContent).toContain("Could not load your messages");
    expect(toasts.currentToast()).toBeNull();
    server.fails = false;
    await press("Try again");
    expect(names()).toEqual(["Ana", "Ben"]);
  });

  it("a slow answer does not undo a later one", async () => {
    await inbox();
    let go = () => {};
    server.slow = new Promise((r) => (go = r));
    await message();
    server.slow = null;
    server.chats.push(chat("c", "Cal"));
    await message();
    expect(names()).toEqual(["Ana", "Ben", "Cal"]);
    await act(async () => go());
    await settle();
    expect(names()).toEqual(["Ana", "Ben", "Cal"]);
  });

  it("lets go of a chat locked elsewhere in the app at once, though nothing can be read", async () => {
    await inbox();
    await press("Ben", "contextmenu");
    expect(host.querySelector("dialog")).toBeTruthy();
    await front(false);
    server.fails = true;
    await act(async () => void (await api.setChatLevel(supabase as never, "b", "locked")));
    expect(names()).toEqual(["Ana"]);
    expect(host.querySelector("dialog")).toBeNull();
  });

  it("nor does an answer from before it was locked bring it back", async () => {
    await inbox();
    let go = () => {};
    server.slow = new Promise((r) => (go = r));
    await act(async () => void pulled());
    await act(async () => void (await api.setChatLevel(supabase as never, "b", "locked")));
    await act(async () => go());
    await settle();
    expect(names()).toEqual(["Ana"]);
  });
});

describe.each(["locked", "hidden"])("the %s list", (level) => {
  beforeEach(() => void (server.chats = [chat("a", "Ana", { level })]));

  it("is not read again as messages come", async () => {
    await inbox(level);
    expect(names()).toEqual(["Ana"]);
    const before = server.reads.length;
    await message();
    expect(server.reads).toHaveLength(before);
  });

  it("a failed refresh shows the error page, not the names", async () => {
    await inbox(level);
    server.fails = true;
    await act(async () => void pulled());
    await settle();
    expect(names()).toEqual([]);
    expect(host.textContent).toContain("Could not load your messages");
    expect(toasts.currentToast()).toBeNull();
  });

  it("an answer on its way when the vault locks does not open it again", async () => {
    await inbox(level);
    let go = () => {};
    server.slow = new Promise((r) => (go = r));
    await act(async () => void pulled());
    await act(async () => lockVault());
    await act(async () => go());
    await settle();
    expect(names()).toEqual([]);
    expect(host.querySelector('[aria-label="PIN"]')).toBeTruthy();
  });
});

describe("the badge", () => {
  it("counts a message as it comes", async () => {
    await barAt("home");
    expect(badge()).toBeNull();
    server.unread = 2;
    await message();
    expect(badge()).toBe("2");
  });

  it("goes down when a chat is read on another device", async () => {
    server.unread = 1;
    await barAt("home");
    expect(badge()).toBe("1");
    server.unread = 0;
    await news("UPDATE", "conversation_members");
    expect(badge()).toBeNull();
  });

  it("stays as it was when the count cannot be asked", async () => {
    server.unread = 3;
    await barAt("home");
    server.unread = null;
    await message();
    expect(badge()).toBe("3");
  });

  it("is the later count when two answers cross", async () => {
    await barAt("home");
    let go = () => {};
    server.slow = new Promise((r) => (go = r));
    server.unread = 1;
    await message();
    server.slow = null;
    server.unread = 2;
    await message();
    await act(async () => go());
    await settle();
    expect(badge()).toBe("2");
  });

  it("is not asked for on Messages, which shows none", async () => {
    await barAt("messages");
    await message();
    expect(server.rpcs).not.toContain("unread_dm_count");
  });
});

describe("the hold menu's recent chats", () => {
  const held = async () => {
    hold.holdMenu.set(null);
    await press("Messages", "contextmenu");
    return hold.holdMenu.get()?.items.map((i) => i.label) ?? [];
  };

  it("lose a chat the moment you lock it, though nothing can be read, and have it back unlocked", async () => {
    await barAt("home");
    expect(await held()).toEqual(["Ana", "Ben"]);
    server.fails = true;
    await act(async () => void (await api.setChatLevel(supabase as never, "b", "locked")));
    await settle();
    expect(await held()).toEqual(["Ana"]);
    server.fails = false;
    await act(async () => void (await api.setChatLevel(supabase as never, "b", "normal")));
    await settle();
    expect(await held()).toEqual(["Ana", "Ben"]);
  });

  it("and one hidden on another device, without reading the list again", async () => {
    await barAt("home");
    const before = server.reads.length;
    server.chats[1].level = "hidden";
    await news("UPDATE", "conversation_members");
    expect(await held()).toEqual(["Ana"]);
    expect(server.reads).toHaveLength(before);
  });
});

describe("the one channel", () => {
  function app() {
    let say: (event: string, session: { user: { id: string } } | null) => void = () => {};
    let off = false;
    let wake = () => {};
    const made = channels();
    const heard: unknown[] = [];
    const own = createChatStream();
    own.on((n) => void heard.push(n));
    const client = { ...made.client, auth: { onAuthStateChange: (fn: typeof say) => ((say = fn), { data: { subscription: { unsubscribe: () => void (off = true) } } }) } };
    const stop = keepChatStream(client as never, (fn) => ((wake = fn), nothing), own);
    const now = async (event: string, id: string | null) => {
      say(event, id ? { user: { id } } : null);
      await vi.advanceTimersByTimeAsync(0);
    };
    return { made, heard, stop, now, wake: () => wake(), off: () => off };
  }

  it("serves the list and the badge alike", async () => {
    await inbox();
    expect(live.open()).toHaveLength(1);
    await barAt("home");
    expect(live.open()).toHaveLength(1);
    expect(live.all[0].on.map((l) => [l.table, l.event, l.filter])).toEqual([
      ["messages", "INSERT", undefined],
      ["conversation_members", "UPDATE", "user_id=eq.me"],
    ]);
  });

  it("is open while someone is signed in, and is the new account's after a switch", async () => {
    const a = app();
    expect(a.made.all).toHaveLength(0);
    await a.now("INITIAL_SESSION", "one");
    await a.now("TOKEN_REFRESHED", "one");
    expect(a.made.all).toHaveLength(1);
    await a.now("SIGNED_IN", "two");
    expect(a.made.open()).toHaveLength(1);
    expect(a.made.open()[0]).toContain(":two:");
    await a.now("SIGNED_OUT", null);
    expect(a.made.open()).toEqual([]);
    a.stop();
    expect(a.off()).toBe(true);
  });

  it("says nothing of an account that has just left", async () => {
    const a = app();
    await a.now("SIGNED_IN", "one");
    a.made.say("INSERT", "messages");
    await a.now("SIGNED_OUT", null);
    await vi.advanceTimersByTimeAsync(NEWS_MS);
    expect(a.heard).toEqual([]);
    a.stop();
  });

  it("speaks after a gap and on coming back, but not on first joining", async () => {
    const a = app();
    await a.now("SIGNED_IN", "one");
    a.made.joined();
    await vi.advanceTimersByTimeAsync(NEWS_MS);
    expect(a.heard).toEqual([]);
    a.made.joined();
    await vi.advanceTimersByTimeAsync(NEWS_MS);
    a.wake();
    await vi.advanceTimersByTimeAsync(NEWS_MS);
    expect(a.heard).toEqual([{ chats: true }, { chats: true }]);
    a.stop();
  });

  it("is kept by the running app", () => {
    const layout = readFileSync("apps/mobile/app/_layout.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(layout).toMatch(/export default function RootLayout\(\)[\s\S]*useChatStream\(\);/);
    expect(layout).toMatch(/keepChatStream\(supabase as never, onWake, chatStream\)/);
  });
});
