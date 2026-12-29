// @vitest-environment jsdom
/**
 * A link in a message opens when tapped, and holding it still opens the
 * message's menu. Before 25 Dec 2026 a link was plain words in the website's
 * chat. The real thread. The phone's is tests/mobile-chat-links.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@/components/messages/SwipeRow", () => ({ SwipeRow: ({ children }: { children: ReactNode }) => children }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, back: () => {}, refresh: () => {} }) }));
vi.mock("@/components/calls/CallProvider", () => ({ useCallControls: () => ({ startCall: () => {} }) }));
vi.mock("@/components/calls/GroupCallProvider", () => ({ useGroupCall: () => ({ startGroupCall: () => {} }) }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/components/native/CaptureGuard", () => ({ CaptureGuard: () => null }));
vi.mock("@/lib/supabase/client", () => {
  const chain: unknown = new Proxy(() => {}, {
    get: (_t, key) => key === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null, count: 0 }) : chain,
    apply: () => chain,
  });
  const channel: Record<string, unknown> = {
    on: () => channel,
    subscribe: () => channel, send: () => {}, track: () => {},
  };
  return { createClient: () => ({
    from: () => chain,
    rpc: () => Promise.resolve({ data: null, error: null }),
    channel: () => channel, removeChannel: () => {},
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    storage: { from: () => ({ upload: vi.fn(), getPublicUrl: (p: string) => ({ data: { publicUrl: p } }) }) },
  }) };
});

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


const open = async (body: string) => {
  vi.stubGlobal("fetch", async () => ({ ok: false }));
  const { RealChatView } = await import("@/components/messages/RealChatView");
  await act(async () => root.render(createElement(RealChatView, {
    conversationId: "c1", currentUserId: "me",
    other: { id: "amy", name: "Amy", username: "amy", hue: 120 },
    initialMessages: [{ id: "m1", body, sender_id: "amy", kind: "text", post_id: null, reply_to_id: null, is_unsent: false, created_at: "2026-11-01T10:00:00.000Z" }],
  } as never)));
  await act(async () => { await Promise.resolve(); });
};
const links = () => [...host.querySelectorAll<HTMLAnchorElement>('[data-msg-id="m1"] a[href^="http"]')];
const fire = async (el: Element, type: string) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true });
  await act(async () => void el.dispatchEvent(e));
  return !e.defaultPrevented;
};

describe("a link in a message", () => {
  it("opens in a tab of its own, and only web links do", async () => {
    await open("see https://a.com/x. or javascript:alert(1)");
    expect(links().map((a) => [a.textContent, a.getAttribute("href"), a.target])).toEqual([["https://a.com/x", "https://a.com/x", "_blank"]]);
    expect(links()[0].rel).toContain("noopener");
    expect(host.textContent).toContain("see https://a.com/x. or javascript:alert(1)");
    await fire(links()[0], "pointerdown");
    await fire(links()[0], "pointerup");
    expect(await fire(links()[0], "click")).toBe(true);
  });

  it("held, opens the message's menu and not the link", async () => {
    vi.useFakeTimers();
    try {
      await open("https://a.com/x");
      await fire(links()[0], "pointerdown");
      await act(async () => void vi.advanceTimersByTime(500));
      expect(document.body.textContent).toContain("Reply");
      expect(await fire(links()[0], "click")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("while messages are being selected, is a tick and not a way out", async () => {
    await open("https://a.com/x");
    await fire(links()[0], "contextmenu");
    const select = [...document.querySelectorAll("button")].find((b) => b.textContent === "Select")!;
    await fire(select, "click");
    await fire(links()[0], "pointerdown");
    expect(await fire(links()[0], "click")).toBe(false);
  });
});
