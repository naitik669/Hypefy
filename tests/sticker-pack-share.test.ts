import { describe, it, expect } from "vitest";
import {
  PACK_CARD_BUTTON,
  PACK_HOSTS,
  codeFromScan,
  packCardLine,
  packCardState,
  readPackCard,
} from "@hypefy/core/sticker-packs";
import { packByCode, savePack, sendPack } from "@/lib/sticker-pack-store";

/** Sharing a pack (0224's send_sticker_pack, save_sticker_pack, sticker_pack_by_code). */

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const C = "00000000-0000-0000-0000-00000000000c";
const PACK = "aaaaaaaa-0000-0000-0000-000000000001";
const pic = (n: number) => ({ id: `0000000${n}-0000-0000-0000-000000000000`, path: `${A}/0000000${n}-0000-0000-0000-000000000000.webp`, edge: "stroke", w: 10, h: 12 });
const msg = (over: Record<string, unknown> = {}, m: Record<string, unknown> = {}) => ({
  kind: "sticker_pack",
  is_unsent: false,
  metadata: { pack_id: PACK, code: "K7Q2M9XD", name: "Soft hours", count: 4, owner_id: A, cover: [pic(1), pic(2), pic(3)], ...over },
  ...m,
});

describe("the card a message carries", () => {
  it("reads send_sticker_pack's metadata, cover pictures included", () => {
    const card = readPackCard(msg())!;
    expect(card).toMatchObject({ packId: PACK, code: "K7Q2M9XD", name: "Soft hours", count: 4, ownerId: A });
    expect(card.cover.map((s) => [s.id, s.width, s.height])).toEqual([1, 2, 3].map((n) => [pic(n).id, 10, 12]));
  });

  it("is not a card when it is another kind, unsent, or missing what it needs", () => {
    expect(readPackCard(msg({}, { kind: "sticker" }))).toBeNull();
    expect(readPackCard(msg({}, { is_unsent: true }))).toBeNull();
    expect(readPackCard(msg({ code: "K7Q2M9X0" }))).toBeNull();
    expect(readPackCard(msg({ owner_id: undefined }))).toBeNull();
    expect(readPackCard(msg({ pack_id: 7 }))).toBeNull();
    expect(readPackCard({ kind: "sticker_pack", metadata: null })).toBeNull();
  });

  it("skips a cover picture it cannot read, and counts what it has when the count is missing", () => {
    const card = readPackCard(msg({ cover: [pic(1), { id: "x" }], count: undefined }))!;
    expect(card.cover).toHaveLength(1);
    expect(card.count).toBe(1);
  });
});

describe("the card's button is worked out per viewer, never from the message", () => {
  const card = readPackCard(msg())!;
  const saved = [{ id: PACK, mine: false, saved: true }];

  it("the same message reads three ways on three screens", () => {
    expect(packCardState(card, A, [])).toBe("mine");
    expect(packCardState(card, B, [])).toBe("add");
    expect(packCardState(card, C, saved)).toBe("added");
  });

  it("the maker sees Yours already even before their rail has loaded", () => {
    expect(packCardState(card, A, saved)).toBe("mine");
  });

  it("another pack on the rail does not count", () => {
    expect(packCardState(card, B, [{ id: "other", mine: false, saved: true }])).toBe("add");
  });

  it("signed out, nobody is the maker", () => {
    expect(packCardState(card, null, [])).toBe("add");
  });

  it("the words on the button", () => {
    expect(PACK_CARD_BUTTON).toEqual({ mine: "Yours already", added: "In your stickers", add: "Add pack" });
    expect(packCardLine(4, "you")).toBe("Sticker pack · 4 · by you");
    expect(packCardLine(4, null)).toBe("Sticker pack · 4");
  });
});

describe("what a scan reads", () => {
  const hosts = [...PACK_HOSTS, "localhost:3000"];

  it("takes the pack's link from a host we serve, however the code is cased", () => {
    expect(codeFromScan("https://app.hypefy.chat/stickers/p/K7Q2M9XD", hosts)).toBe("K7Q2M9XD");
    expect(codeFromScan("https://app.hypefy.chat/stickers/p/k7q2-m9xd/", hosts)).toBe("K7Q2M9XD");
    expect(codeFromScan("http://localhost:3000/stickers/p/K7Q2M9XD", hosts)).toBe("K7Q2M9XD");
  });

  it("takes a bare code", () => {
    expect(codeFromScan(" k7q2 m9xd ", hosts)).toBe("K7Q2M9XD");
  });

  it("refuses a look-alike link on someone else's site", () => {
    expect(codeFromScan("https://hypefy.chat.evil.example/stickers/p/K7Q2M9XD", hosts)).toBeNull();
    expect(codeFromScan("https://evil.example/stickers/p/K7Q2M9XD", hosts)).toBeNull();
  });

  it("refuses other pages, other schemes, and codes with a misread character", () => {
    expect(codeFromScan("https://app.hypefy.chat/u/aman", hosts)).toBeNull();
    expect(codeFromScan("https://app.hypefy.chat/stickers/p/K7Q2M9XD/extra", hosts)).toBeNull();
    expect(codeFromScan("javascript:alert(1)//stickers/p/K7Q2M9XD", hosts)).toBeNull();
    expect(codeFromScan("https://app.hypefy.chat/stickers/p/K7Q2M9X0", hosts)).toBeNull();
    expect(codeFromScan("hello", hosts)).toBeNull();
  });
});

function fake(answer: { data: unknown; error: { message: string } | null }) {
  const calls: unknown[][] = [];
  const client = { rpc: async (...a: unknown[]) => { calls.push(["rpc", ...a]); return answer; } };
  return { client: client as never, calls };
}
const packJson = { id: PACK, name: "Soft hours", code: "K7Q2M9XD", audience: "link", owner: { id: A }, mine: false, saved: true, stickers: [] };

describe("the share calls", () => {
  it("a code that opens nothing is null, not a failure; a refusal is a failure", async () => {
    const f = fake({ data: null, error: null });
    expect(await packByCode(f.client, "K7Q2M9XD")).toEqual({ ok: true, value: null });
    expect(f.calls).toEqual([["rpc", "sticker_pack_by_code", { p_code: "K7Q2M9XD" }]]);
    expect(await packByCode(fake({ data: null, error: { message: "denied" } }).client, "K7Q2M9XD")).toEqual({ ok: false, error: "denied" });
    expect((await packByCode(fake({ data: packJson, error: null }).client, "K7Q2M9XD")).ok).toBe(true);
    expect((await packByCode(fake({ data: { junk: 1 }, error: null }).client, "K7Q2M9XD")).ok).toBe(false);
  });

  it("adding names the code and hands back the pack as the server has it", async () => {
    const f = fake({ data: packJson, error: null });
    expect(await savePack(f.client, "K7Q2M9XD")).toMatchObject({ ok: true, value: { id: PACK, saved: true } });
    expect(f.calls).toEqual([["rpc", "save_sticker_pack", { p_code: "K7Q2M9XD" }]]);
    expect(await savePack(fake({ data: null, error: { message: "No such pack" } }).client, "K7Q2M9XD")).toEqual({ ok: false, error: "No such pack" });
  });

  it("sending names the chat and the pack, and reports a refusal", async () => {
    const f = fake({ data: {}, error: null });
    expect(await sendPack(f.client, "conv", PACK)).toEqual({ ok: true, value: null });
    expect(f.calls).toEqual([["rpc", "send_sticker_pack", { p_conversation_id: "conv", p_pack_id: PACK }]]);
    expect(await sendPack(fake({ data: null, error: { message: "Only the person who made this pack can send it." } }).client, "c", PACK))
      .toEqual({ ok: false, error: "Only the person who made this pack can send it." });
  });
});

describe("a reported pack reaches the queue", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (p: string) => readFileSync(p, "utf8");
  it("the queue names the pack, links it by its code, and takes it down through 0225", () => {
    const q = read("src/components/admin/ReportsQueue.tsx");
    expect(q).toMatch(/case "sticker_pack": return r\.packCode \? `\/stickers\/p\/\$\{r\.packCode\}` : null;/);
    expect(q).toMatch(/r\.targetType === "sticker_pack"\s*\? await supabase\.rpc\("admin_remove_sticker_pack"/);
    expect(q).toMatch(/REMOVABLE = new Set\(\[[^\]]*"sticker_pack"/);
    const page = read("src/app/(app)/admin/reports/page.tsx");
    expect(page).toMatch(/tolerate\(await supabase\.rpc\("admin_sticker_packs", \{ p_ids: packIds \}\)/);
    expect(page).toMatch(/authorById\.set\(p\.id, p\.owner_id\)/);
  });

  it("the report sheet knows a pack", async () => {
    const { REPORT_LABELS } = await import("@hypefy/core/safety");
    expect(REPORT_LABELS.sticker_pack).toBe("sticker pack");
    expect(read("supabase/migrations/0224_sticker_packs.sql")).toMatch(/'conversation', 'sticker_pack'\)\)/);
  });
});
