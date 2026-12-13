// @vitest-environment jsdom
/**
 * GIPHY stickers in the sticker drawer (13 Dec 2026): what Naitik meant by
 * "existing app stickers" — GIPHY's animated cut-outs, searched live.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { giphyEndpoint, readGiphyKind, shapeGiphy } from "@/lib/giphy";
import { giphyKeyFromUrl, giphyPathUrl, isGiphyMediaUrl, readGiphySticker } from "@hypefy/core/giphy-sticker";
import { readStickerRow, stickerUrl } from "@hypefy/core/stickers";
import { railItems } from "@hypefy/core/sticker-rail";
import { msgSnippet } from "@/lib/chat-thread";

const sticker = (id: string, extra: Record<string, unknown> = {}) => ({
  id, title: `t-${id}`,
  images: {
    fixed_width: { url: `https://media.giphy.com/media/${id}/200w.gif`, webp: `https://media.giphy.com/media/${id}/200w.webp`, width: "200", height: "150" },
    fixed_width_small: { url: `https://media.giphy.com/media/${id}/100w.gif`, webp: `https://media.giphy.com/media/${id}/100w.webp`, width: "100", height: "75" },
    downsized_medium: { url: `https://media.giphy.com/media/${id}/giphy.gif`, width: "480", height: "360" },
    ...extra,
  },
});

describe("asking GIPHY", () => {
  it("stickers ask the stickers endpoint; anything else asks for GIFs", () => {
    expect(readGiphyKind("stickers")).toBe("stickers");
    for (const v of [null, "", "gifs", "STICKERS", "stickers/../x"]) expect(readGiphyKind(v), String(v)).toBe("gifs");
    expect(giphyEndpoint("stickers", "", "k")).toBe("https://api.giphy.com/v1/stickers/trending?api_key=k&limit=24&rating=pg-13");
    expect(giphyEndpoint("stickers", " cat dance ", "k")).toBe("https://api.giphy.com/v1/stickers/search?api_key=k&limit=24&rating=pg-13&q=cat%20dance&lang=en");
    expect(giphyEndpoint("gifs", "hi", "k")).toBe("https://api.giphy.com/v1/gifs/search?api_key=k&limit=24&rating=pg-13&q=hi&lang=en");
  });

  it("a sticker sends the 200px WebP with its own size, and shows the small WebP", () => {
    expect(shapeGiphy({ data: [sticker("a")] }, "stickers")[0]).toEqual({
      id: "a", title: "t-a",
      gifUrl: "https://media.giphy.com/media/a/200w.webp", sentWidth: 200, sentHeight: 150,
      previewUrl: "https://media.giphy.com/media/a/100w.webp", width: 100, height: 75,
    });
  });

  it("a GIF still sends downsized_medium", () => {
    expect(shapeGiphy({ data: [sticker("a", { fixed_height_small: { webp: "https://media.giphy.com/s.webp", width: "1", height: "1" } })] }, "gifs")[0])
      .toMatchObject({ gifUrl: "https://media.giphy.com/media/a/giphy.gif", sentWidth: 480, previewUrl: "https://media.giphy.com/s.webp" });
  });

  it("a result with nothing to show is left out, and a broken answer is none", () => {
    expect(shapeGiphy({ data: [{ id: "x", images: {} }, sticker("b")] }, "stickers").map((r) => r.id)).toEqual(["b"]);
    expect(shapeGiphy(null, "stickers")).toEqual([]);
    expect(shapeGiphy({ data: "nope" }, "stickers")).toEqual([]);
  });

  it("the route asks GIPHY's stickers endpoint for type=stickers", async () => {
    vi.stubEnv("GIPHY_API_KEY", "k");
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => { asked.push(u); return new Response(JSON.stringify({ data: [sticker("c")] }), { status: 200 }); }));
    try {
      const { GET } = await import("@/app/api/gifs/route");
      const res = await GET({ nextUrl: new URL("http://localhost/api/gifs?type=stickers&q=wave") } as never);
      expect(asked[0]).toContain("https://api.giphy.com/v1/stickers/search?");
      expect((await res.json()).gifs[0].gifUrl).toBe("https://media.giphy.com/media/c/200w.webp");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});

describe("a GIPHY sticker in a thread", () => {
  const url = "https://media2.giphy.com/media/a/200w.webp";
  it("is a GIF message flagged as a sticker, on GIPHY's media host", () => {
    expect(readGiphySticker({ kind: "gif", body: url, metadata: { giphy_sticker: true, w: 200, h: 150 } })).toEqual({ url, w: 200, h: 150 });
  });
  it("without the flag, or unsent, or off GIPHY's hosts, it is not", () => {
    expect(readGiphySticker({ kind: "gif", body: url, metadata: { w: 200 } })).toBeNull();
    expect(readGiphySticker({ kind: "gif", body: url, metadata: { giphy_sticker: "yes" } })).toBeNull();
    expect(readGiphySticker({ kind: "gif", body: url, is_unsent: true, metadata: { giphy_sticker: true } })).toBeNull();
    expect(readGiphySticker({ kind: "image", body: url, metadata: { giphy_sticker: true } })).toBeNull();
    expect(readGiphySticker({ kind: "gif", body: "https://evil.example/x.webp", metadata: { giphy_sticker: true } })).toBeNull();
  });
  it("only GIPHY's media hosts count", () => {
    for (const u of ["https://media.giphy.com/a", "https://media4.giphy.com/a"]) expect(isGiphyMediaUrl(u), u).toBe(true);
    for (const u of ["http://media.giphy.com/a", "https://media.giphy.com.evil.io/a", "https://giphy.com/a", "https://media12.giphy.com/a", "not a url"]) {
      expect(isGiphyMediaUrl(u), u).toBe(false);
    }
  });
  it("is quoted as a sticker, and a plain GIF still as a GIF", () => {
    expect(msgSnippet({ kind: "gif", body: url, metadata: { giphy_sticker: true } })).toBe("Sticker");
    expect(msgSnippet({ kind: "gif", body: url })).toBe("GIF");
  });
});

describe("the rail", () => {
  it("GIPHY sits straight after Yours, only when asked for", () => {
    expect(railItems([], true, true).slice(0, 4).map((i) => i.kind === "shelf" ? i.shelf : i.kind)).toEqual(["recent", "favourites", "yours", "giphy"]);
    expect(railItems([], true).some((i) => i.kind === "giphy")).toBe(false);
  });
});

// ── Rendering ──────────────────────────────────────────────────────────

vi.mock("@/lib/api-guard", () => ({ guardApi: async () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
const kept = vi.hoisted(() => ({ calls: [] as unknown[][], answer: null as unknown, fake: false }));
vi.mock("@/lib/sticker-store", async (orig) => {
  const real = await orig<typeof import("@/lib/sticker-store")>();
  return {
  ...real,
  keepGiphySticker: (...a: Parameters<typeof real.keepGiphySticker>) => {
    if (!kept.fake) return real.keepGiphySticker(...a);
    kept.calls.push(a.slice(1));
    return Promise.resolve(kept.answer);
  },
  listMyStickers: async () => ({ ok: true, value: [] }),
  listRecentStickers: async () => ({ ok: true, value: [] }),
  listFavouriteStickers: async () => ({ ok: true, value: [] }),
  };
});
vi.mock("@/lib/sticker-pack-store", async (orig) => ({
  ...(await orig<typeof import("@/lib/sticker-pack-store")>()),
  listMyPacks: async () => ({ ok: true, value: [] }),
}));

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const settle = async () => { for (let k = 0; k < 6; k++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); };

describe("the GIPHY shelf", () => {
  // Each test starts with the shelf's in-session cache empty.
  beforeEach(() => { vi.resetModules(); });
  it("lists trending stickers; a tap sends that sticker's URL and size", async () => {
    const { GiphyStickers } = await import("@/components/stickers/GiphyStickers");
    const asked: string[] = [];
    const get = vi.fn(async (u: string) => { asked.push(u); return new Response(JSON.stringify({ gifs: shapeGiphy({ data: [sticker("t1"), sticker("t2")] }, "stickers") }), { status: 200 }); });
    const onPick = vi.fn();
    await act(async () => root.render(createElement(GiphyStickers, { onPick, get: get as unknown as typeof fetch })));
    await settle();
    expect(asked[0]).toBe("/api/gifs?type=stickers");
    const tiles = host.querySelectorAll("[data-giphy-grid] button");
    expect(tiles).toHaveLength(2);
    await act(async () => (tiles[1] as HTMLElement).click());
    expect(onPick).toHaveBeenCalledWith("https://media.giphy.com/media/t2/200w.webp", { w: 200, h: 150 });
    expect(host.textContent).toContain("Powered by GIPHY");
  });

  it("a dead service says so, rather than 'nothing found'", async () => {
    const { GiphyStickers } = await import("@/components/stickers/GiphyStickers");
    const get = vi.fn(async () => new Response("", { status: 502 }));
    await act(async () => root.render(createElement(GiphyStickers, { onPick: vi.fn(), get: get as unknown as typeof fetch })));
    await settle();
    expect(host.textContent).toContain("GIPHY isn't answering");
    expect(host.textContent).not.toContain("No stickers found");
  });

  it("no key is said plainly", async () => {
    const { fetchGiphyStickers } = await import("@/components/stickers/GiphyStickers");
    expect(await fetchGiphyStickers("", (async () => new Response("", { status: 503 })) as unknown as typeof fetch)).toEqual({ ok: false, reason: "no-key" });
    expect(await fetchGiphyStickers("", (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toEqual({ ok: false, reason: "failed" });
  });

  it("the drawer has a GIPHY button only when it can send one, and it opens the shelf", async () => {
    const { StickerDrawer } = await import("@/components/stickers/StickerDrawer");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ gifs: shapeGiphy({ data: [sticker("d1")] }, "stickers") }), { status: 200 })));
    try {
      const base = { currentUserId: "u", conversationId: "c", onSticker: vi.fn(), onGif: vi.fn() };
      await act(async () => root.render(createElement(StickerDrawer, base)));
      await settle();
      expect(host.querySelector('[aria-label="GIPHY stickers"]')).toBeNull();
      const onGiphySticker = vi.fn();
      await act(async () => root.render(createElement(StickerDrawer, { ...base, onGiphySticker })));
      await settle();
      const btn = host.querySelector('nav [aria-label="GIPHY stickers"]') as HTMLElement;
      expect(btn).not.toBeNull();
      await act(async () => btn.click());
      await settle();
      expect(btn.getAttribute("aria-pressed")).toBe("true");
      expect(btn.className).toContain("bg-white/[0.10]");
      await act(async () => (host.querySelector("[data-giphy-grid] button") as HTMLElement).click());
      expect(onGiphySticker).toHaveBeenCalledWith("https://media.giphy.com/media/d1/200w.webp", { w: 200, h: 150 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the thread wires it up (JSX can't be run here, so read with comments stripped)", () => {
  const src = (() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    return readFileSync("src/components/messages/RealChatView.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
      .replace(/\{\s*\}/g, "{}");
  })();
  it("the drawer's GIPHY sticker is sent as a flagged GIF", () => {
    expect(src).toMatch(/onGiphySticker=\{\(url, size\) => void sendGif\(url, size, true\)\}/);
    const body = src.slice(src.indexOf("async function sendGif("), src.indexOf("async function sendSticker("));
    expect(body.match(/\.\.\.\(asSticker \? GIPHY_STICKER_META : \{\}\)/g)).toHaveLength(2);
  });
  it("it is drawn as a sticker before the GIF bubble gets a chance to draw it", () => {
    const sticker = src.indexOf(") : readGiphySticker(m) ? (");
    const gif = src.indexOf(') : (m.kind === "gif" || m.kind === "image") && m.body ? (');
    expect(sticker).toBeGreaterThan(0);
    expect(gif).toBeGreaterThan(sticker);
  });
});

describe("keeping a GIPHY sticker (0238)", () => {
  const row = { id: "0b6c7a1e-0000-4000-8000-000000000001", path: "giphy/3o7TKSjRrfIPjeiVyM/200w.webp", edge: "clean", width: 200, height: 150 };

  it("reads which sticker and file a GIPHY URL is, in either URL shape", () => {
    expect(giphyKeyFromUrl("https://media2.giphy.com/media/3o7TKSjRrfIPjeiVyM/200w.webp?cid=abc&rid=200w.webp")).toEqual({ id: "3o7TKSjRrfIPjeiVyM", file: "200w.webp" });
    expect(giphyKeyFromUrl("https://media4.giphy.com/media/v1.Y2lkPTc5/3o7TKSjRrfIPjeiVyM/200w.webp")).toEqual({ id: "3o7TKSjRrfIPjeiVyM", file: "200w.webp" });
    for (const u of ["https://media.giphy.com/3o7TKSjRrfIPjeiVyM/200w.webp", "https://media.giphy.com/media/x/200w.svg", "https://media.giphy.com/media/a-b/200w.webp", "https://evil.example/media/a/200w.webp"]) {
      expect(giphyKeyFromUrl(u), u).toBeNull();
    }
  });

  it("a kept one reads as a sticker, drawn from GIPHY's CDN", () => {
    expect(readStickerRow(row)).toEqual(row);
    expect(stickerUrl("https://x.supabase.co", row.path)).toBe("https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/200w.webp");
    expect(giphyPathUrl("giphy/a/../x.webp")).toBeNull();
    for (const path of ["giphy/a/b/c.webp", "giphy/a/200w.svg", "giphy//200w.webp", "xgiphy/a/200w.webp"]) {
      expect(readStickerRow({ ...row, path }), path).toBeNull();
    }
    // an owned sticker still comes from storage
    const own = "00000000-0000-0000-0000-00000000000a/11111111-1111-1111-1111-111111111111.webp";
    expect(stickerUrl("https://x.supabase.co/", own)).toBe(`https://x.supabase.co/storage/v1/object/public/stickers/${own}`);
  });

  it("asks keep_giphy_sticker with the id, the file and the size, and reads the row back", async () => {
    const real = await vi.importActual<typeof import("@/lib/sticker-store")>("@/lib/sticker-store");
    const rpc = vi.fn(async () => ({ data: row, error: null }));
    const res = await real.keepGiphySticker({ rpc } as never, "https://media2.giphy.com/media/3o7TKSjRrfIPjeiVyM/200w.webp?cid=1", { w: 200, h: 150 });
    expect(rpc).toHaveBeenCalledWith("keep_giphy_sticker", { p_giphy_id: "3o7TKSjRrfIPjeiVyM", p_file: "200w.webp", p_width: 200, p_height: 150 });
    expect(res).toEqual({ ok: true, value: row });
  });

  it("a refusal is said, and a URL that isn't GIPHY's never reaches the server", async () => {
    const real = await vi.importActual<typeof import("@/lib/sticker-store")>("@/lib/sticker-store");
    const rpc = vi.fn(async () => ({ data: null, error: { message: "Rate limit" } }));
    expect(await real.keepGiphySticker({ rpc } as never, "https://media.giphy.com/media/abc/200w.webp", null)).toEqual({ ok: false, error: "Rate limit" });
    rpc.mockClear();
    expect((await real.keepGiphySticker({ rpc } as never, "https://evil.example/media/abc/200w.webp", null)).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("holding a GIPHY sticker keeps it and opens the sticker menu; a refusal is shown", async () => {
    vi.resetModules();
    const { StickerDrawer } = await import("@/components/stickers/StickerDrawer");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ gifs: shapeGiphy({ data: [sticker("h1")] }, "stickers") }), { status: 200 })));
    kept.fake = true;
    kept.calls = [];
    kept.answer = { ok: true, value: row };
    try {
      await act(async () => root.render(createElement(StickerDrawer, { currentUserId: "u", conversationId: "c", onSticker: vi.fn(), onGif: vi.fn(), onGiphySticker: vi.fn() })));
      await settle();
      await act(async () => (host.querySelector('nav [aria-label="GIPHY stickers"]') as HTMLElement).click());
      await settle();
      const tile = host.querySelector("[data-giphy-grid] button") as HTMLElement;
      await act(async () => { tile.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
      await settle();
      expect(kept.calls[0]).toEqual(["https://media.giphy.com/media/h1/200w.webp", { w: 200, h: 150 }]);
      expect([...host.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent)).toContain("Add to favourites");

      await act(async () => (host.querySelector('[aria-label="Close menu"]') as HTMLElement).click());
      kept.answer = { ok: false, error: "Slow down a little." };
      // A right-click again, as a mouse makes one: pointerdown, then contextmenu.
      const down = new MouseEvent("pointerdown", { bubbles: true });
      Object.defineProperty(down, "pointerType", { value: "mouse" });
      await act(async () => { tile.dispatchEvent(down); });
      await act(async () => { tile.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
      await settle();
      expect(host.querySelector('[role="alert"]')?.textContent).toBe("Slow down a little.");
      expect(host.querySelector('[role="menu"]')).toBeNull();
    } finally {
      kept.fake = false;
      vi.unstubAllGlobals();
    }
  });
});
