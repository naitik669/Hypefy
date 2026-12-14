import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadShelves, phoneEmptyText, sendStickerTo } from "../apps/mobile/src/stickers/store";
import { emptyShelfText } from "@hypefy/core/sticker-rail";
import { UNKEPT_GIPHY_PREFIX, type Sticker } from "@hypefy/core/stickers";

/**
 * Sending a sticker from the phone: the drawer's shelves are read as the
 * web reads them, and a pick goes out the way the web's drawer sends it.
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

const A = "0b5a6a3e-1f2c-4d5e-8f90-123456789abc";
const B = "1c6b7b4f-2a3d-4e6f-9a01-23456789abcd";
const C = "2d7c8c5a-3b4e-4f70-8b12-3456789abcde";
const row = (id: string) => ({ id, path: `${A}/${id}.webp`, edge: "clean", width: 300, height: 300 });

type Call = { table?: string; fn?: string; args?: unknown; ops: [string, unknown[]][] };

function fake(answers: { messages?: unknown; stickers?: unknown; rpc?: Record<string, { data: unknown; error: { message: string } | null }>; refuse?: string }) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const answer = () =>
        answers.refuse === table
          ? { data: null, error: { message: `${table} refused` } }
          : { data: table === "messages" ? answers.messages ?? [] : answers.stickers ?? [], error: null };
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "is", "or", "order", "limit"]) {
        b[op] = (...a: unknown[]) => {
          call.ops.push([op, a]);
          return b;
        };
      }
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve(answer()).then(ok);
      return b;
    },
    rpc(fn: string, args?: unknown) {
      calls.push({ fn, args, ops: [] });
      return Promise.resolve(answers.rpc?.[fn] ?? { data: [], error: null });
    },
  };
  return { client, calls };
}

describe("the drawer's shelves", () => {
  it("Recent from what you sent, Favourites and packs from their functions, Yours from your live rows", async () => {
    const f = fake({
      messages: [
        { kind: "sticker", is_unsent: false, metadata: { sticker_id: B, path: `${A}/${B}.webp`, edge: "stroke", w: 10, h: 10 } },
        { kind: "sticker", is_unsent: false, metadata: { sticker_id: B, path: `${A}/${B}.webp`, edge: "stroke", w: 10, h: 10 } },
      ],
      stickers: [row(C)],
      rpc: { my_favourite_stickers: { data: [row(B)], error: null }, my_sticker_packs: { data: [], error: null } },
    });
    const out = await loadShelves(f.client as never, "me");
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.recent.map((s) => s.id)).toEqual([B]);
    expect(out.value.favourites.map((s) => s.id)).toEqual([B]);
    expect(out.value.yours.map((s) => s.id)).toEqual([C]);
    const recent = f.calls.find((c) => c.table === "messages")!;
    expect(recent.ops).toContainEqual(["eq", ["sender_id", "me"]]);
    expect(recent.ops).toContainEqual(["or", ["kind.eq.sticker,metadata->>giphy_sticker.eq.true"]]);
    expect(recent.ops).toContainEqual(["eq", ["is_unsent", false]]);
    const yours = f.calls.find((c) => c.table === "stickers")!;
    expect(yours.ops).toContainEqual(["eq", ["owner_id", "me"]]);
    expect(yours.ops).toContainEqual(["is", ["deleted_at", null]]);
    expect(f.calls.map((c) => c.fn).filter(Boolean)).toEqual(["my_favourite_stickers", "my_sticker_packs"]);
  });

  it("the web's reads, word for word", () => {
    const web = readFileSync("src/lib/sticker-store.ts", "utf8");
    expect(web).toContain('.or("kind.eq.sticker,metadata->>giphy_sticker.eq.true")');
    expect(web).toContain('const COLUMNS = "id, path, edge, width, height";');
    expect(readFileSync("apps/mobile/src/stickers/store.ts", "utf8")).toContain('const COLUMNS = "id, path, edge, width, height";');
  });

  for (const refused of ["messages", "stickers", "my_favourite_stickers", "my_sticker_packs"]) {
    it(`a refused read (${refused}) is said, never an empty shelf`, async () => {
      const f = fake(
        refused.startsWith("my_")
          ? { rpc: { [refused]: { data: null, error: { message: "no" } } } }
          : { refuse: refused },
      );
      expect((await loadShelves(f.client as never, "me")).ok).toBe(false);
    });
  }
});

describe("sending one", () => {
  const sticker: Sticker = { id: B, path: `${A}/${B}.webp`, edge: "stroke", width: 300, height: 200 };

  it("a sticker with a row goes through send_sticker", async () => {
    const f = fake({ rpc: { send_sticker: { data: { id: "m" }, error: null } } });
    expect(await sendStickerTo(f.client as never, "conv", sticker)).toEqual({ ok: true, value: null });
    expect(f.calls[0]).toMatchObject({ fn: "send_sticker", args: { p_conversation_id: "conv", p_sticker_id: B, p_forwarded: false } });
  });

  it("a GIPHY sticker never kept goes again as its flagged GIF", async () => {
    const f = fake({ rpc: { send_message: { data: { id: "m" }, error: null } } });
    const giphy: Sticker = { id: `${UNKEPT_GIPHY_PREFIX}giphy/abc123/giphy.webp`, path: "giphy/abc123/giphy.webp", edge: "clean", width: 200, height: 100 };
    expect((await sendStickerTo(f.client as never, "conv", giphy)).ok).toBe(true);
    expect(f.calls[0].fn).toBe("send_message");
    expect(f.calls[0].args).toMatchObject({ p_kind: "gif", p_metadata: { w: 200, h: 100, giphy_sticker: true } });
    expect(String((f.calls[0].args as { p_body: string }).p_body)).toMatch(/^https:\/\/media\d?\.giphy\.com\/media\/abc123\//);
  });

  it("a refusal is said", async () => {
    const f = fake({ rpc: { send_sticker: { data: null, error: { message: "blocked" } } } });
    expect(await sendStickerTo(f.client as never, "conv", sticker)).toEqual({ ok: false, error: "blocked" });
  });
});

describe("the drawer and the composer", () => {
  const DRAWER = code("apps/mobile/src/stickers/StickerDrawer.tsx");
  const THREAD = code("apps/mobile/app/messages/[id].tsx");

  it("one scroll in the web's section order, the rail lighting the one in view", () => {
    expect(DRAWER).toMatch(/drawerSections\(shelves\.packs\)/);
    expect(DRAWER).toMatch(/setActive\(\s*activeSection\(/);
  });

  it("selected is light grey, never lime", () => {
    expect(DRAWER).toMatch(/railOn: \{ backgroundColor: "rgba\(255,255,255,0\.10\)" \}/);
    expect(DRAWER).toMatch(/color=\{on \? "#e4e4e4" : palette\.muted\}/);
  });

  it("empty shelves say the web's words, except Yours, which has no Create here", () => {
    expect(phoneEmptyText({ kind: "recent" })).toBe(emptyShelfText({ kind: "recent" }));
    expect(phoneEmptyText({ kind: "yours" })).toBe("Make your first one on the web.");
  });

  it("the composer opens it and a pick is sent", () => {
    expect(THREAD).toMatch(/accessibilityLabel="Stickers"[\s\S]{0,120}onPress=\{\(\) => void openDrawer\(\)\}/);
    expect(THREAD).toMatch(/onPick=\{\(s\) => void sendSticker\(s\)\}/);
    expect(THREAD).toMatch(/await sendStickerTo\(supabase as never, id, sticker\)/);
    expect(THREAD).toMatch(/if \(!sent\.ok\) setSendError\("Couldn't send sticker\."\)/);
  });
});
