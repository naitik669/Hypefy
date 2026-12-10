// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * A single photo or video is measured on the device and sent with its size
 * (chat-media-size, 0237), so every phone holds its bubble's shape before
 * the picture loads. Measuring is stubbed: jsdom cannot decode a photo.
 */

const upload = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
const measured = vi.hoisted(() => ({ value: null as { w: number; h: number } | null }));
vi.mock("@/lib/chat-media-size", async (orig) => ({
  ...(await orig<typeof import("@/lib/chat-media-size")>()),
  measureFile: async () => measured.value,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, back: () => {}, refresh: () => {} }) }));
vi.mock("@/components/calls/CallProvider", () => ({ useCallControls: () => ({ startCall: () => {} }) }));
vi.mock("@/components/calls/GroupCallProvider", () => ({ useGroupCall: () => ({ startGroupCall: () => {} }) }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/components/native/CaptureGuard", () => ({ CaptureGuard: () => null }));

vi.mock("@/lib/supabase/client", () => {
  const chain: unknown = new Proxy(() => {}, {
    get: (_t, key) =>
      key === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null, count: 0 }) : chain,
    apply: () => chain,
  });
  const channel = { on: () => channel, subscribe: () => channel, send: () => {}, track: () => {} };
  const client = {
    from: () => chain,
    rpc,
    channel: () => channel,
    removeChannel: () => {},
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    storage: {
      from: () => ({ upload, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn/${p}` } }) }),
    },
  };
  return { createClient: () => client };
});

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  URL.createObjectURL = vi.fn((f: Blob) => `blob:${(f as File).name}`);
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  // jsdom can't decode photos; the upload then sends the file as picked.
  vi.stubGlobal("Image", undefined);
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never;
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  upload.mockReset();
  rpc.mockReset();
  rpc.mockResolvedValue({ data: null, error: null });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});


async function sendOnePhoto() {
  const { RealChatView } = await import("@/components/messages/RealChatView");
  await act(async () => root.render(createElement(RealChatView, {
    conversationId: "c1", currentUserId: "me",
    other: { id: "u2", name: "Maya", username: "maya", hue: 120 },
    initialMessages: [],
  })));
  upload.mockResolvedValue({ error: null });
  rpc.mockImplementation(async (fn: string, args: { p_body: string; p_metadata?: object }) =>
    fn === "send_message"
      ? { data: { id: "m1", body: args.p_body, sender_id: "me", kind: "image", post_id: null, reply_to_id: null,
          is_unsent: false, created_at: new Date().toISOString(), metadata: args.p_metadata ?? {} }, error: null }
      : { data: null, error: null },
  );
  await act(async () => { (host.querySelector('[aria-label="Attach"]') as HTMLButtonElement).click(); });
  const input = document.querySelector("[data-gallery-input]") as HTMLInputElement;
  Object.defineProperty(input, "files", { value: [new File(["a"], "a.jpg", { type: "image/jpeg" })], configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await act(async () => (document.querySelector('[aria-label="Send 1"]') as HTMLButtonElement).click());
  await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
  return rpc.mock.calls.find(([fn]) => fn === "send_message");
}

describe("sending one photo", () => {
  it("sends the size it measured, and the bubble takes that shape", async () => {
    measured.value = { w: 1080, h: 1350 };
    const sent = await sendOnePhoto();
    expect(sent).toBeTruthy();
    expect(sent![1].p_metadata).toEqual({ w: 1080, h: 1350 });
    const box = host.querySelector('[data-msg-id] [style*="aspect-ratio"]') as HTMLElement;
    expect(box?.style.aspectRatio).toBe("1080 / 1350");
  });

  it("sends anyway, with no size, when it could not measure", async () => {
    measured.value = null;
    const sent = await sendOnePhoto();
    expect(sent).toBeTruthy();
    expect(sent![1].p_metadata).toEqual({});
  });
});

describe("sending a GIF", () => {
  it("sends the size the picker gave", async () => {
    const { RealChatView } = await import("@/components/messages/RealChatView");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ gifs: [
      { id: "g1", gifUrl: "https://media.giphy.com/g1.gif", previewUrl: "https://media.giphy.com/g1.webp", width: 100, height: 50, sentWidth: 480, sentHeight: 240, title: "wave" },
    ] }), { status: 200, headers: { "content-type": "application/json" } })));
    try {
      await act(async () => root.render(createElement(RealChatView, {
        conversationId: "c1", currentUserId: "me",
        other: { id: "u2", name: "Maya", username: "maya", hue: 120 },
        initialMessages: [],
      })));
      // The picker's GIF tab opens the Stickers & GIFs drawer on GIFs.
      await act(async () => { (host.querySelector('[aria-label="Attach"]') as HTMLButtonElement).click(); });
      const tab = [...document.querySelectorAll("[data-picker-tabs] button")].find((b) => b.textContent?.includes("GIF")) as HTMLButtonElement;
      await act(async () => tab.click());
      for (let k = 0; k < 10 && !document.querySelector('img[alt="wave"]'); k++) {
        await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
      }
      await act(async () => (document.querySelector('img[alt="wave"]')!.closest("button") as HTMLButtonElement).click());
      const sent = rpc.mock.calls.find(([fn]) => fn === "send_message");
      expect(sent![1]).toMatchObject({ p_kind: "gif", p_body: "https://media.giphy.com/g1.gif", p_metadata: { w: 480, h: 240 } });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
