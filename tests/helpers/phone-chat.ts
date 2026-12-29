import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import * as load from "../../apps/mobile/src/messages/load";
import type { ChatMessage } from "../../apps/mobile/src/messages/load";
import { createDrafts } from "../../apps/mobile/src/messages/drafts";
import * as toasts from "../../apps/mobile/src/ui/toast";
import { channels, phoneScreen, reactNative, type } from "./phone-surface";

/**
 * The phone's chat screen, whole, over a server kept in memory: the messages
 * table, the lock's door, the channels and the drafts file are the test's to
 * change. Everything from the screen down to the query is the phone's own.
 */
export const rn = reactNative();
export let live = channels();

type Row = Partial<ChatMessage> & { id: string };
type Answer = { data: unknown; error: unknown };
export const server = { rows: [] as ChatMessage[], asked: [] as string[], fails: false, slow: null as Promise<void> | null,
  /** What a function answers: send_message, say. */
  rpc: (async () => ({ data: null, error: null })) as (fn: string, args?: Record<string, unknown>) => Promise<Answer>,
};
export const door = { level: "normal", shut: false, asked: 0 };
let lockNow: () => void = () => {};
export const vaultLocks = () => lockNow();

export const at = (n: number) => `2026-12-25T10:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}.000000+00:00`;
export const msg = (n: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `m${n}`, conversation_id: "c1", sender_id: "ana", body: `words ${n}.`, kind: "text", created_at: at(n),
  is_unsent: false, removed_at: null, metadata: null, reply_to_id: null, ...over,
});
export const put = (...rows: Row[]) => void server.rows.push(...(rows as ChatMessage[]));

export function table(name: string) {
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
export const rpcs: string[] = [];
/** Who is signed in. */
export const account = { id: "me" };
/** The phone's files. */
export const disk = { files: {} as Record<string, string> };
const fs = {
  read: async (name: string) => disk.files[name] ?? null,
  write: async (name: string, text: string) => void (disk.files[name] = text),
};
export let drafts: ReturnType<typeof createDrafts>;
const supabase = {
  auth: { getUser: async () => ({ data: { user: { id: account.id } }, error: null }) },
  from: table,
  rpc: (fn: string, args?: Record<string, unknown>) => (rpcs.push(fn), server.rpc(fn, args)),
  channel: (n: string) => live.client.channel(n),
  removeChannel: (c: never) => live.client.removeChannel(c),
};
let ids = 0;
const header = {
  title: "Ana", other: null, wearer: null, isGroup: false, memberCount: 2, members: {}, readers: [],
  lastSeenAt: null, muted: false, themeId: null, bubbleStyles: {},
};
const { default: Thread } = phoneScreen("apps/mobile/app/messages/[id].tsx", ["messages/LinkedText", "messages/outgoing", "messages/thread", "messages/media", "messages/cards", "messages/bubbles", "messages/dm-stickers"], {
  "react-native": rn.module,
  "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
  "expo-router": { router: { back() {}, push() {}, replace() {} }, useLocalSearchParams: () => ({ id: "c1" }) },
  "lucide-react-native": {},
  "@/supabase": { supabase },
  "@/auth/who": { signedIn: (r: { data: { user: unknown } }) => r.data.user },
  "@/messages/load": { ...load, loadThreadHeader: async () => header },
  "@/vault/session": {
    askDoor: async () => ((door.asked += 1), { level: door.level, shut: door.shut }),
    vaultLock: { subscribe: (fn: () => void) => ((lockNow = fn), () => {}) },
  },
  "@/vault/VaultGate": { VaultGate: ({ onOpen }: { onOpen: () => void }) => createElement("button", { "aria-label": "PIN", onClick: onOpen }) },
  "@/settings/notice": { useNotice: () => [null, () => {}] },
  "@/messages/saved-drafts": { get drafts() { return drafts; } },
  "expo": { uuid: { v4: () => `u${(ids += 1)}` } },
  "@/ui/toast": toasts,
  "@/theme": { base: {}, palette: {}, family: {}, type: {} },
}) as { default: () => null };

export let host: HTMLDivElement;
let root: Root;
export const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
export const draw = () => act(async () => root.render(createElement(Thread)));
export const open = async () => {
  await draw();
  await settle();
};
/** Long enough after opening that a catch-up asks everything again. */
export const later = () => settle(11_000);
export const words = () => [...host.querySelectorAll("article")].map((a) => a.textContent!.match(/(words \d+)\./)?.[1]).reverse();

export const box = () => host.querySelector<HTMLInputElement>('input[placeholder="Message…"]')!;
export const write = (text: string) => act(async () => type(box(), text));
export const enter = async () => {
  await act(async () => void box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await settle();
};
export const button = (label: string) =>
  [...host.querySelectorAll<HTMLElement>("button, a")].filter((b) => b.getAttribute("aria-label") === label || b.textContent === label).at(-1);
export const tap = async (label: string) => {
  await act(async () => button(label)!.click());
  await settle();
};
/** Holds a message, by its words. */
export const hold = (text: string) =>
  act(async () => {
    const row = [...host.querySelectorAll("article")].find((a) => a.textContent!.includes(text))!;
    [...row.querySelectorAll("button")].find((b) => b.textContent!.includes(text))!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
  });

/** A fresh server, phone and screen. */
export function begin() {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  Object.assign(server, { rows: [], asked: [], fails: false, slow: null, rpc: async () => ({ data: null, error: null }) });
  Object.assign(door, { level: "normal", shut: false, asked: 0 });
  account.id = "me";
  rpcs.length = 0;
  disk.files = {};
  restart();
}
/** The app closed and started again: what was only in memory is gone, the file is not. */
export function restart() {
  drafts = createDrafts(fs);
  live = channels();
  rn.state("active");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
}
/** Leaves the screen. */
export async function leave() {
  await act(async () => root.unmount());
  await settle();
  host.remove();
}
export async function end() {
  await leave();
  vi.useRealTimers();
}
