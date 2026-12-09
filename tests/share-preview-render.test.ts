// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { shareImage } from "@/lib/share/share-image";
import type { ShareCard } from "@/lib/share/share-card";

/*
 * Draws every kind of link preview for real (next/og), with storage stubbed:
 * each must come out a PNG, and fetch only the pictures it shows plus the
 * author's photo, nothing for the plain card. SHARE_PNG_DIR=/some/dir keeps
 * the pictures for looking at.
 */

// A 2 × 2 JPEG-typed PNG is enough for the renderer; the type header decides.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP4z8DwnwEIGBgY/jMwAAAqZwT8Ws8kXgAAAABJRU5ErkJggg==",
  "base64",
);
const author = { name: "Meera K", username: "meera.k", avatarUrl: "https://s/avatar.png", hue: 300 };

const cards: [string, ShareCard | null, string[]][] = [
  ["photo", { kind: "photo", picture: "https://s/post.png", author, line: "@meera.k · 128 hypes" }, ["https://s/avatar.png", "https://s/post.png"]],
  ["shot", { kind: "shot", picture: "https://s/cover.png", author }, ["https://s/avatar.png", "https://s/cover.png"]],
  ["shot-no-cover", { kind: "shot", picture: null, author: { ...author, avatarUrl: null } }, []],
  ["words", { kind: "words", text: "first week of college and i already have a favourite chai stall", author }, ["https://s/avatar.png"]],
  [
    "board",
    { kind: "board", pictures: ["https://s/1.png", "https://s/2.png"], title: "Goa trip", count: 12, author },
    ["https://s/avatar.png", "https://s/1.png", "https://s/2.png"],
  ],
  ["plain", null, []],
];

const realFetch = globalThis.fetch;
afterEach(() => vi.unstubAllGlobals());

describe("drawing a link preview", () => {
  for (const [name, card, expected] of cards) {
    it(`${name}: a 1200 × 630 PNG, fetching only what it shows`, async () => {
      const asked: string[] = [];
      vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
        // next/og loads its own wasm and fonts through fetch; only storage is stubbed.
        if (!String(url).startsWith("https://s/")) return realFetch(url, init);
        asked.push(String(url));
        // SHARE_SAMPLES=/dir draws real pictures from there, by file name.
        const sample = process.env.SHARE_SAMPLES ? readFileSync(`${process.env.SHARE_SAMPLES}/${String(url).slice(10)}`) : PIXEL;
        return new Response(sample, { headers: { "content-type": "image/png" } });
      });
      const res = await shareImage(card);
      const png = Buffer.from(await res.arrayBuffer());
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect(png.readUInt32BE(16)).toBe(1200);
      expect(png.readUInt32BE(20)).toBe(630);
      expect(res.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=3600, stale-while-revalidate=600");
      expect(asked.sort()).toEqual([...expected].sort());
      if (process.env.SHARE_PNG_DIR) writeFileSync(`${process.env.SHARE_PNG_DIR}/${name}.png`, png);
    }, 30_000);
  }
});
