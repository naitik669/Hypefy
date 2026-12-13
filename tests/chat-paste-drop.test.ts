// @vitest-environment jsdom
/**
 * Pasting and dropping a photo into the real thread. Before this, neither
 * was wired: a pasted screenshot did nothing and a dropped file made the
 * browser open it in place of the app.
 *
 * What is guaranteed: the file reaches the attach picker, picked, and Send
 * there uploads that same File through the media path (deliverMedia), which
 * is what measures it so the bubble keeps its shape (PR 200). Plain text
 * still pastes, and drags of text do not light up the drop box.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@/components/messages/SwipeRow", () => ({
  SwipeRow: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, back: () => {}, refresh: () => {} }) }));
vi.mock("@/components/calls/CallProvider", () => ({ useCallControls: () => ({ startCall: () => {} }) }));
vi.mock("@/components/calls/GroupCallProvider", () => ({ useGroupCall: () => ({ startGroupCall: () => {} }) }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/components/native/CaptureGuard", () => ({ CaptureGuard: () => null }));
// The measuring step is what gives the bubble its size (PR 200); spied so the
// test can see the pasted file reach it.
const measure = vi.fn(async () => ({ w: 640, h: 480 }));
vi.mock("@/lib/chat-media-size", async (orig) => ({ ...(await orig<object>()), measureFile: (...a: unknown[]) => measure(...(a as [])) }));
const upload = vi.fn(async (path: string) => ({ data: { path }, error: null }));
vi.mock("@/lib/supabase/client", () => {
  const chain: unknown = new Proxy(() => {}, {
    get: (_t, key) => key === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null, count: 0 }) : chain,
    apply: () => chain,
  });
  const channel: Record<string, unknown> = {
    on: () => channel, subscribe: () => channel, send: () => {}, track: () => {},
  };
  return { createClient: () => ({
    from: () => chain,
    rpc: () => new Promise(() => {}),
    channel: () => channel, removeChannel: () => {},
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    storage: { from: () => ({ upload, uploadToSignedUrl: upload, getPublicUrl: (p: string) => ({ data: { publicUrl: p } }) }) },
  }) };
});

const THREAD = [{ id: "m0", body: "hi", sender_id: "amy", kind: "text", post_id: null, reply_to_id: null, is_unsent: false, created_at: "2026-11-01T10:00:00.000Z" }];
let root: Root; let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn(); window.scrollTo = vi.fn();
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never;
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  URL.createObjectURL = vi.fn(() => "blob:local");
  URL.revokeObjectURL = vi.fn();
  upload.mockClear(); measure.mockClear();
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; });

async function open() {
  const { RealChatView } = await import("@/components/messages/RealChatView");
  await act(async () => root.render(createElement(RealChatView, {
    conversationId: "c1", currentUserId: "me",
    other: { id: "amy", name: "Amy", username: "amy", hue: 120 },
    initialMessages: THREAD,
  } as never)));
  await act(async () => { await Promise.resolve(); });
}

const png = () => new File([new Uint8Array([137, 80, 78, 71])], "image.png", { type: "image/png" });
const transfer = (files: File[], extraTypes: string[] = []) => ({
  files,
  items: files.map((f) => ({ kind: "file", type: f.type, getAsFile: () => f })),
  types: files.length ? ["Files", ...extraTypes] : extraTypes,
});
function fire(target: EventTarget, type: string, dt: unknown, prop: "clipboardData" | "dataTransfer") {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, prop, { value: dt });
  let r!: boolean;
  act(() => { r = target.dispatchEvent(e); });
  return { prevented: !r };
}
const box = () => host.querySelector('input[placeholder="Message…"]') as HTMLInputElement;
const view = () => host.querySelector("[data-chat-view]") as HTMLElement;
const pickedPhotos = () => document.querySelectorAll('button[aria-pressed="true"][aria-label="Photo"]');
const caption = () => document.querySelector('input[aria-label="Caption"]');

describe("pasting into a chat", () => {
  it("a pasted screenshot opens the picker with it picked", async () => {
    await open();
    expect(pickedPhotos()).toHaveLength(0);
    const { prevented } = fire(box(), "paste", transfer([png()]), "clipboardData");
    expect(prevented).toBe(true);
    expect(pickedPhotos()).toHaveLength(1);
    expect(caption()).not.toBeNull();
  });

  it("works with nothing focused — the paste lands on the page", async () => {
    await open();
    fire(document.body, "paste", transfer([png()]), "clipboardData");
    expect(pickedPhotos()).toHaveLength(1);
  });

  it("leaves a plain-text paste alone", async () => {
    await open();
    const text = { files: [], items: [{ kind: "string", type: "text/plain", getAsFile: () => null }], types: ["text/plain"] };
    const { prevented } = fire(box(), "paste", text, "clipboardData");
    expect(prevented).toBe(false);
    expect(pickedPhotos()).toHaveLength(0);
  });

  it("Send in the picker sends that same pasted file down the media path, which measures it", async () => {
    await open();
    const f = png();
    fire(box(), "paste", transfer([f]), "clipboardData");
    const send = [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Send 1");
    expect(send).toBeTruthy();
    await act(async () => { send!.click(); await Promise.resolve(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // deliverMedia measures the single file while it uploads; reaching it
    // with this File is the proof the paste took the media path.
    expect(measure).toHaveBeenCalledWith(f, "image");
    expect(host.querySelector('[data-msg-id^="temp-"]')).not.toBeNull();
  });
});

describe("dropping onto a chat", () => {
  it("dragging a file in shows the drop box; dropping opens the picker with it picked", async () => {
    await open();
    fire(view(), "dragenter", transfer([png()]), "dataTransfer");
    expect(host.querySelector("[data-chat-drop]")?.textContent).toContain("Drop to send to Amy");
    const { prevented } = fire(view(), "drop", transfer([png(), png()]), "dataTransfer");
    expect(prevented).toBe(true);
    expect(host.querySelector("[data-chat-drop]")).toBeNull();
    expect(pickedPhotos()).toHaveLength(2);
  });

  it("dragging text across the chat does not show the drop box", async () => {
    await open();
    fire(view(), "dragenter", transfer([], ["text/plain"]), "dataTransfer");
    expect(host.querySelector("[data-chat-drop]")).toBeNull();
  });

  it("the box goes when the drag leaves the chat, not when it crosses a child", async () => {
    await open();
    fire(view(), "dragenter", transfer([png()]), "dataTransfer");
    const leave = (to: Node | null) => {
      const e = new Event("dragleave", { bubbles: true });
      Object.defineProperty(e, "relatedTarget", { value: to });
      Object.defineProperty(e, "dataTransfer", { value: transfer([png()]) });
      act(() => { view().dispatchEvent(e); });
    };
    leave(box());
    expect(host.querySelector("[data-chat-drop]")).not.toBeNull();
    leave(null);
    expect(host.querySelector("[data-chat-drop]")).toBeNull();
  });

  it("a file dropped beside the chat does not open in place of the app", async () => {
    await open();
    const { prevented } = fire(document.body, "drop", transfer([png()]), "dataTransfer");
    expect(prevented).toBe(true);
    expect(pickedPhotos()).toHaveLength(0);
  });
});
