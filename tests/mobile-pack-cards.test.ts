import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { listMyPacks, packByCode, savePack, type StickerClient } from "../apps/mobile/src/stickers/store";
import { cardAddError, NO_PACK, packMaker, pageAction, pageAddError, railWith } from "../apps/mobile/src/stickers/packs";
import { readPack, type StickerPack } from "@hypefy/core/sticker-packs";

/**
 * Sticker packs on the phone: the card in a thread (the web's
 * PackCardBubble) and the pack's own page (PackPage). Before this the phone
 * wrote "Sent a sticker_pack — open it on the web". Reads and rules are
 * driven; the drawing and the wiring are read.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

const row = {
  id: "pk1",
  name: "Cats",
  code: "ABCDEFGH",
  audience: "link",
  cover_sticker_id: null,
  owner: { id: "u2", username: "mira", display_name: "Mira" },
  mine: false,
  saved: true,
  fresh: false,
  stickers: [],
};

function fake(answer: { data: unknown; error: { message: string } | null }) {
  const calls: [string, unknown][] = [];
  const client = {
    from: () => {
      throw new Error("no table reads here");
    },
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      calls.push([fn, args]);
      return answer;
    },
  } as unknown as StickerClient;
  return { client, calls };
}

describe("the pack reads", () => {
  it("your rail is my_sticker_packs, unreadable rows skipped", async () => {
    const { client, calls } = fake({ data: [row, { id: "bad" }], error: null });
    const r = await listMyPacks(client);
    expect(calls).toEqual([["my_sticker_packs", undefined]]);
    expect(r.ok && r.value.map((p) => p.id)).toEqual(["pk1"]);
  });

  it("a page reads sticker_pack_by_code; nothing back means no such pack", async () => {
    const got = fake({ data: row, error: null });
    const r = await packByCode(got.client, "ABCDEFGH");
    expect(got.calls).toEqual([["sticker_pack_by_code", { p_code: "ABCDEFGH" }]]);
    expect(r.ok && r.value?.id).toBe("pk1");
    const none = await packByCode(fake({ data: null, error: null }).client, "ABCDEFGH");
    expect(none).toEqual({ ok: true, value: null });
  });

  it("an unreadable pack is an error, not an empty page", async () => {
    const r = await packByCode(fake({ data: { id: "x" }, error: null }).client, "ABCDEFGH");
    expect(r).toEqual({ ok: false, error: "That pack couldn't be read." });
  });

  it("adding is save_sticker_pack with the code, and a refusal is handed back", async () => {
    const ok = fake({ data: { ...row, saved: true }, error: null });
    const r = await savePack(ok.client, "ABCDEFGH");
    expect(ok.calls).toEqual([["save_sticker_pack", { p_code: "ABCDEFGH" }]]);
    expect(r.ok && r.value.saved).toBe(true);
    expect(await savePack(fake({ data: row, error: { message: "No such pack" } }).client, "ABCDEFGH")).toEqual({
      ok: false,
      error: "No such pack",
    });
  });
});

describe("the pack rules", () => {
  const pack = readPack(row) as StickerPack;

  it("says a missing pack in the card's words and the page's", () => {
    expect(cardAddError("No such pack")).toBe("This pack isn't available any more.");
    expect(pageAddError("No such pack")).toBe(NO_PACK);
    expect(cardAddError("rate limited")).toBe("rate limited");
    expect(pageAddError("rate limited")).toBe("rate limited");
  });

  it("NO_PACK is the web's own words", () => {
    const web = readFileSync("src/components/stickers/PackFinder.tsx", "utf8").match(/export const NO_PACK = "([^"]+)"/);
    expect(web?.[1]).toBe(NO_PACK);
  });

  it("names the maker: you, a member of this chat, else nobody", () => {
    const names = (id: string) => (id === "u2" ? "Mira" : null);
    expect(packMaker("me", "me", names)).toBe("you");
    expect(packMaker("u2", "me", names)).toBe("Mira");
    expect(packMaker("u9", "me", names)).toBeNull();
  });

  it("the page's button follows the pack's own answer", () => {
    expect(pageAction({ mine: true, saved: false })).toBe("mine");
    // Yours wins over saved: the web checks mine first.
    expect(pageAction({ mine: true, saved: true })).toBe("mine");
    expect(pageAction({ mine: false, saved: true })).toBe("added");
    expect(pageAction({ mine: false, saved: false })).toBe("add");
  });

  it("adding replaces the pack on the rail rather than doubling it", () => {
    const rail = railWith([pack], { ...pack, fresh: true });
    expect(rail).toHaveLength(1);
    expect(rail[0].fresh).toBe(true);
    expect(railWith([], pack)).toEqual([pack]);
  });
});

describe("the thread draws a pack card", () => {
  const thread = code("apps/mobile/app/messages/[id].tsx");
  const bubble = thread.slice(thread.indexOf("function Bubble("));

  it("reads your packs only once the thread holds a card", () => {
    expect(thread).toMatch(/const hasPackCards = \(messages \?\? \[\]\)\.some\(\(m\) => m\.kind === "sticker_pack"\);/);
    expect(thread).toMatch(/if \(!hasPackCards\) return;\s*let live = true;\s*void listMyPacks\(supabase as never\)/);
  });

  it("works the button out for whoever is reading, from the rail", () => {
    expect(thread).toMatch(/state: packCardState\(card, me, packRail\)/);
    expect(thread).toMatch(/onAdd: \(\) => void addPackFromCard\(item\.id, card\.code\)/);
  });

  it("adds without leaving the chat, the error on the card", () => {
    const add = thread.slice(thread.indexOf("async function addPackFromCard"), thread.indexOf("async function addPackFromCard") + 600);
    expect(add).toMatch(/const res = await savePack\(supabase as never, code\);/);
    expect(add).toMatch(/\[msgId\]: cardAddError\(res\.error\)/);
    expect(add).toMatch(/setPackRail\(\(rail\) => railWith\(rail, res\.value\)\)/);
  });

  it("returns the card before the web fallback, and the art opens the pack's page", () => {
    const at = bubble.indexOf("<PackCardBubble");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(bubble.indexOf("open it on the web"));
    expect(bubble).toMatch(/onOpen=\{\(\) => router\.push\(\{ pathname: "\/stickers\/p\/\[code\]", params: \{ code: packCard\.code \} \}\)\}/);
  });

  it("puts the card's time under it", () => {
    const below = thread.slice(thread.indexOf("function TIME_BELOW_HERE"));
    expect(below.slice(0, 600)).toMatch(/if \(readPackCard\([^)]*\)\) return true;/);
  });
});

describe("the pack page", () => {
  const page = code("apps/mobile/app/stickers/p/[code].tsx");

  it("opens by the normalised code, and says when none opens", () => {
    expect(page).toMatch(/const code = normalisePackCode\(raw \?\? ""\);/);
    expect(page).toMatch(/useState<Loaded \| null>\(code \? null : \{ kind: "none" \}\)/);
    expect(page).toMatch(/<Notice title="This pack can't be opened" text=\{NO_PACK\} \/>/);
  });

  it("adds with save_sticker_pack and words a refusal as the web page does", () => {
    expect(page).toMatch(/const res = await savePack\(supabase as never, pack\.code\);/);
    expect(page).toMatch(/if \(!res\.ok\) return setAddError\(pageAddError\(res\.error\)\);/);
  });

  it("reports the pack, not its maker, and only when it is not yours", () => {
    expect(page).toMatch(/target=\{\{ type: "sticker_pack", id: state\.pack\.id/);
    expect(page).toMatch(/onReport=\{me && !state\.pack\.mine \?/);
  });

  it("hands out no link: /stickers/p/ is behind the invite wall", () => {
    expect(page).not.toMatch(/packLink\(|Share\.share|stickers\/p\/\$\{/);
  });
});
