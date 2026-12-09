// @vitest-environment jsdom
/**
 * Sending through the real thread, both ways the race can go.
 *
 * The send RPC's return and the realtime echo of the same row each settle
 * the stand-in. Measured 9 Dec 2026 with this harness before the fix: the
 * bubble was a different DOM element after settling (the pop-in animation
 * played again — the "blinks twice"), and settling fired a second
 * smooth scroll to the bottom. After: same element, one scroll per send.
 *
 * The supabase mock holds send_message open so the test decides which of
 * the two lands first.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

let rowRenders = 0;
vi.mock("@/components/messages/SwipeRow", () => ({
  SwipeRow: ({ children }: { children: ReactNode }) => { rowRenders++; return children; },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, back: () => {}, refresh: () => {} }) }));
vi.mock("@/components/calls/CallProvider", () => ({ useCallControls: () => ({ startCall: () => {} }) }));
vi.mock("@/components/calls/GroupCallProvider", () => ({ useGroupCall: () => ({ startGroupCall: () => {} }) }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/components/native/CaptureGuard", () => ({ CaptureGuard: () => null }));
const handlers: { filter: unknown; cb: (p: unknown) => void }[] = [];
let rpcResolve: ((v: unknown) => void) | null = null;
vi.mock("@/lib/supabase/client", () => {
  const chain: unknown = new Proxy(() => {}, {
    get: (_t, key) => key === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null, count: 0 }) : chain,
    apply: () => chain,
  });
  const channel: Record<string, unknown> = {
    on: (_e: string, filter: unknown, cb: (p: unknown) => void) => { handlers.push({ filter, cb }); return channel; },
    subscribe: () => channel, send: () => {}, track: () => {},
  };
  return { createClient: () => ({
    from: () => chain,
    rpc: (name: string) => name === "send_message" ? new Promise((r) => { rpcResolve = r; }) : Promise.resolve({ data: null, error: null }),
    channel: () => channel, removeChannel: () => {},
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    storage: { from: () => ({ upload: vi.fn(), getPublicUrl: (p: string) => ({ data: { publicUrl: p } }) }) },
  }) };
});

const T0 = Date.parse("2026-11-01T10:00:00.000Z");
const msg = (id: string, sender: string, min: number) => ({ id, body: `message ${id}`, sender_id: sender, kind: "text", post_id: null, reply_to_id: null, is_unsent: false, created_at: new Date(T0 + min * 60_000).toISOString() });
const THREAD = Array.from({ length: 24 }, (_, i) => msg(`m${i}`, i % 2 ? "me" : "amy", i));
let root: Root; let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn(); window.scrollTo = vi.fn();
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never;
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; });

const box = () => host.querySelector('input[placeholder="Message…"]') as HTMLInputElement;
const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
const rows = () => Array.from(host.querySelectorAll("[data-msg-id]"));

async function openAndSend(text: string) {
  const { RealChatView } = await import("@/components/messages/RealChatView");
  await act(async () => root.render(createElement(RealChatView, {
    conversationId: "c1", currentUserId: "me",
    other: { id: "amy", name: "Amy", username: "amy", hue: 120 },
    initialMessages: THREAD,
  } as never)));
  await act(async () => { await Promise.resolve(); });
  await act(async () => { setValue.call(box(), text); box().dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
}

function echo(row: unknown) {
  const insert = handlers.filter((h) => {
    const f = h.filter as { event?: string; table?: string };
    return f?.table === "messages" && f.event === "INSERT";
  }).at(-1)!;
  insert.cb({ new: row });
}


describe.each([
  ["the send RPC returns first", "rpc"],
  ["the realtime echo lands first", "echo"],
] as const)("sending a message: %s", (_label, first) => {
  it("one bubble, the same element throughout, one scroll", async () => {
    handlers.length = 0;
    await openAndSend("hello");
    const scroll = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    expect(rows()).toHaveLength(THREAD.length + 1);
    const stand = rows().at(-1)!;
    expect(stand.getAttribute("data-msg-id")).toMatch(/^temp-/);
    expect(stand.className).toContain("animate-msg-in");
    expect(scroll).toHaveBeenCalledTimes(1);
    scroll.mockClear();

    const real = { ...msg("real-1", "me", 30), body: "hello", created_at: new Date().toISOString() };
    const rpc = async () => { rpcResolve!({ data: real, error: null }); };
    const ech = async () => { echo(real); };
    for (const step of first === "rpc" ? [rpc, ech] : [ech, rpc]) {
      await act(async () => { await step(); await Promise.resolve(); });
      expect(rows()).toHaveLength(THREAD.length + 1);
      expect(rows().at(-1)).toBe(stand);
    }
    expect(stand.getAttribute("data-msg-id")).toBe("real-1");
    // Settling is not a new message: no second trip to the bottom.
    expect(scroll).not.toHaveBeenCalled();
  });
});

describe("a message from the other person", () => {
  it("still arrives as a new bubble and follows the thread down", async () => {
    handlers.length = 0;
    await openAndSend("hello");
    const scroll = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    scroll.mockClear();
    await act(async () => { echo({ ...msg("theirs-1", "amy", 31), created_at: new Date().toISOString() }); await Promise.resolve(); });
    expect(rows()).toHaveLength(THREAD.length + 2);
    expect(rows().at(-1)!.getAttribute("data-msg-id")).toBe("theirs-1");
    expect(scroll).toHaveBeenCalledTimes(1);
  });
});
