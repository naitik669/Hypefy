import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { GIFS_PATH, gifsQueryPath, GIF_CATEGORIES } from "@hypefy/core/gif-search";
import { gifColumns, readGifs, searchGifs, sendGifTo, type GifFetch, type PhoneGif } from "../apps/mobile/src/stickers/gifs";

/**
 * GIF search on the phone (14 Dec 2026): the drawer's GIFs tab, as the
 * web's GifPicker. Driven, not read: the request is made through a fake
 * transport and the send through a fake client.
 */

const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const read = (p: string) => strip(readFileSync(p, "utf8"));

const gif = (over: Partial<PhoneGif> = {}): Record<string, unknown> => ({
  id: "g1",
  gifUrl: "https://media.giphy.com/g1.gif",
  previewUrl: "https://media.giphy.com/g1.webp",
  width: 200,
  height: 100,
  sentWidth: 400,
  sentHeight: 200,
  title: "wave",
  ...over,
});

function transport(answer: { status: number; body?: unknown } | Error) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch: GifFetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    if (answer instanceof Error) throw answer;
    return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body };
  };
  return { fetch, calls };
}

describe("searchGifs asks the site with the phone's access token", () => {
  it("a search goes to /api/gifs?q=, carrying Bearer <token>", async () => {
    const t = transport({ status: 200, body: { gifs: [gif()] } });
    const page = await searchGifs({ fetch: t.fetch, origin: "https://app.hypefy.chat", token: "tok", query: " cat dance " });
    expect(t.calls).toEqual([
      { url: "https://app.hypefy.chat/api/gifs?q=cat%20dance", headers: { authorization: "Bearer tok" } },
    ]);
    expect(page).toEqual({ gifs: [gif()], keyMissing: false, failed: false });
  });

  it("a blank query is trending", async () => {
    const t = transport({ status: 200, body: { gifs: [] } });
    await searchGifs({ fetch: t.fetch, origin: "https://x.test", token: "tok", query: "  " });
    expect(t.calls[0].url).toBe("https://x.test/api/gifs");
    expect(gifsQueryPath("")).toBe(GIFS_PATH);
  });

  it("without a session it does not ask, and says it failed", async () => {
    const t = transport({ status: 200, body: { gifs: [gif()] } });
    const page = await searchGifs({ fetch: t.fetch, origin: "https://x.test", token: null, query: "hi" });
    expect(t.calls).toEqual([]);
    expect(page.failed).toBe(true);
  });

  it("503 is the missing key, other errors and a thrown fetch are 'not loading', never an empty search", async () => {
    for (const [answer, want] of [
      [{ status: 503 }, { keyMissing: true, failed: false }],
      [{ status: 401 }, { keyMissing: false, failed: true }],
      [{ status: 502 }, { keyMissing: false, failed: true }],
      [new Error("offline"), { keyMissing: false, failed: true }],
    ] as const) {
      const t = transport(answer);
      const page = await searchGifs({ fetch: t.fetch, origin: "https://x.test", token: "tok", query: "hi" });
      expect(page).toEqual({ gifs: [], ...want });
    }
  });
});

describe("readGifs keeps only results it could send", () => {
  it("drops anything without an id or an https body and thumbnail", () => {
    const out = readGifs({
      gifs: [gif(), gif({ id: "g2", gifUrl: "http://plain/g.gif" }), gif({ id: "g3", previewUrl: "javascript:x" }), { gifUrl: "https://a" }, null],
    });
    expect(out.map((g) => g.id)).toEqual(["g1"]);
    expect(readGifs(null)).toEqual([]);
    expect(readGifs({ gifs: "nope" })).toEqual([]);
  });

  it("a missing size reads as 0, not NaN", () => {
    const [g] = readGifs({ gifs: [gif({ width: undefined as never, sentHeight: "12" as never })] });
    expect(g.width).toBe(0);
    expect(g.sentHeight).toBe(0);
  });
});

describe("sendGifTo sends as the web's sendGif does", () => {
  const client = (answer: { data: unknown; error: unknown }) => {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    return {
      calls,
      c: { from: () => { throw new Error("no table reads"); }, rpc: async (fn: string, args?: Record<string, unknown>) => { calls.push([fn, args]); return answer; } },
    };
  };

  it("kind gif, the GIF's URL as the body, and its sent size", async () => {
    const k = client({ data: { id: "m1" }, error: null });
    const r = await sendGifTo(k.c as never, "conv-1", readGifs({ gifs: [gif()] })[0]);
    expect(r).toEqual({ ok: true, value: null });
    expect(k.calls).toEqual([
      ["send_message", { p_conversation_id: "conv-1", p_body: "https://media.giphy.com/g1.gif", p_kind: "gif", p_metadata: { w: 400, h: 200 } }],
    ]);
  });

  it("no size, no metadata keys", async () => {
    const k = client({ data: { id: "m1" }, error: null });
    await sendGifTo(k.c as never, "c", readGifs({ gifs: [gif({ sentWidth: 0, sentHeight: 0 })] })[0]);
    expect(k.calls[0][1]?.p_metadata).toEqual({});
  });

  it("a refusal, or no row back, is a failure the screen shows", async () => {
    for (const answer of [{ data: null, error: { message: "nope" } }, { data: null, error: null }]) {
      const k = client(answer);
      expect(await sendGifTo(k.c as never, "c", readGifs({ gifs: [gif()] })[0])).toEqual({ ok: false, error: "Couldn't send GIF." });
    }
  });
});

describe("the grid", () => {
  it("is three columns, each GIF in the shortest by its shape", () => {
    const tall = readGifs({ gifs: [gif({ id: "a", width: 100, height: 300 })] })[0];
    const wide = (id: string) => readGifs({ gifs: [gif({ id, width: 300, height: 100 })] })[0];
    const cols = gifColumns([tall, wide("b"), wide("c"), wide("d"), wide("e")]);
    expect(cols.map((c) => c.map((g) => g.id))).toEqual([["a"], ["b", "d"], ["c", "e"]]);
  });
});

describe("the drawer and the thread", () => {
  const pane = read("apps/mobile/src/stickers/GifPane.tsx");
  const drawer = read("apps/mobile/src/stickers/StickerDrawer.tsx");
  const thread = read("apps/mobile/app/messages/[id].tsx");

  it("the chips are the web's categories, less Faves (see GifPane)", () => {
    expect(pane).toMatch(/const CHIPS = GIF_CATEGORIES\.filter\(\(c\) => c\.id !== "faves"\)/);
    expect(GIF_CATEGORIES.map((c) => c.id)).toContain("faves");
    expect(pane).toMatch(/CHIPS\.map\(/);
  });

  it("the drawer has the web's Stickers | GIFs switch, and GIFs is the pane", () => {
    expect(drawer).toMatch(/\(\["stickers", "gifs"\] as const\)\.map/);
    expect(drawer).toMatch(/tab === "gifs" \? \(\s*<GifPane ask=\{askGifs\} onPick=\{onGif\} \/>/);
  });

  it("the thread asks with its session's token and the site's origin, and sends what is picked", () => {
    expect(thread).toMatch(/searchGifs\(\{ fetch: fetch as unknown as GifFetch, origin: siteOrigin\(\), token: session\?\.access_token \?\? null, query \}\)/);
    expect(thread).toMatch(/askGifs=\{askGifs\}/);
    expect(thread).toMatch(/onGif=\{\(g\) => void sendGif\(g\)\}/);
    expect(thread).toMatch(/const sent = await sendGifTo\(supabase as never, id, gif\);/);
    expect(thread).toMatch(/if \(!sent\.ok\) setSendError\(sent\.error\);/);
  });
});
