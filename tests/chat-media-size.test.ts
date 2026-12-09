// @vitest-environment jsdom
/**
 * A photo, video or GIF holds its shape before it loads (chat-media-size).
 *
 * Media bubbles had a width and no height, so each grew from nothing when
 * its picture arrived, and in a chat that scrolls from the bottom that
 * pushed what you were reading up. The sender now sends the size, 0237
 * keeps it, and the bubble uses it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactNode } from "react";
import { measureFile, mediaBoxStyle, readMediaSize, sizeMeta } from "@/lib/chat-media-size";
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
vi.mock("@/lib/api-guard", () => ({ guardApi: async () => null }));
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



describe("readMediaSize", () => {
  it("takes two whole positive numbers", () => {
    expect(readMediaSize({ w: 1080, h: 1350 })).toEqual({ w: 1080, h: 1350 });
    expect(readMediaSize({ w: 1080.7, h: 9 })).toEqual({ w: 1080, h: 9 });
  });
  it("and nothing else", () => {
    for (const bad of [null, undefined, {}, { w: 1080 }, { w: "1080", h: 1350 }, { w: 0, h: 10 }, { w: 10, h: -1 },
      { w: Infinity, h: 10 }, { w: NaN, h: 10 }, { w: 10001, h: 10 }]) {
      expect(readMediaSize(bad as never), JSON.stringify(bad)).toBeNull();
    }
  });
  it("sizeMeta sends a size or nothing", () => {
    expect(sizeMeta({ w: 4, h: 3 })).toEqual({ w: 4, h: 3 });
    expect(sizeMeta(null)).toEqual({});
    expect(sizeMeta({ w: 0, h: 3 })).toEqual({});
  });
});

describe("mediaBoxStyle", () => {
  it("without a size, each kind draws exactly as it did", () => {
    expect(mediaBoxStyle("image", null)).toEqual({ width: 280, maxWidth: 280 });
    expect(mediaBoxStyle("gif", null)).toEqual({ maxWidth: 280 });
    expect(mediaBoxStyle("video", null)).toEqual({ width: 280, maxWidth: "100%" });
  });
  it("with one, the same width at the media's own shape", () => {
    expect(mediaBoxStyle("image", { w: 1080, h: 1350 })).toEqual({ width: 280, maxWidth: 280, aspectRatio: "1080 / 1350" });
    expect(mediaBoxStyle("video", { w: 720, h: 1280 })).toEqual({ width: 280, maxWidth: "100%", aspectRatio: "720 / 1280" });
  });
  it("a GIF keeps its own width up to the cap, as it was drawn before", () => {
    expect(mediaBoxStyle("gif", { w: 480, h: 270 })).toMatchObject({ width: 280, aspectRatio: "480 / 270" });
    expect(mediaBoxStyle("gif", { w: 200, h: 200 })).toMatchObject({ width: 200, aspectRatio: "200 / 200" });
  });
});

describe("measureFile", () => {
  it("gives up with null rather than holding the send", async () => {
    vi.useFakeTimers();
    // A picture that never loads and never fails: only the timeout ends it.
    vi.stubGlobal("Image", class { onload = null; onerror = null; src = ""; });
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    try {
      const p = measureFile(new Blob(["x"], { type: "image/png" }), "image", 50);
      vi.advanceTimersByTime(60);
      await expect(p).resolves.toBeNull();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("measureFile reads the picture", () => {
  it("a photo's natural size, once it has loaded", async () => {
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    vi.stubGlobal("Image", class {
      naturalWidth = 3024; naturalHeight = 4032; onload: null | (() => void) = null; onerror = null;
      set src(_v: string) { queueMicrotask(() => this.onload?.()); }
    });
    try {
      await expect(measureFile(new Blob(["x"]), "image")).resolves.toEqual({ w: 3024, h: 4032 });
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("in the thread", () => {
  async function openWith(extra: object[]) {
    const { RealChatView } = await import("@/components/messages/RealChatView");
    await act(async () => root.render(createElement(RealChatView, {
      conversationId: "c-media", currentUserId: "me",
      other: { id: "amy", name: "Amy", username: "amy", hue: 120 },
      initialMessages: [...THREAD, ...extra],
    } as never)));
    await act(async () => { await Promise.resolve(); });
  }
  const box = (id: string) => host.querySelector(`[data-msg-id="${id}"] [style*="max-width"]`) as HTMLElement | null;

  it("a sized photo, GIF and video hold their shape before loading", async () => {
    await openWith([
      { ...msg("img-1", "amy", 40), kind: "image", body: "https://x/a.jpg", metadata: { w: 1080, h: 1350 } },
      { ...msg("gif-1", "amy", 41), kind: "gif", body: "https://media.giphy.com/a.gif", metadata: { w: 200, h: 100 } },
      { ...msg("vid-1", "amy", 42), kind: "video", body: "https://x/a.mp4", metadata: { w: 720, h: 1280 } },
    ]);
    expect(box("img-1")!.style.aspectRatio).toBe("1080 / 1350");
    expect(box("img-1")!.style.width).toBe("280px");
    expect(box("gif-1")!.style.aspectRatio).toBe("200 / 100");
    expect(box("gif-1")!.style.width).toBe("200px");
    expect(box("vid-1")!.style.aspectRatio).toBe("720 / 1280");
  });

  it("one sent before 0237 is drawn as before", async () => {
    await openWith([
      { ...msg("img-2", "amy", 40), kind: "image", body: "https://x/b.jpg", metadata: {} },
      { ...msg("gif-2", "amy", 41), kind: "gif", body: "https://media.giphy.com/b.gif", metadata: null },
    ]);
    expect(box("img-2")!.style.aspectRatio).toBe("");
    expect(box("img-2")!.style.width).toBe("280px");
    expect(box("gif-2")!.style.aspectRatio).toBe("");
    expect(box("gif-2")!.style.width).toBe("");
  });
});

describe("a GIF is sent with its size", () => {
  it("the picker hands the sent rendition's size to onSelect", async () => {
    const { GifPicker } = await import("@/components/messages/GifPicker");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ gifs: [
      { id: "g1", gifUrl: "https://media.giphy.com/g1.gif", previewUrl: "https://media.giphy.com/g1.webp", width: 100, height: 50, sentWidth: 480, sentHeight: 240, title: "hi" },
    ] }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const onSelect = vi.fn();
      await act(async () => root.render(createElement(GifPicker, { onSelect })));
      for (let k = 0; k < 5 && !host.querySelector('img[alt="hi"]'); k++) {
        await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
      }
      const btn = host.querySelector('img[alt="hi"]')!.closest("button")!;
      await act(async () => btn.click());
      expect(onSelect).toHaveBeenCalledWith("https://media.giphy.com/g1.gif", { w: 480, h: 240 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the gifs route reports the size of the URL it sends, not the preview's", async () => {
    vi.stubEnv("GIPHY_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{
      id: "g2", title: "t",
      images: {
        downsized_medium: { url: "https://media.giphy.com/g2.gif", width: "480", height: "270" },
        fixed_height_small: { url: "https://media.giphy.com/g2s.gif", webp: "https://media.giphy.com/g2s.webp", width: "178", height: "100" },
      },
    }] }), { status: 200 })));
    try {
      const { GET } = await import("@/app/api/gifs/route");
      const res = await GET({ nextUrl: new URL("http://localhost/api/gifs?q=hi") } as never);
      const json = await res.json();
      expect(json.gifs[0]).toMatchObject({ gifUrl: "https://media.giphy.com/g2.gif", sentWidth: 480, sentHeight: 270, width: 178 });
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
