// @vitest-environment jsdom
/**
 * Message rows redraw only when something they show changes (MemoRow).
 *
 * Measured 9 Dec 2026 before this: one send in a 25-message thread redrew
 * every row about three times (50 on the press, 25 on settling), and the
 * first character typed redrew all of them once. SwipeRow wraps exactly one
 * message, so counting its renders counts how much of the thread React redid.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { MemoRow, sameDeps, useLiveFns } from "@/components/messages/MemoRow";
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
  rowRenders = 0;
  await act(async () => { box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
}

function echo(row: unknown) {
  const insert = handlers.filter((h) => {
    const f = h.filter as { event?: string; table?: string };
    return f?.table === "messages" && f.event === "INSERT";
  }).at(-1)!;
  insert.cb({ new: row });
}



describe("what one message costs the thread", () => {
  it("sending redraws the new row and its neighbour, not the thread", async () => {
    handlers.length = 0;
    rowRenders = 0;
    await openAndSend("hello");
    // The press: the new bubble, plus the one above it, whose time and face
    // depend on what comes next.
    const press = rowRenders;
    rowRenders = 0;
    const real = { ...msg("real-1", "me", 30), body: "hello", created_at: new Date().toISOString() };
    await act(async () => { rpcResolve!({ data: real, error: null }); await Promise.resolve(); });
    const settle = rowRenders;
    rowRenders = 0;
    await act(async () => { echo(real); await Promise.resolve(); });
    const lateEcho = rowRenders;
    expect(press).toBeGreaterThan(0);
    expect(press).toBeLessThanOrEqual(4);
    expect(settle).toBeLessThanOrEqual(4);
    expect(lateEcho).toBe(0);
  });

  it("a message arriving redraws only the end of the thread", async () => {
    handlers.length = 0;
    await openAndSend("hello");
    await act(async () => { rpcResolve!({ data: { ...msg("real-1", "me", 30), body: "hello" }, error: null }); await Promise.resolve(); });
    rowRenders = 0;
    await act(async () => { echo({ ...msg("theirs-1", "amy", 31), created_at: new Date().toISOString() }); await Promise.resolve(); });
    expect(rowRenders).toBeGreaterThan(0);
    expect(rowRenders).toBeLessThanOrEqual(4);
  });
});

describe("MemoRow", () => {
  it("skips the row when every dep is the same, redraws when one changes", async () => {
    let runs = 0;
    const render = () => { runs++; return createElement("span", null, "x"); };
    const o = {};
    await act(async () => root.render(createElement(MemoRow, { deps: [1, "a", o], render })));
    await act(async () => root.render(createElement(MemoRow, { deps: [1, "a", o], render })));
    expect(runs).toBe(1);
    await act(async () => root.render(createElement(MemoRow, { deps: [1, "a", {}], render })));
    expect(runs).toBe(2);
  });

  it("compares by Object.is, length included", () => {
    expect(sameDeps([NaN], [NaN])).toBe(true);
    expect(sameDeps([1], [1, 2])).toBe(false);
    expect(sameDeps([null], [undefined])).toBe(false);
  });
});

describe("useLiveFns", () => {
  it("hands back the same function every render, and it runs the newest version", async () => {
    const seen: string[] = [];
    let captured: { hit: () => void } | null = null;
    const firsts: unknown[] = [];
    function Probe({ label }: { label: string }) {
      const live = useLiveFns({ hit: () => seen.push(label) });
      firsts.push(live.hit);
      captured = live;
      return null;
    }
    await act(async () => root.render(createElement(Probe, { label: "first" })));
    const kept = captured!;
    await act(async () => root.render(createElement(Probe, { label: "second" })));
    expect(firsts[0]).toBe(firsts[1]);
    kept.hit();
    expect(seen).toEqual(["second"]);
  });
});

/**
 * A row MemoRow keeps is drawn from the last time its deps changed, so a
 * value the row reads that is missing from rowDeps would leave it stale.
 * JSX can't be run for every case, so this reads the source: every name the
 * row's drawing code uses that is declared in RealChatView must be in
 * rowDeps, go through `live.`, or be on the list below with its reason.
 * Comments and strings are stripped first, so neither can satisfy it.
 */
describe("the row's deps cover everything the row reads", () => {
  const raw = readFileSync("src/components/messages/RealChatView.tsx", "utf8").replace(/\r\n/g, "\n");
  const strip = (t: string) =>
    t
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
      .replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
      .replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
      // A template literal's text is class names and words; keep only what
      // is inside its ${…}.
      .replace(/`[^`]*`/g, (t) => [...t.matchAll(/\$\{([^}]*)\}/g)].map((x) => x[1]).join(" "));
  const src = strip(raw);
  const start = src.indexOf("render={() => {");
  const end = src.indexOf("}} />", start);
  const rowCode = src.slice(start, end);
  const depsStart = src.indexOf("function rowDeps(");
  const depsCode = src.slice(depsStart, src.indexOf("\n  }\n", depsStart));
  const body = src.slice(src.indexOf("export function RealChatView("), src.indexOf("function rowDeps("));
  // Names declared at the top of the component: consts, functions, state.
  const declared = new Set<string>();
  for (const mm of body.matchAll(/^ {2}(?:const|let|function|async function) (\[?[^=(:]+)/gm)) {
    for (const n of mm[1].replace(/[[\]{}]/g, "").split(",")) {
      const name = n.split(":").pop()!.trim();
      if (/^[A-Za-z_]\w*$/.test(name)) declared.add(name);
    }
  }
  // Props too.
  for (const n of ["conversationId", "currentUserId", "other", "group", "members", "self", "bubbleStyles"]) declared.add(n);

  // Names the row may read WITHOUT being in rowDeps, and why. Anything the
  // row reads that is in rowDeps needs no entry: it is found there.
  const ALLOWED: Record<string, string> = {
    suppressClick: "a ref, read when an event fires",
    unreadDividerRef: "a ref; whether this row holds it is in rowDeps (i === firstUnreadIndex)",
    senderName: "drawing helper; what it reads is checked below",
    withForwarded: "drawing helper; what it reads is checked below",
    packMaker: "drawing helper; reads currentUserId, members, other and senderName, all covered",
    setMenu: "a state setter: stable",
    setOneshotView: "a state setter: stable",
    setAlbumView: "a state setter: stable",
    setReactionSheet: "a state setter: stable",
    setReading: "a state setter: stable",
  };


  it("finds the row and the deps to compare", () => {
    expect(rowCode.length).toBeGreaterThan(5000);
    expect(depsCode).toContain("return [");
    expect(declared.has("editing")).toBe(true);
  });

  it("every declared name the row uses is a dep, a live handler, or explained", () => {
    const used = new Set<string>();
    for (const mm of rowCode.matchAll(/(?<![\w.$])([A-Za-z_]\w*)\b/g)) used.add(mm[1]);
    const missing: string[] = [];
    for (const name of used) {
      if (!declared.has(name) || name === "live" || name === "rowDeps") continue;
      const inDeps = new RegExp(`(?<![\\w.])${name}\\b`).test(depsCode.replace(/^.*\n/, ""));
      if (!inDeps && !(name in ALLOWED)) missing.push(name);
    }
    expect(missing).toEqual([]);
  });

  it("what the drawing helpers read is in rowDeps", () => {
    const deps = depsCode.replace(/^.*\n/, "");
    // senderName: members, nicknames, other, currentUserId. withForwarded:
    // fwdComments, members, other, currentUserId. getMsgStatus: its result.
    for (const name of ["members", "nicknames", "other", "currentUserId", "fwdComments"]) {
      expect(new RegExp(`(?<![\\w.])${name}\\b`).test(deps), name).toBe(true);
    }
    expect(deps).toContain("getMsgStatus(m)");
  });

  it("no handler is called directly from the row", () => {
    for (const fn of ["doSwipe", "onHoldContextMenu", "onLinkClick", "onPressEnd", "onPressMove", "onPressStart", "openMenu", "openPhoto", "retrySend", "openEncryptionSetup", "showToast", "addPackFromCard"]) {
      expect(new RegExp(`(?<![\\w.])${fn}\\b`).test(rowCode), fn).toBe(false);
      expect(rowCode).toContain(`live.${fn}`);
    }
  });
});
