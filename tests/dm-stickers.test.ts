// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  DEFAULT_STICKER_EDGE,
  isStickerEdge,
  readSticker,
  readStickerRow,
  recentStickers,
  stickerFit,
  stickerTilt,
  stickerUrl,
} from "@hypefy/core/stickers";
import { forwardSticker, listFavouriteStickers, listMyStickers, listRecentStickers, saveSticker, sendSticker, setStickerFavourite } from "@/lib/sticker-store";
import { msgSnippet } from "@/lib/chat-thread";

/**
 * Stickers in a conversation, T1 (0220).
 *
 * A sticker is a picture and one choice — how its edge is drawn. No name.
 * The server decides where a sticker message's picture is; the client only
 * says which sticker.
 */

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
/** Comments out, so nothing below can be satisfied by prose. */
const strip = (s: string) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*(--|\/\/).*$/gm, "")
    .replace(/\s--\s.*$/gm, "");

const UID = "11111111-2222-3333-4444-555555555555";
const CONVO = "99999999-8888-7777-6666-555555555555";
const SID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const PATH = `${UID}/99999999-8888-7777-6666-555555555555.webp`;

const stickerMsg = (over: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({
  kind: "sticker",
  is_unsent: false,
  metadata: { sticker_id: SID, path: PATH, edge: "clean", w: 300, h: 200, ...meta },
  ...over,
});

// ── Reading the shapes ──────────────────────────────────────────────────

describe("reading a sticker off a message", () => {
  it("everything comes from the metadata send_sticker wrote", () => {
    expect(readSticker(stickerMsg())).toEqual({ id: SID, path: PATH, edge: "clean", width: 300, height: 200 });
  });

  it("anything else reads as not a sticker, rather than throwing", () => {
    expect(readSticker({ kind: "gif", metadata: stickerMsg().metadata })).toBe(null);
    expect(readSticker({ kind: "sticker", metadata: null })).toBe(null);
    expect(readSticker({ kind: "sticker", metadata: "nonsense" })).toBe(null);
    expect(readSticker(stickerMsg({}, { path: "https://evil.example/x.png" }))).toBe(null);
    expect(readSticker(stickerMsg({}, { path: `${UID}/../other.png` }))).toBe(null);
    expect(readSticker(stickerMsg({}, { w: 0 }))).toBe(null);
    expect(readSticker(stickerMsg({}, { h: "200" }))).toBe(null);
    expect(readSticker(stickerMsg({}, { sticker_id: 7 }))).toBe(null);
  });

  it("an unsent sticker shows nothing", () => {
    expect(readSticker(stickerMsg({ is_unsent: true }))).toBe(null);
  });

  it("an edge it does not know is drawn the default way, and the default is stroke", () => {
    expect(DEFAULT_STICKER_EDGE).toBe("stroke");
    expect(readSticker(stickerMsg({}, { edge: "glitter" }))?.edge).toBe("stroke");
    expect(readSticker(stickerMsg({}, { edge: "stroke" }))?.edge).toBe("stroke");
    expect(isStickerEdge("clean")).toBe(true);
    expect(isStickerEdge("shadow")).toBe(false);
  });

  it("a table row reads the same way", () => {
    expect(readStickerRow({ id: SID, path: PATH, edge: "clean", width: 10, height: 20 })).toEqual({
      id: SID, path: PATH, edge: "clean", width: 10, height: 20,
    });
    expect(readStickerRow(null)).toBe(null);
  });
});

describe("where its picture is", () => {
  it("the public object URL in the stickers bucket", () => {
    expect(stickerUrl("https://x.supabase.co/", PATH)).toBe(
      `https://x.supabase.co/storage/v1/object/public/stickers/${PATH}`,
    );
  });
});

describe("the tilt in the thread", () => {
  it("is the same every time for the same message", () => {
    expect(stickerTilt("m-1")).toBe(stickerTilt("m-1"));
  });

  it("stays inside ±3 degrees", () => {
    for (let i = 0; i < 2000; i++) {
      const t = stickerTilt(`id-${i}-${i * 7}`);
      expect(t).toBeGreaterThanOrEqual(-3);
      expect(t).toBeLessThanOrEqual(3);
    }
  });

  it("is actually scattered: both directions, and not all the same", () => {
    const tilts = Array.from({ length: 200 }, (_, i) => stickerTilt(crypto.randomUUID() + i));
    expect(tilts.some((t) => t < -1.5)).toBe(true);
    expect(tilts.some((t) => t > 1.5)).toBe(true);
    expect(new Set(tilts).size).toBeGreaterThan(20);
  });
});

describe("the size it is stored at", () => {
  it("shrinks the longer side to 512", () => {
    expect(stickerFit(2048, 1024)).toEqual({ width: 512, height: 256 });
    expect(stickerFit(1000, 4000)).toEqual({ width: 128, height: 512 });
  });

  it("never enlarges", () => {
    expect(stickerFit(200, 100)).toEqual({ width: 200, height: 100 });
  });

  it("a picture with no size has none", () => {
    expect(stickerFit(0, 100)).toEqual({ width: 0, height: 0 });
  });
});

describe("Recent", () => {
  it("is each sticker once, newest first, unsent ones left out", () => {
    const A = "a0000000-0000-0000-0000-000000000000";
    const B = "b0000000-0000-0000-0000-000000000000";
    const rows = [
      stickerMsg({}, { sticker_id: A }),
      stickerMsg({ is_unsent: true }, { sticker_id: B }),
      stickerMsg({}, { sticker_id: A }),
      stickerMsg({}, { sticker_id: B }),
      { kind: "text", metadata: null },
    ];
    expect(recentStickers(rows).map((s) => s.id)).toEqual([A, B]);
  });

  it("stops at the limit", () => {
    const rows = Array.from({ length: 30 }, (_, i) =>
      stickerMsg({}, { sticker_id: `${String(i).padStart(8, "0")}-0000-0000-0000-000000000000` }),
    );
    expect(recentStickers(rows, 5)).toHaveLength(5);
  });
});

describe("what a sticker is called where it cannot be drawn", () => {
  it("a quoted reply says Sticker, never a path", () => {
    expect(msgSnippet({ kind: "sticker", body: null })).toBe("Sticker");
  });

  it("the inbox and the in-app toast both say sent a sticker", () => {
    // The inbox's verbs moved to core (inbox-preview, shared with the phone);
    // the file the line is read from moved with them, nothing else did.
    for (const f of ["packages/core/src/inbox-preview.ts", "src/components/messages/InAppNotifier.tsx"]) {
      expect(strip(read(f))).toMatch(/\n\s*sticker: "sent a sticker",/);
    }
  });
});

// ── The calls, driven with a fake client ────────────────────────────────

type Call = { op: string; args: unknown[] };

/** A Supabase client that records what is asked of it and answers as told. */
function fakeClient(answers: {
  select?: { data: unknown; error: { message: string } | null };
  insert?: { data: unknown; error: { message: string } | null };
  upload?: { error: { message: string } | null };
  rpc?: { data: unknown; error: { message: string } | null };
}) {
  const calls: Call[] = [];
  const chain = (final: () => unknown) => {
    const q: Record<string, unknown> = {};
    for (const op of ["select", "eq", "or", "is", "order", "limit", "insert", "single"]) {
      q[op] = (...args: unknown[]) => {
        calls.push({ op, args });
        return q;
      };
    }
    q.then = (res: (v: unknown) => void) => res(final());
    return q;
  };
  const client = {
    from: (table: string) => {
      calls.push({ op: "from", args: [table] });
      let inserting = false;
      const q = chain(() => (inserting ? answers.insert : answers.select));
      const insert = q.insert as (...a: unknown[]) => unknown;
      q.insert = (...a: unknown[]) => { inserting = true; return insert(...a); };
      return q;
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (...args: unknown[]) => { calls.push({ op: "upload", args: [bucket, ...args] }); return answers.upload ?? { error: null }; },
        remove: async (...args: unknown[]) => { calls.push({ op: "remove", args: [bucket, ...args] }); return { error: null }; },
      }),
    },
    rpc: async (...args: unknown[]) => { calls.push({ op: "rpc", args }); return answers.rpc; },
  };
  return { client: client as never, calls };
}

const row = { id: SID, path: PATH, edge: "stroke", width: 300, height: 200 };

describe("listing your stickers", () => {
  it("asks for your own, not deleted, newest first", async () => {
    const { client, calls } = fakeClient({ select: { data: [row], error: null } });
    const got = await listMyStickers(client, UID);
    expect(got).toEqual({ ok: true, value: [readStickerRow(row)] });
    expect(calls).toContainEqual({ op: "from", args: ["stickers"] });
    expect(calls).toContainEqual({ op: "eq", args: ["owner_id", UID] });
    expect(calls).toContainEqual({ op: "is", args: ["deleted_at", null] });
    expect(calls).toContainEqual({ op: "order", args: ["created_at", { ascending: false }] });
  });

  it("a refused read is a failure, never an empty list", async () => {
    const { client } = fakeClient({ select: { data: null, error: { message: "permission denied" } } });
    expect(await listMyStickers(client, UID)).toEqual({ ok: false, error: "permission denied" });
  });

  it("Recent reads your own sticker messages, and a refusal is a failure too", async () => {
    const ok = fakeClient({ select: { data: [stickerMsg()], error: null } });
    const got = await listRecentStickers(ok.client, UID);
    expect(got.ok && got.value.map((s) => s.id)).toEqual([SID]);
    expect(ok.calls).toContainEqual({ op: "from", args: ["messages"] });
    expect(ok.calls).toContainEqual({ op: "eq", args: ["sender_id", UID] });
    // Your sticker messages, and GIPHY stickers you sent (13 Dec).
    expect(ok.calls).toContainEqual({ op: "or", args: ["kind.eq.sticker,metadata->>giphy_sticker.eq.true"] });

    const bad = fakeClient({ select: { data: null, error: { message: "nope" } } });
    expect(await listRecentStickers(bad.client, UID)).toEqual({ ok: false, error: "nope" });
  });
});

describe("saving a sticker", () => {
  const webp = new Blob([new Uint8Array(10)], { type: "image/webp" });

  it("uploads under your own folder with an unguessable name, then writes the row", async () => {
    const { client, calls } = fakeClient({ insert: { data: row, error: null } });
    const got = await saveSticker(client, UID, webp, "clean", { width: 300, height: 200 });
    expect(got.ok).toBe(true);
    const up = calls.find((c) => c.op === "upload")!;
    expect(up.args[0]).toBe("stickers");
    expect(up.args[1]).toMatch(new RegExp(`^${UID}/[0-9a-f-]{36}\\.webp$`));
    const ins = calls.find((c) => c.op === "insert")!;
    expect(ins.args[0]).toEqual({ owner_id: UID, path: up.args[1], edge: "clean", width: 300, height: 200 });
    // No name, anywhere.
    expect(Object.keys(ins.args[0] as object)).not.toContain("name");
  });

  it("records which cutter made it as the file's metadata, and nothing when unknown", async () => {
    const a = fakeClient({ insert: { data: row, error: null } });
    await saveSticker(a.client, UID, webp, "clean", { width: 1, height: 1 }, { via: "server", model: "m1" });
    const opts = a.calls.find((c) => c.op === "upload")!.args[3] as { metadata?: unknown };
    expect(opts.metadata).toEqual({ cut_via: "server", cut_model: "m1" });

    const b = fakeClient({ insert: { data: row, error: null } });
    await saveSticker(b.client, UID, webp, "clean", { width: 1, height: 1 });
    const none = b.calls.find((c) => c.op === "upload")!.args[3] as { metadata?: unknown };
    expect(none).not.toHaveProperty("metadata");
  });

  it("takes the file back out when the row is refused", async () => {
    const { client, calls } = fakeClient({ insert: { data: null, error: { message: "denied" } } });
    const got = await saveSticker(client, UID, webp, "stroke", { width: 1, height: 1 });
    expect(got).toEqual({ ok: false, error: "denied" });
    const up = calls.find((c) => c.op === "upload")!;
    expect(calls).toContainEqual({ op: "remove", args: ["stickers", [up.args[1]]] });
  });

  it("a refused upload writes no row", async () => {
    const { client, calls } = fakeClient({ upload: { error: { message: "too big" } } });
    expect(await saveSticker(client, UID, webp, "stroke", { width: 1, height: 1 })).toEqual({ ok: false, error: "too big" });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("a JPEG is refused before anything is uploaded — its background would turn black", async () => {
    const { client, calls } = fakeClient({});
    const jpg = new Blob([new Uint8Array(10)], { type: "image/jpeg" });
    expect((await saveSticker(client, UID, jpg, "stroke", { width: 1, height: 1 })).ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("so is a file over the bucket's 1 MB", async () => {
    const { client, calls } = fakeClient({});
    const big = new Blob([new Uint8Array(1024 * 1024 + 1)], { type: "image/png" });
    expect((await saveSticker(client, UID, big, "stroke", { width: 1, height: 1 })).ok).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe("sending a sticker", () => {
  it("says which sticker and nothing about its file", async () => {
    const { client, calls } = fakeClient({ rpc: { data: { id: "m1" }, error: null } });
    await sendSticker(client, "conv", SID, { replyToId: "r1", forwarded: true });
    expect(calls).toEqual([
      { op: "rpc", args: ["send_sticker", { p_conversation_id: "conv", p_sticker_id: SID, p_reply_to_id: "r1", p_forwarded: true }] },
    ]);
  });

  it("a refusal comes back as a failure with the server's words", async () => {
    const { client } = fakeClient({ rpc: { data: null, error: { message: "blocked" } } });
    expect(await sendSticker(client, "conv", SID)).toEqual({ ok: false, error: "blocked" });
  });
});

describe("forwarding a sticker", () => {
  it("sends the same sticker again, marked forwarded", async () => {
    const { client, calls } = fakeClient({ rpc: { data: { id: "m2" }, error: null } });
    expect((await forwardSticker(client, "conv2", stickerMsg())).ok).toBe(true);
    expect(calls).toEqual([
      { op: "rpc", args: ["send_sticker", { p_conversation_id: "conv2", p_sticker_id: SID, p_reply_to_id: undefined, p_forwarded: true }] },
    ]);
  });

  it("a message that carries no sticker is refused without calling the server", async () => {
    const { client, calls } = fakeClient({});
    expect((await forwardSticker(client, "conv2", stickerMsg({}, { path: "x" }))).ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("the forward sheet sends sticker messages this way, not through send_message", () => {
    const sheet = strip(read("src/components/messages/ForwardSheet.tsx"));
    const loop = sheet.slice(sheet.indexOf("for (const one of sending)"));
    const branch = loop.indexOf('if (one.kind === "sticker") {');
    expect(branch).toBeGreaterThan(-1);
    expect(branch).toBeLessThan(loop.indexOf('supabase.rpc("send_message"'));
    expect(loop.slice(branch, loop.indexOf('supabase.rpc("send_message"'))).toMatch(/await forwardSticker\(supabase, convId, one\)[\s\S]*continue;/);
  });
});

// ── The migration ───────────────────────────────────────────────────────

describe("0220", () => {
  const sql = strip(read("supabase/migrations/0220_dm_stickers.sql"));
  const table = sql.slice(sql.indexOf("create table if not exists public.stickers"), sql.indexOf("create index"));
  const fn = sql.slice(sql.indexOf("create or replace function public.send_sticker"), sql.indexOf("end $$;"));

  it("a sticker has no name column", () => {
    expect(table).not.toMatch(/\bname\b|\btitle\b|\bcaption\b|\blabel\b/);
  });

  it("the edge is stroke or clean, stroke by default", () => {
    expect(table).toMatch(/edge text not null default 'stroke' check \(edge in \('stroke', 'clean'\)\)/);
  });

  it("the row's path is inside its owner's folder", () => {
    expect(table).toMatch(/check \(split_part\(path, '\/', 1\) = owner_id::text\)/);
  });

  it("the bucket is public, PNG and WebP only, 1 MB", () => {
    expect(sql).toMatch(/values \('stickers', 'stickers', true, 1048576, array\['image\/png', 'image\/webp'\]\)/);
  });

  it("uploads only into your own folder", () => {
    const up = sql.slice(sql.indexOf('create policy "stickers: own upload"'), sql.indexOf('drop policy if exists "stickers: own delete"'));
    expect(up).toMatch(/bucket_id = 'stickers'\s+and \(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/);
  });

  it("only the deleted_at column can be changed after saving", () => {
    expect(sql).toMatch(/revoke all on table public\.stickers from anon, authenticated;/);
    expect(sql).toMatch(/grant update \(deleted_at\) on table public\.stickers to authenticated;/);
    expect(sql).not.toMatch(/grant update on table public\.stickers/);
  });

  it("send_sticker checks membership and blocks before it writes", () => {
    const insertAt = fn.indexOf("insert into public.messages");
    expect(fn.indexOf("if not public.is_conv_member(p_conversation_id) then raise exception")).toBeGreaterThan(-1);
    expect(fn.indexOf("if not public.is_conv_member(p_conversation_id) then raise exception")).toBeLessThan(insertAt);
    expect(fn.indexOf("join public.blocked_users b on b.blocker_id = cm.user_id and b.blocked_id = v_me")).toBeLessThan(insertAt);
    expect(fn.indexOf("raise exception 'blocked'")).toBeGreaterThan(-1);
  });

  it("only a live sticker can be sent", () => {
    expect(fn).toMatch(/where id = p_sticker_id and deleted_at is null;\s+if v_st\.id is null then raise exception 'No such sticker'/);
  });

  it("the picture's path and edge are copied from the row, never taken from the caller", () => {
    expect(fn).toMatch(/'path', v_st\.path,/);
    expect(fn).toMatch(/'edge', v_st\.edge,/);
    // The only things a caller passes.
    const args = fn.slice(0, fn.indexOf(") returns json"));
    expect(args.match(/\bp_[a-z_]+/g)).toEqual(["p_conversation_id", "p_sticker_id", "p_reply_to_id", "p_forwarded"]);
    expect(fn).toMatch(/values \(p_conversation_id, v_me, null, 'sticker', p_reply_to_id, v_meta\)/);
  });

  it("signed-out callers cannot run it", () => {
    expect(sql).toMatch(/revoke all on function public\.send_sticker\(uuid, uuid, uuid, boolean\) from public, anon;/);
  });
});

// ── The composer and the thread (JSX: read, since it cannot be run here) ─

describe("the composer", () => {
  const chat = strip(read("src/components/messages/RealChatView.tsx"));

  it("GIF has left the attach menu", () => {
    const menu = chat.slice(chat.indexOf("const ATTACH_OPTIONS"), chat.indexOf("const ATTACH_HOLD_MS"));
    expect(menu).toMatch(/mode: "poll"/);
    expect(menu).not.toMatch(/mode: "gif"/);
    // Seven since 31 Dec: a letter is a thing you attach, like a poll.
    expect(menu.match(/\{ mode: "/g)).toHaveLength(7);
  });

  it("the old GIF pill is gone and the drawer stands where the GIF picker stood", () => {
    expect(chat).not.toMatch(/aria-label="GIF picker"/);
    expect(chat).not.toMatch(/<GifPicker/);
    expect(chat).toMatch(/<StickerDrawer[\s\S]{0,200}onGif=\{sendGif\}/);
  });

  it("one Stickers and GIFs button sits inside the text box, only while it is empty", () => {
    const input = chat.slice(chat.indexOf("<MessageInput"), chat.indexOf("/>", chat.indexOf('aria-label="Stickers and GIFs"')));
    expect(input).toMatch(/trailing=\{\s*!hasText && !attachment && !editing \? \(/);
    expect(input).toMatch(/aria-label="Stickers and GIFs"/);
  });

  it("a sticker is drawn by its own branch, tilted by its id, before the GIF/image bubble", () => {
    const at = chat.indexOf('m.kind === "sticker" && readSticker(m) ?');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(chat.indexOf('(m.kind === "gif" || m.kind === "image") && m.body ?'));
    expect(chat.slice(at, at + 1200)).toMatch(/<StickerImage sticker=\{readSticker\(m\)!\} tilt=\{stickerTilt\(m\.id\)\} \/>/);
  });

  it("a failed sticker can be retried, by sticker rather than by body", () => {
    const retry = chat.slice(chat.indexOf("async function retrySend"), chat.indexOf("// A OneShot has no body by design"));
    expect(retry).toMatch(/if \(failed\.kind === "sticker"\) \{[\s\S]*sendStickerRpc\(supabase, conversationId, st\.id/);
  });
});

// ── Rendering ──────────────────────────────────────────────────────────

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
const studio = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@/lib/cutout/studio-href", () => ({ openStickerStudio: studio.open }));
vi.mock("@/components/messages/GifPicker", () => ({
  GifPicker: ({ onSelect }: { onSelect: (u: string) => void }) =>
    createElement("button", { "data-gif": true, onClick: () => onSelect("https://gif/x.gif") }, "a gif"),
}));
const store = vi.hoisted(() => ({
  /** Only the drawer's tests answer from here; the calls above run for real. */
  fake: false,
  mine: { ok: true, value: [] as unknown[] } as { ok: boolean; value?: unknown[]; error?: string },
  recent: { ok: true, value: [] as unknown[] } as { ok: boolean; value?: unknown[]; error?: string },
  favourites: { ok: true, value: [] as unknown[] } as { ok: boolean; value?: unknown[]; error?: string },
  /** What set_sticker_favourite answers, and what it was asked. */
  star: { ok: true, value: true } as { ok: boolean; value?: boolean; error?: string },
  starCalls: [] as unknown[][],
}));
const packStore = vi.hoisted(() => ({
  packs: { ok: true, value: [] as unknown[] } as { ok: boolean; value?: unknown[]; error?: string },
  calls: [] as unknown[][],
  /** What each write answers; a pack object, or a failure. */
  answer: null as null | { ok: boolean; value?: unknown; error?: string },
  answers: [] as { ok: boolean; value?: unknown; error?: string }[],
}));
vi.mock("@/lib/sticker-pack-store", async (orig) => {
  const real = await orig<typeof import("@/lib/sticker-pack-store")>();
  const rec = (name: string) => (...a: unknown[]) => {
    packStore.calls.push([name, ...a.slice(1)]);
    return Promise.resolve(packStore.answers.shift() ?? packStore.answer ?? { ok: true, value: null });
  };
  return {
    ...real,
    listMyPacks: (...a: Parameters<typeof real.listMyPacks>) => (store.fake ? Promise.resolve(packStore.packs) : real.listMyPacks(...a)),
    listReceivedStickers: (...a: Parameters<typeof real.listReceivedStickers>) => (store.fake ? Promise.resolve({ ok: true, value: [] }) : real.listReceivedStickers(...a)),
    addToPack: (...a: Parameters<typeof real.addToPack>) => (store.fake ? rec("addToPack")(...a) : real.addToPack(...a)),
    removeFromPack: (...a: Parameters<typeof real.removeFromPack>) => (store.fake ? rec("removeFromPack")(...a) : real.removeFromPack(...a)),
    renamePack: (...a: Parameters<typeof real.renamePack>) => (store.fake ? rec("renamePack")(...a) : real.renamePack(...a)),
    deletePack: (...a: Parameters<typeof real.deletePack>) => (store.fake ? rec("deletePack")(...a) : real.deletePack(...a)),
    unsavePack: (...a: Parameters<typeof real.unsavePack>) => (store.fake ? rec("unsavePack")(...a) : real.unsavePack(...a)),
    markPackSeen: (...a: Parameters<typeof real.markPackSeen>) => (store.fake ? rec("markPackSeen")(...a) : real.markPackSeen(...a)),
    createPack: (...a: Parameters<typeof real.createPack>) => (store.fake ? rec("createPack")(...a) : real.createPack(...a)),
    savePack: (...a: Parameters<typeof real.savePack>) => (store.fake ? rec("savePack")(...a) : real.savePack(...a)),
    sendPack: (...a: Parameters<typeof real.sendPack>) => (store.fake ? rec("sendPack")(...a) : real.sendPack(...a)),
    packByCode: (...a: Parameters<typeof real.packByCode>) => (store.fake ? rec("packByCode")(...a) : real.packByCode(...a)),
  };
});
vi.mock("@/lib/sticker-store", async (orig) => {
  const real = await orig<typeof import("@/lib/sticker-store")>();
  return {
    ...real,
    listMyStickers: (...a: Parameters<typeof real.listMyStickers>) => (store.fake ? Promise.resolve(store.mine) : real.listMyStickers(...a)),
    listRecentStickers: (...a: Parameters<typeof real.listRecentStickers>) => (store.fake ? Promise.resolve(store.recent) : real.listRecentStickers(...a)),
    listFavouriteStickers: (...a: Parameters<typeof real.listFavouriteStickers>) => (store.fake ? Promise.resolve(store.favourites) : real.listFavouriteStickers(...a)),
    setStickerFavourite: (...a: Parameters<typeof real.setStickerFavourite>) => {
      if (!store.fake) return real.setStickerFavourite(...a);
      store.starCalls.push(a.slice(1));
      return Promise.resolve(store.star);
    },
  };
});

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  localStorage.clear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

/** One section of the drawer's single scroll (design A, 13 Dec): every
 *  section is drawn at once, so each check looks inside the one it means. */
const sec = (key: string) => host.querySelector(`[data-section="${key}"]`) as HTMLElement;

const menuItem = (text: string) =>
  [...host.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent === text) as HTMLElement;

async function drawer(props: Record<string, unknown> = {}) {
  store.fake = true;
  const { StickerDrawer } = await import("@/components/stickers/StickerDrawer");
  const h = { onSticker: vi.fn(), onGif: vi.fn() };
  await act(async () => root.render(createElement(StickerDrawer, { currentUserId: UID, conversationId: CONVO, ...h, ...props })));
  return h;
}

describe("the drawer", () => {
  beforeEach(() => {
    store.mine = { ok: true, value: [] };
    store.recent = { ok: true, value: [] };
    store.favourites = { ok: true, value: [] };
    store.star = { ok: true, value: true };
    store.starCalls = [];
    packStore.packs = { ok: true, value: [] };
    packStore.calls = [];
    packStore.answer = null;
    packStore.answers = [];
  });

  it("Create is the first tile, dark grey with a plus, not lime", async () => {
    // The drawer opens on Recent (27 Nov rail design), so that is the shelf drawn.
    store.recent = { ok: true, value: [readStickerRow(row)] };
    await drawer();
    const tiles = host.querySelectorAll(".grid > *");
    const create = tiles[0] as HTMLElement;
    expect(create.getAttribute("aria-label")).toBe("Create a sticker");
    expect(create.className).toMatch(/bg-\[#242424\]/);
    expect(create.className).not.toMatch(/accent/);
    expect(create.querySelector("svg")).not.toBe(null);
    expect(tiles).toHaveLength(2);
  });

  it("Create opens the cutout studio for this conversation", async () => {
    store.mine = { ok: true, value: [] };
    studio.open.mockClear();
    await drawer();
    await act(async () => (host.querySelector('[aria-label="Create a sticker"]') as HTMLElement).click());
    expect(studio.open).toHaveBeenCalledOnce();
    expect(studio.open).toHaveBeenCalledWith(CONVO);
  });

  it("a tile sends that sticker", async () => {
    store.recent = { ok: true, value: [readStickerRow(row)] };
    const h = await drawer();
    await act(async () => (host.querySelector('[aria-label="Send sticker"]') as HTMLElement).click());
    expect(h.onSticker).toHaveBeenCalledWith(readStickerRow(row));
  });

  it("a refused read says so instead of showing an empty grid", async () => {
    store.mine = { ok: false, error: "permission denied" };
    await drawer();
    expect(host.textContent).toMatch(/Couldn't load your stickers/);
    expect(host.querySelector('[aria-label="Create a sticker"]')).toBe(null);
  });

  it("GIFs are its second tab, and a GIF picked there is sent as a GIF", async () => {
    store.mine = { ok: true, value: [] };
    const h = await drawer();
    const tabs = [...host.querySelectorAll('[role="tab"]')].map((t) => t.textContent);
    expect(tabs).toEqual(["Stickers", "GIFs"]);
    await act(async () => (host.querySelectorAll('[role="tab"]')[1] as HTMLElement).click());
    await act(async () => (host.querySelector("[data-gif]") as HTMLElement).click());
    expect(h.onGif).toHaveBeenCalledWith("https://gif/x.gif");
  });

  it("opens on GIFs when asked to", async () => {
    await drawer({ startTab: "gifs" });
    expect(host.querySelector("[data-gif]")).not.toBe(null);
  });
  it("a refused Favourites read is a failure too, not an empty shelf", async () => {
    store.favourites = { ok: false, error: "permission denied" };
    await drawer();
    expect(host.textContent).toMatch(/Couldn't load your stickers/);
  });
});

// ── The rail (27 Nov, "Packs & the drawer rail") ────────────────────────

const OTHER = { id: "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee", path: `${UID}/bbbbbbbb-8888-7777-6666-555555555555.webp`, edge: "clean", width: 100, height: 100 };

/** The rail buttons in document order, as [label, pressed]. Both rails
 *  (desktop column, phone row) are in the DOM; CSS shows one of them. */
const railButtons = () =>
  [...host.querySelectorAll('nav[aria-label="Sticker groups"]')].map((nav) =>
    [...nav.querySelectorAll("button")].map((b) => [b.getAttribute("aria-label"), b.getAttribute("aria-pressed")]),
  );

describe("the drawer's rail", () => {
  beforeEach(() => {
    store.mine = { ok: true, value: [] };
    store.recent = { ok: true, value: [] };
    store.favourites = { ok: true, value: [] };
    store.star = { ok: true, value: true };
    store.starCalls = [];
    packStore.packs = { ok: true, value: [] };
    packStore.calls = [];
    packStore.answer = null;
    packStore.answers = [];
  });

  it("is Recent, Favourites, Yours, in that order, the same on both rails", async () => {
    await drawer();
    const rails = railButtons();
    expect(rails).toHaveLength(2);
    // With no packs yet: the three shelves, then the plus (part 2).
    for (const r of rails) expect(r.map(([l]) => l)).toEqual(["Recent", "Favourites", "Yours", "New pack"]);
  });

  it("replaces the chips: no text chips are left", async () => {
    await drawer();
    for (const nav of host.querySelectorAll('nav[aria-label="Sticker groups"]')) {
      for (const b of nav.querySelectorAll("button")) expect(b.textContent).toBe("");
    }
  });

  it("opens on Recent", async () => {
    store.recent = { ok: true, value: [readStickerRow(row)] };
    store.mine = { ok: true, value: [readStickerRow(OTHER)] };
    await drawer();
    for (const r of railButtons()) expect(r[0]).toEqual(["Recent", "true"]);
    // Recent is the first section, at the top of the one scroll.
    expect(host.querySelector("[data-section]")).toBe(sec("recent"));
    expect(sec("recent").querySelector("p")!.textContent).toBe("Recent · 1");
    expect(sec("recent").querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(1);
  });

  it("opens on Stickers even if GIFs was the last tab used", async () => {
    localStorage.setItem("hypefy:sticker-drawer:tab", "gifs");
    await drawer();
    expect(host.querySelector("[data-gif]")).toBe(null);
    expect(host.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Stickers");
  });

  it("picking a section on the rail scrolls the one scroll to it and lights it (13 Dec, design A)", async () => {
    store.mine = { ok: true, value: [readStickerRow(row), readStickerRow(OTHER)] };
    store.favourites = { ok: true, value: [readStickerRow(OTHER)] };
    await drawer();
    const box = host.querySelector("[data-sticker-scroll]") as HTMLElement;
    Object.defineProperty(sec("favourites"), "offsetTop", { value: 140 });
    Object.defineProperty(sec("yours"), "offsetTop", { value: 260 });
    await act(async () => (host.querySelector('nav [aria-label="Yours"]') as HTMLElement).click());
    expect(box.scrollTop).toBe(260);
    expect(sec("yours").querySelector("p")!.textContent).toBe("Yours · 2");
    for (const r of railButtons()) expect(r.find(([l]) => l === "Yours")![1]).toBe("true");
    await act(async () => (host.querySelector('nav [aria-label="Favourites"]') as HTMLElement).click());
    expect(box.scrollTop).toBe(140);
    expect(sec("favourites").querySelector("p")!.textContent).toBe("Favourites · 1");
    for (const r of railButtons()) expect(r.find(([l]) => l === "Favourites")![1]).toBe("true");
  });

  it("is one scroll: every section in the rail's order, a divider above each after the first", async () => {
    await drawer();
    // A quiet scrollbar that sits inside the panel (Naitik, 13 Dec: "the scroll bar doesnt fit in").
    expect((host.querySelector("[data-sticker-scroll]") as HTMLElement).className).toMatch(/(^|\s)thin-scrollbar(\s|$)/);
    const css = read("src/app/globals.css");
    const rule = (sel: string) => css.slice(css.indexOf(sel + " {"), css.indexOf("}", css.indexOf(sel + " {")));
    expect(rule(".thin-scrollbar")).toMatch(/scrollbar-width: thin;/);
    expect(rule(".thin-scrollbar::-webkit-scrollbar-button")).toMatch(/display: none;/);
    const keys = [...host.querySelectorAll("[data-sticker-scroll] > [data-section]")].map((e) => e.getAttribute("data-section"));
    expect(keys).toEqual(["recent", "favourites", "yours"]);
    expect(sec("recent").className).not.toMatch(/border-t/);
    for (const k of ["favourites", "yours"]) expect(sec(k).className).toMatch(/(^|\s)border-t(\s|$)/);
    // Create once, at the top: not again in Yours.
    expect(host.querySelectorAll('[aria-label="Create a sticker"]')).toHaveLength(1);
    expect(sec("recent").querySelector('[aria-label="Create a sticker"]')).not.toBe(null);
  });

  it("scrolling lights the section that has reached the top, and the last one at the end", async () => {
    store.mine = { ok: true, value: [readStickerRow(row)] };
    await drawer();
    const box = host.querySelector("[data-sticker-scroll]") as HTMLElement;
    Object.defineProperty(sec("favourites"), "offsetTop", { value: 140 });
    Object.defineProperty(sec("yours"), "offsetTop", { value: 300 });
    Object.defineProperty(box, "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(box, "scrollHeight", { value: 800, configurable: true });
    const lit = () => railButtons()[0].find(([, on]) => on === "true")![0];
    box.scrollTop = 150;
    await act(async () => { box.dispatchEvent(new Event("scroll")); });
    expect(lit()).toBe("Favourites");
    box.scrollTop = 600;
    await act(async () => { box.dispatchEvent(new Event("scroll")); });
    expect(lit()).toBe("Yours");
    box.scrollTop = 0;
    await act(async () => { box.dispatchEvent(new Event("scroll")); });
    expect(lit()).toBe("Recent");
  });

  it("the selected one sits on light grey, and nothing on the rail is lime", async () => {
    await drawer();
    for (const nav of host.querySelectorAll('nav[aria-label="Sticker groups"]')) {
      const [on, ...off] = [...nav.querySelectorAll("button")];
      expect(on.getAttribute("aria-pressed")).toBe("true");
      // The canvas's values: rgba(255,255,255,.10) behind, icon #e4e4e4.
      expect(on.className).toMatch(/(^|\s)bg-white\/\[0\.10\](\s|$)/);
      expect(on.className).toMatch(/(^|\s)text-\[#e4e4e4\](\s|$)/);
      for (const b of off) expect(b.className).not.toMatch(/bg-white\/\[0\.10\]|#e4e4e4/);
      // Every state, written out: hover and focus included, both rails.
      for (const b of nav.querySelectorAll("button")) expect(b.className).not.toMatch(/accent|lime|#a3e635|163,\s*230/i);
    }
    const src = strip(read("src/components/stickers/StickerDrawer.tsx"));
    // Lime is left for the newly-added-pack dot only (canvas, 27 Nov), so
    // that one element is taken out before looking.
    const rail = src.slice(src.indexOf("function Rail(")).replace(/\{p\?\.fresh && <span data-fresh[^\n]*\n/, "");
    expect(rail.match(/#a3e635/g)).toBe(null);
    expect(rail).not.toMatch(/accent|lime/i);
  });

  it("is not drawn on the GIFs tab", async () => {
    await drawer();
    await act(async () => (host.querySelectorAll('[role="tab"]')[1] as HTMLElement).click());
    expect(host.querySelectorAll('nav[aria-label="Sticker groups"]')).toHaveLength(0);
  });

  it("the composer's sticker button asks for Stickers, every time", () => {
    const chat = strip(read("src/components/messages/RealChatView.tsx"));
    const at = chat.indexOf('aria-label="Stickers and GIFs"');
    const button = chat.slice(chat.lastIndexOf("<button", at), at);
    expect(button).toMatch(/onClick=\{\(\) => \{ setDrawerTab\("stickers"\); setDrawerOpen\(\(v\) => !v\); \}\}/);
  });
});

describe("favourites", () => {
  beforeEach(() => {
    store.mine = { ok: true, value: [] };
    store.recent = { ok: true, value: [readStickerRow(row)] };
    store.favourites = { ok: true, value: [] };
    store.star = { ok: true, value: true };
    store.starCalls = [];
    packStore.packs = { ok: true, value: [] };
    packStore.calls = [];
    packStore.answer = null;
    packStore.answers = [];
  });

  /** jsdom has no PointerEvent; React reads pointerType off the event. */
  const touch = (type: string) => {
    const ev = new MouseEvent(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "pointerType", { value: "touch" });
    return ev;
  };

  async function hold() {
    const tile = host.querySelector('[aria-label="Send sticker"]') as HTMLElement;
    await act(async () => { tile.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    return host.querySelector('[role="menu"]') as HTMLElement | null;
  }

  it("right-click opens the tile's menu instead of sending it", async () => {
    const h = await drawer();
    const menu = await hold();
    expect(menu).not.toBe(null);
    expect(menu!.textContent).toBe("Add to favourites");
    expect(h.onSticker).not.toHaveBeenCalled();
  });

  it("a long press opens it too, and the lift that ends the press does not send", async () => {
    vi.useFakeTimers();
    try {
      const h = await drawer();
      const tile = host.querySelector('[aria-label="Send sticker"]') as HTMLElement;
      await act(async () => { tile.dispatchEvent(touch("pointerdown")); });
      await act(async () => { vi.advanceTimersByTime(460); });
      expect(host.querySelector('[role="menu"]')).not.toBe(null);
      await act(async () => { tile.dispatchEvent(touch("pointerup")); tile.click(); });
      expect(h.onSticker).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a short tap still sends", async () => {
    vi.useFakeTimers();
    try {
      const h = await drawer();
      const tile = host.querySelector('[aria-label="Send sticker"]') as HTMLElement;
      await act(async () => { tile.dispatchEvent(touch("pointerdown")); });
      await act(async () => { vi.advanceTimersByTime(200); });
      await act(async () => { tile.dispatchEvent(touch("pointerup")); tile.click(); });
      await act(async () => { vi.advanceTimersByTime(500); });
      expect(host.querySelector('[role="menu"]')).toBe(null);
      expect(h.onSticker).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Add to favourites stars it, and it is on the Favourites shelf", async () => {
    await drawer();
    const menu = await hold();
    await act(async () => (menu!.querySelector("button") as HTMLElement).click());
    expect(store.starCalls).toEqual([[SID, true]]);
    expect(host.querySelector('[role="menu"]')).toBe(null);
    expect(sec("favourites").querySelector("p")!.textContent).toBe("Favourites · 1");
  });

  it("a starred one offers Remove, and removing takes it off the shelf", async () => {
    store.favourites = { ok: true, value: [readStickerRow(row)] };
    store.star = { ok: true, value: false };
    await drawer();
    const menu = await hold();
    expect(menu!.textContent).toBe("Remove from favourites");
    await act(async () => (menu!.querySelector("button") as HTMLElement).click());
    expect(store.starCalls).toEqual([[SID, false]]);
    expect(sec("favourites").querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(0);
  });

  it("a refused star says so and leaves the shelf as it was", async () => {
    store.star = { ok: false, error: "No such sticker" };
    await drawer();
    const menu = await hold();
    await act(async () => (menu!.querySelector("button") as HTMLElement).click());
    expect(host.querySelector('[role="menu"]')!.textContent).toMatch(/No such sticker/);
    expect(sec("favourites").querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(0);
  });

  it("the shelf shows what the server answered, not what was asked", async () => {
    store.star = { ok: true, value: false };
    await drawer();
    const menu = await hold();
    await act(async () => (menu!.querySelector("button") as HTMLElement).click());
    expect(sec("favourites").querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(0);
  });

  it("a sticker in the thread can be kept from its hold menu", () => {
    const chat = strip(read("src/components/messages/RealChatView.tsx"));
    const at = chat.indexOf('label="Add to favourites"');
    expect(at).toBeGreaterThan(-1);
    const block = chat.slice(chat.lastIndexOf("const st = readSticker(menu.msg);", at), at + 400);
    expect(block).toMatch(/if \(!st\) return null;/);
    expect(block).toMatch(/setStickerFavourite\(supabase, st\.id, true\)/);
  });
});

describe("the favourites calls", () => {
  beforeEach(() => { store.fake = false; });
  it("reads through my_favourite_stickers, and a refusal is a failure", async () => {
    const ok = fakeClient({ rpc: { data: [row, { id: "x" }], error: null } });
    const r = await listFavouriteStickers(ok.client);
    expect(ok.calls).toEqual([{ op: "rpc", args: ["my_favourite_stickers"] }]);
    expect(r).toEqual({ ok: true, value: [readStickerRow(row)] });
    const bad = fakeClient({ rpc: { data: null, error: { message: "permission denied" } } });
    expect(await listFavouriteStickers(bad.client)).toEqual({ ok: false, error: "permission denied" });
  });

  it("starring says which sticker and on or off, and answers with the server's word", async () => {
    const f = fakeClient({ rpc: { data: false, error: null } });
    const r = await setStickerFavourite(f.client, SID, true);
    expect(f.calls).toEqual([{ op: "rpc", args: ["set_sticker_favourite", { p_sticker_id: SID, p_on: true }] }]);
    expect(r).toEqual({ ok: true, value: false });
    const bad = fakeClient({ rpc: { data: null, error: { message: "No such sticker" } } });
    expect(await setStickerFavourite(bad.client, SID, true)).toEqual({ ok: false, error: "No such sticker" });
  });
});

describe("a sticker in the thread", () => {
  async function draw(edge: "stroke" | "clean", tilt = 0) {
    const { StickerImage } = await import("@/components/stickers/StickerImage");
    await act(async () =>
      root.render(createElement(StickerImage, { sticker: { ...readStickerRow(row)!, edge }, tilt })),
    );
    return host.querySelector("img") as HTMLImageElement;
  }

  it("stroke draws a white outline with no blur — an edge, not a shadow", async () => {
    const img = await draw("stroke");
    const parts = img.style.filter.match(/drop-shadow\([^)]*\)/g) ?? [];
    expect(parts).toHaveLength(4);
    for (const p of parts) {
      // drop-shadow(x y blur color): the blur is always 0.
      const nums = p.match(/-?\d+(\.\d+)?px|\b0\b/g) ?? [];
      expect(nums[2]).toMatch(/^0(px)?$/);
    }
  });

  it("clean draws no outline at all", async () => {
    const img = await draw("clean");
    expect(img.style.filter).toBe("");
  });

  it("is turned by the tilt it is given and fits its 132 × 150 box", async () => {
    const img = await draw("clean", 2.4);
    expect(img.style.transform).toBe("rotate(2.4deg)");
    expect(img.width).toBe(132);
    expect(img.height).toBe(88);
  });
});

// ── Packs in the drawer (0224, part 2) ──────────────────────────────────

const S1 = readStickerRow(row)!;
const S2 = readStickerRow({ id: "cccccccc-bbbb-cccc-dddd-eeeeeeeeeeee", path: `${UID}/cccccccc-8888-7777-6666-555555555555.webp`, edge: "stroke", width: 100, height: 100 })!;
const S3 = readStickerRow({ id: "dddddddd-bbbb-cccc-dddd-eeeeeeeeeeee", path: `${UID}/dddddddd-8888-7777-6666-555555555555.webp`, edge: "stroke", width: 100, height: 100 })!;
const ME = { id: UID, username: "me", displayName: "Me" };
const AMAN = { id: "abababab-0000-0000-0000-000000000000", username: "aman", displayName: "AMAN" };
const pk = (over: Partial<import("@hypefy/core/sticker-packs").StickerPack>) => ({
  id: "pppppppp-0000-0000-0000-000000000001".replace(/p/g, "a"),
  name: "Soft hours",
  code: "K7Q2M9XD",
  audience: "link" as const,
  coverStickerId: null,
  owner: ME,
  mine: true,
  saved: false,
  fresh: false,
  stickers: [S1, S2],
  ...over,
});
const OWN = pk({});
const OWN2 = pk({ id: "bbbbbbbb-0000-0000-0000-000000000002", name: "Pets", stickers: [S3, S2] });
const THEIRS = pk({ id: "cccccccc-0000-0000-0000-000000000003", name: "Late nights", owner: AMAN, mine: false, saved: true, fresh: true, stickers: [S3, S1] });

describe("packs on the rail", () => {
  beforeEach(() => {
    store.mine = { ok: true, value: [S1, S2, S3] };
    store.recent = { ok: true, value: [] };
    store.favourites = { ok: true, value: [] };
    store.star = { ok: true, value: true };
    store.starCalls = [];
    packStore.packs = { ok: true, value: [OWN, OWN2, THEIRS] };
    packStore.calls = [];
    packStore.answer = null;
    packStore.answers = [];
  });

  const open = async (label: string) =>
    act(async () => (host.querySelector(`nav [aria-label="${label}"]`) as HTMLElement).click());
  /** A pack's own section of the scroll. */
  const P = (p: { id: string }) => sec(`pack:${p.id}`);

  it("a cover per pack after the three shelves, then the plus, on both rails", async () => {
    await drawer();
    for (const r of railButtons()) {
      expect(r.map(([l]) => l)).toEqual(["Recent", "Favourites", "Yours", "Soft hours", "Pets", "Late nights", "New pack"]);
    }
    const cover = host.querySelector('nav [aria-label="Pets"] img') as HTMLImageElement;
    expect(cover.src).toContain(S3.path.split("/")[1]);
  });

  it("a newly added pack has a dot until it is opened, and opening it says so to the server", async () => {
    await drawer();
    // One dot on each rail (desktop column and phone row).
    expect(host.querySelectorAll('nav [aria-label="Late nights"] [data-fresh]')).toHaveLength(2);
    expect(host.querySelectorAll('nav [aria-label="Soft hours"] [data-fresh]')).toHaveLength(0);
    await open("Late nights");
    expect(packStore.calls).toContainEqual(["markPackSeen", THEIRS.id]);
    expect(host.querySelectorAll("nav [data-fresh]")).toHaveLength(0);
  });

  it("opening one you have seen does not write anything", async () => {
    await drawer();
    await open("Pets");
    expect(packStore.calls).toEqual([]);
  });

  it("your own pack: its name, yours, an Add tile first, no Create", async () => {
    await drawer();
    await open("Soft hours");
    expect(P(OWN).querySelector("[data-pack-header]")!.textContent).toBe("Soft hours2 stickers · yours");
    const tiles = P(OWN).querySelectorAll(".grid > *");
    expect(tiles[0].getAttribute("aria-label")).toBe("Add stickers to this pack");
    // Grey with a plus in a round chip, the same tile as Create — not lime (Naitik, 13 Dec).
    const add = tiles[0] as HTMLElement;
    const create = host.querySelector('[aria-label="Create a sticker"]') as HTMLElement;
    expect(add.className).toBe(create.className);
    expect(add.className).toMatch(/bg-\[#242424\]/);
    expect(add.className).not.toMatch(/a3e635|dashed|accent|lime/);
    expect(add.querySelector("span.rounded-full svg")).not.toBe(null);
    expect(P(OWN).querySelector('[aria-label="Create a sticker"]')).toBe(null);
    expect(P(OWN).querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(2);
  });

  it("someone else's pack: who made it, and neither Add nor Create", async () => {
    await drawer();
    await open("Late nights");
    expect(P(THEIRS).querySelector("[data-pack-header]")!.textContent).toMatch(/by AMAN/);
    expect(P(THEIRS).querySelector('[aria-label="Add stickers to this pack"]')).toBe(null);
    expect(P(THEIRS).querySelector('[aria-label="Create a sticker"]')).toBe(null);
  });

  it("someone else's pack offers Remove pack, not Rename or Delete; removing takes it off the rail", async () => {
    await drawer();
    await open("Late nights");
    await act(async () => (P(THEIRS).querySelector('[aria-label="Pack options"]') as HTMLElement).click());
    const items = [...host.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent);
    expect(items).toEqual(["Share", "Remove pack", "Report pack"]);
    await act(async () => menuItem("Remove pack").click());
    expect(packStore.calls).toContainEqual(["unsavePack", THEIRS.id]);
    expect(host.querySelector('nav [aria-label="Late nights"]')).toBe(null);
    expect(P(THEIRS)).toBe(null);
    for (const r of railButtons()) expect(r[0]).toEqual(["Recent", "true"]);
  });

  it("your own offers Rename and Delete; delete asks first, then takes it away", async () => {
    await drawer();
    await open("Soft hours");
    await act(async () => (P(OWN).querySelector('[aria-label="Pack options"]') as HTMLElement).click());
    expect([...host.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent)).toEqual(["Share", "Rename", "Delete pack"]);
    await act(async () => menuItem("Delete pack").click());
    expect(packStore.calls).toEqual([]);
    const dialog = host.querySelector('[role="dialog"][aria-label="Delete pack"]')!;
    expect(dialog.textContent).toMatch(/leaves everyone's drawer/);
    await act(async () => ([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Delete") as HTMLElement).click());
    expect(packStore.calls).toEqual([["deletePack", OWN.id]]);
    expect(host.querySelector('nav [aria-label="Soft hours"]')).toBe(null);
  });

  it("a refused delete keeps the pack and says why", async () => {
    packStore.answer = { ok: false, error: "No such pack" };
    await drawer();
    await open("Soft hours");
    await act(async () => (P(OWN).querySelector('[aria-label="Pack options"]') as HTMLElement).click());
    await act(async () => menuItem("Delete pack").click());
    const dialog = host.querySelector('[role="dialog"]')!;
    await act(async () => ([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Delete") as HTMLElement).click());
    expect(host.querySelector('[role="dialog"]')!.textContent).toMatch(/No such pack/);
    expect(host.querySelectorAll('nav [aria-label="Soft hours"]')).toHaveLength(2);
  });

  async function holdFirst(inside: HTMLElement) {
    const tile = inside.querySelector('[aria-label="Send sticker"]') as HTMLElement;
    await act(async () => { tile.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    return [...host.querySelectorAll('[role="menuitem"]')] as HTMLElement[];
  }

  it("in your own pack a held sticker can be moved or taken out", async () => {
    await drawer();
    await open("Soft hours");
    expect((await holdFirst(P(OWN))).map((b) => b.textContent)).toEqual(["Add to favourites", "Move to another pack", "Take out of this pack"]);
  });

  it("in someone else's pack it cannot be taken out, only added to yours", async () => {
    await drawer();
    await open("Late nights");
    expect((await holdFirst(P(THEIRS))).map((b) => b.textContent)).toEqual(["Add to favourites", "Add to a pack"]);
  });

  it("taking one out asks the server to take it out of this pack — never to delete it", async () => {
    packStore.answer = { ok: true, value: { ...OWN, stickers: [S2] } };
    await drawer();
    await open("Soft hours");
    const items = await holdFirst(P(OWN));
    await act(async () => items[2].click());
    expect(packStore.calls).toEqual([["removeFromPack", OWN.id, S1.id]]);
    expect(P(OWN).querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(1);
    expect(sec("yours").querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(3);
  });

  it("a refused take-out leaves the pack as it was and says why", async () => {
    packStore.answer = { ok: false, error: "A pack has 2 to 30 stickers." };
    await drawer();
    await open("Soft hours");
    await act(async () => (await holdFirst(P(OWN)))[2].click());
    expect(host.querySelector('[role="menu"]')!.textContent).toMatch(/2 to 30/);
    expect(P(OWN).querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(2);
  });

  it("moving adds to the other pack first, then takes it out of this one", async () => {
    packStore.answers = [
      { ok: true, value: { ...OWN2, stickers: [S3, S2, S1] } },
      { ok: true, value: { ...OWN, stickers: [S2] } },
    ];
    await drawer();
    await open("Soft hours");
    await act(async () => (await holdFirst(P(OWN)))[1].click());
    const targets = [...host.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent);
    expect(targets).toEqual(["Pets"]);
    await act(async () => (host.querySelector('[role="menuitem"]') as HTMLElement).click());
    expect(packStore.calls).toEqual([["addToPack", OWN2.id, [S1.id]], ["removeFromPack", OWN.id, S1.id]]);
  });

  it("if adding to the other pack is refused, nothing is taken out of this one", async () => {
    packStore.answers = [{ ok: false, error: "A pack has 2 to 30 stickers." }];
    await drawer();
    await open("Soft hours");
    await act(async () => (await holdFirst(P(OWN)))[1].click());
    await act(async () => (host.querySelector('[role="menuitem"]') as HTMLElement).click());
    expect(packStore.calls).toEqual([["addToPack", OWN2.id, [S1.id]]]);
    expect(P(OWN).querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(2);
  });

  it("adding from someone else's pack does not touch theirs", async () => {
    packStore.answer = { ok: true, value: { ...OWN, stickers: [S1, S2, S3] } };
    await drawer();
    await open("Late nights");
    await act(async () => (await holdFirst(P(THEIRS)))[1].click());
    await act(async () => ([...host.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent === "Soft hours") as HTMLElement).click());
    expect(packStore.calls.filter(([n]) => n !== "markPackSeen")).toEqual([["addToPack", OWN.id, [S3.id]]]);
  });

  it("a refused packs read is a failure, not an empty rail", async () => {
    packStore.packs = { ok: false, error: "permission denied" };
    await drawer();
    expect(host.textContent).toMatch(/Couldn't load your stickers/);
  });
});

describe("making a pack", () => {
  beforeEach(() => {
    store.mine = { ok: true, value: [S1, S2, S3] };
    store.recent = { ok: true, value: [] };
    store.favourites = { ok: true, value: [] };
    packStore.packs = { ok: true, value: [OWN] };
    packStore.calls = [];
    packStore.answer = null;
    packStore.answers = [];
  });

  const doc = () => document.body;
  const dialog = () => doc().querySelector('[role="dialog"]') as HTMLElement;
  const button = (text: string | RegExp) =>
    [...dialog().querySelectorAll("button")].find((b) => (typeof text === "string" ? b.textContent === text : text.test(b.textContent ?? ""))) as HTMLButtonElement;
  const tick = async (i: number) => act(async () => (dialog().querySelectorAll("button[aria-pressed]")[i] as HTMLElement).click());

  async function startNew() {
    await drawer();
    await act(async () => (host.querySelector('nav [aria-label="New pack"]') as HTMLElement).click());
    await act(async () => {});
  }

  it("the plus opens it, on Yours, with no new-sticker step", async () => {
    await startNew();
    expect(dialog().getAttribute("aria-label")).toBe("New pack");
    expect([...dialog().querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(["Yours", "Saved", "In packs"]);
    expect(dialog().querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Yours");
    expect(dialog().querySelectorAll("button[aria-pressed]")).toHaveLength(3);
    expect(dialog().textContent).not.toMatch(/Create a sticker|Cut one out/);
  });

  it("Escape closes it — the keyboard's way past the backdrop", async () => {
    await startNew();
    expect(dialog()).not.toBe(null);
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(dialog()).toBe(null);
  });

  it("Next waits for two", async () => {
    await startNew();
    expect(button(/^Next/).disabled).toBe(true);
    await tick(0);
    expect(dialog().textContent).toMatch(/1 picked · 2 to 30/);
    expect(button(/^Next/).disabled).toBe(true);
    await tick(1);
    expect(button(/^Next/).disabled).toBe(false);
    await tick(1);
    expect(button(/^Next/).disabled).toBe(true);
  });

  it("In packs offers what is in your packs", async () => {
    await startNew();
    await act(async () => ([...dialog().querySelectorAll('[role="tab"]')][2] as HTMLElement).click());
    expect(dialog().querySelectorAll("button[aria-pressed]")).toHaveLength(OWN.stickers.length);
  });

  it("creating sends the trimmed name, who can add it, the stickers in the order picked, and the cover", async () => {
    packStore.answer = { ok: true, value: { ...OWN, id: "eeeeeeee-0000-0000-0000-000000000009", name: "Dogs", stickers: [S3, S1] } };
    await startNew();
    await tick(2);
    await tick(0);
    await act(async () => button(/^Next/).click());
    const name = dialog().querySelector("#pack-name") as HTMLInputElement;
    expect(button("Create pack").disabled).toBe(true);
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(name, "  Dogs ");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => (dialog().querySelector('[role="radio"]:not([aria-checked="true"])') as HTMLElement).click());
    // put the second-picked one in front
    await act(async () => (dialog().querySelectorAll('[aria-label="Put on the front of the cover"]')[0] as HTMLElement).click());
    await act(async () => button("Create pack").click());
    expect(packStore.calls).toEqual([
      ["createPack", { name: "Dogs", audience: "people", stickerIds: [S3.id, S1.id], coverStickerId: S1.id }],
    ]);
    expect(dialog().textContent).toMatch(/It is in your stickers already/);
    // and it is on the rail, selected
    expect(host.querySelector('nav [aria-label="Dogs"]')!.getAttribute("aria-pressed")).toBe("true");
  });

  it("a refused create keeps the sheet open with the server's words", async () => {
    packStore.answer = { ok: false, error: "You have 50 packs already. Delete one first." };
    await startNew();
    await tick(0);
    await tick(1);
    await act(async () => button(/^Next/).click());
    const name = dialog().querySelector("#pack-name") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "X");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Create pack").click());
    expect(dialog().querySelector('[role="alert"]')!.textContent).toMatch(/50 packs/);
    expect(host.querySelector('nav [aria-label="X"]')).toBe(null);
  });

  it("adding to your pack leaves out what is in it and sends only what was picked", async () => {
    packStore.answer = { ok: true, value: { ...OWN, stickers: [S1, S2, S3] } };
    await drawer();
    await act(async () => (host.querySelector('nav [aria-label="Soft hours"]') as HTMLElement).click());
    await act(async () => (sec(`pack:${OWN.id}`).querySelector('[aria-label="Add stickers to this pack"]') as HTMLElement).click());
    await act(async () => {});
    expect(dialog().getAttribute("aria-label")).toBe("Add to Soft hours");
    expect(dialog().querySelectorAll("button[aria-pressed]")).toHaveLength(1);
    await tick(0);
    await act(async () => button(/^Add 1 sticker$/).click());
    expect(packStore.calls).toEqual([["addToPack", OWN.id, [S3.id]]]);
    expect(sec(`pack:${OWN.id}`).querySelectorAll('[aria-label="Send sticker"]')).toHaveLength(3);
  });
});

// ── Sharing a pack (0224, part 3) ───────────────────────────────────────

const chats = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock("@/app/(app)/messages/load-rows", () => ({ loadInboxRows: async () => chats.rows }));
const reportSheet = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock("@/components/ui/ReportSheet", () => ({
  ReportSheet: (p: Record<string, unknown>) => {
    reportSheet.props = p;
    return createElement("div", { "data-report-sheet": true });
  },
}));

const PEOPLE = pk({ id: "eeeeeeee-0000-0000-0000-000000000005", name: "Just us", audience: "people", owner: AMAN, mine: false, saved: true, stickers: [S1, S2] });
const chatRow = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, username: name.toLowerCase(), hue: 1, isGroup: false, memberCount: 2, isRequest: false, ...over });

describe("sharing a pack", () => {
  beforeEach(() => {
    store.mine = { ok: true, value: [S1, S2, S3] };
    store.recent = { ok: true, value: [] };
    store.favourites = { ok: true, value: [] };
    packStore.packs = { ok: true, value: [OWN, THEIRS, PEOPLE] };
    packStore.calls = [];
    packStore.answer = null;
    packStore.answers = [];
    chats.rows = [chatRow("c-aman", "AMAN"), chatRow("c-core", "Hypefy core", { isGroup: true, memberCount: 6 }), chatRow("c-req", "Stranger", { isRequest: true })];
    reportSheet.props = null;
  });

  // Every pack is drawn in the one scroll, so "the pack options" are the
  // ones in the section of the pack last opened from the rail.
  let opened = "";
  const openPack = async (label: string) => {
    opened = label;
    await act(async () => (host.querySelector(`nav [aria-label="${label}"]`) as HTMLElement).click());
  };
  const options = async () => {
    const section = host.querySelector(`[data-section^="pack:"][aria-label="${opened}"]`) as HTMLElement;
    await act(async () => (section.querySelector('[aria-label="Pack options"]') as HTMLElement).click());
    return [...host.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent);
  };
  const sheet = () => document.body.querySelector('[role="dialog"][aria-label^="Share"]') as HTMLElement | null;
  const roads = () => [...sheet()!.querySelectorAll('[role="tablist"] [role="tab"]')].map((t) => t.textContent);
  const press = async (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
  const byText = (root: ParentNode, re: RegExp) => [...root.querySelectorAll("button")].find((b) => re.test(b.textContent ?? "")) as HTMLElement;

  it("someone else's people-only pack can't be shared on, only removed or reported", async () => {
    await drawer();
    await openPack("Just us");
    expect(await options()).toEqual(["Remove pack", "Report pack"]);
  });

  it("Report pack files a report about the pack itself", async () => {
    await drawer();
    await openPack("Late nights");
    await options();
    await press(menuItem("Report pack"));
    expect(document.body.querySelector("[data-report-sheet]")).not.toBe(null);
    expect(reportSheet.props).toMatchObject({ targetType: "sticker_pack", targetId: THEIRS.id, currentUserId: UID });
  });

  it("a link pack has three roads; In Hypefy is first and lists your chats, not requests", async () => {
    await drawer();
    await openPack("Soft hours");
    await options();
    await press(menuItem("Share"));
    expect(roads()).toEqual(["In Hypefy", "Link", "Code & QR"]);
    const names = [...sheet()!.querySelectorAll('[role="checkbox"] b')].map((b) => b.textContent);
    expect(names).toEqual(["AMAN", "Hypefy core"]);
  });

  it("a people-only pack of your own only goes In Hypefy, and says why", async () => {
    packStore.packs = { ok: true, value: [{ ...OWN, audience: "people" }] };
    await drawer();
    await openPack("Soft hours");
    await options();
    await press(menuItem("Share"));
    expect(roads()).toEqual(["In Hypefy"]);
    expect(sheet()!.textContent).toMatch(/no link or code to hand out/);
  });

  it("the card goes to each chat picked, one after another, as the pack — nothing is sent before Send", async () => {
    await drawer();
    await openPack("Soft hours");
    await options();
    await press(menuItem("Share"));
    const rows = [...sheet()!.querySelectorAll('[role="checkbox"]')];
    await press(rows[0]);
    await press(rows[1]);
    expect(packStore.calls).toEqual([]);
    await press(byText(sheet()!, /^Send to 2 chats$/));
    expect(packStore.calls).toEqual([["sendPack", "c-aman", OWN.id], ["sendPack", "c-core", OWN.id]]);
    expect(sheet()!.textContent).toMatch(/Sent to 2 chats/);
  });

  it("a refused send names the chat it stopped at and sends nothing after it", async () => {
    packStore.answers = [{ ok: false, error: "blocked" }];
    await drawer();
    await openPack("Soft hours");
    await options();
    await press(menuItem("Share"));
    const rows = [...sheet()!.querySelectorAll('[role="checkbox"]')];
    await press(rows[0]);
    await press(rows[1]);
    await press(byText(sheet()!, /^Send to 2 chats$/));
    expect(packStore.calls).toEqual([["sendPack", "c-aman", OWN.id]]);
    expect(sheet()!.querySelector('[role="alert"]')!.textContent).toBe("Couldn't send to AMAN: blocked");
  });

  it("Link is the pack's page", async () => {
    await drawer();
    await openPack("Soft hours");
    await options();
    await press(menuItem("Share"));
    await press([...sheet()!.querySelectorAll('[role="tab"]')][1]);
    expect(sheet()!.querySelector("[data-pack-link]")!.textContent).toBe(`${location.origin}/stickers/p/K7Q2M9XD`);
  });

  it("Code & QR opens on the banner — which keeps its little square — and the square is one tap away", async () => {
    await drawer();
    await openPack("Soft hours");
    await options();
    await press(menuItem("Share"));
    await press([...sheet()!.querySelectorAll('[role="tab"]')][2]);
    const shapes = [...sheet()!.querySelectorAll('[role="radio"]')];
    expect(shapes.map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([["Banner", "true"], ["Square", "false"]]);
    const banner = sheet()!.querySelector("[data-qr-banner]")!;
    expect(banner.textContent).toMatch(/K7Q2-M9XD · 2 stickers/);
    expect(banner.lastElementChild!.className).toMatch(/h-14 w-14/);
    expect(sheet()!.querySelector("[data-qr-square]")).toBe(null);
    await press(shapes[1]);
    expect(sheet()!.querySelector("[data-qr-square]")!.textContent).toMatch(/Soft hoursK7Q2-M9XD/);
    expect(["Save image", "Share", "Scan one"].every((l) => byText(sheet()!, new RegExp(`^${l}$`)))).toBe(true);
  });

  it("the camera is only asked for when Scan is tapped", async () => {
    const getUserMedia = vi.fn(() => Promise.reject(new DOMException("no", "NotAllowedError")));
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
    await drawer();
    await press(host.querySelector('nav [aria-label="New pack"]'));
    await press(byText(document.body, /^Have a code\?$/));
    expect(document.body.querySelector('[role="dialog"][aria-label="Add a pack with its code"]')).not.toBe(null);
    expect(getUserMedia).not.toHaveBeenCalled();
    await press(byText(document.body, /Scan one/));
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(document.body.querySelector('[role="alert"]')!.textContent).toMatch(/Camera access is off/);
  });
});

describe("adding a pack by its code", () => {
  beforeEach(() => {
    store.mine = { ok: true, value: [S1] };
    store.recent = { ok: true, value: [] };
    store.favourites = { ok: true, value: [] };
    packStore.packs = { ok: true, value: [OWN] };
    packStore.calls = [];
    packStore.answer = null;
    packStore.answers = [];
  });

  async function finder() {
    await drawer();
    await act(async () => (host.querySelector('nav [aria-label="New pack"]') as HTMLElement).click());
    await act(async () => ([...document.body.querySelectorAll("button")].find((b) => b.textContent === "Have a code?") as HTMLElement).click());
    return document.body.querySelector('[role="dialog"][aria-label="Add a pack with its code"]') as HTMLElement;
  }
  async function type(dialog: HTMLElement, text: string) {
    const input = dialog.querySelector("#pack-code") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => (dialog.querySelector('button[type="submit"]') as HTMLElement).click());
  }

  it("spaces, dashes and case don't matter; a code that can't be one isn't sent", async () => {
    const d = await finder();
    await type(d, "k7q2 m9x0");
    expect(packStore.calls).toEqual([]);
    expect((d.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    packStore.answers = [{ ok: true, value: null }];
    await type(d, "k7q2-m9xd");
    expect(packStore.calls).toEqual([["packByCode", "K7Q2M9XD"]]);
  });

  it("a code that opens nothing says so the same way whatever the reason", async () => {
    packStore.answers = [{ ok: true, value: null }];
    const d = await finder();
    await type(d, "K7Q2M9XD");
    expect(d.querySelector('[role="alert"]')!.textContent).toMatch(/No pack opens with that code/);
  });

  it("what it finds is shown first, and only Add adds it — then it is on the rail", async () => {
    const found = pk({ id: THEIRS.id, name: "Late nights", owner: AMAN, mine: false, saved: false, code: "ABCDEFGH" });
    packStore.answers = [{ ok: true, value: found }, { ok: true, value: { ...found, saved: true, fresh: true } }];
    const d = await finder();
    await type(d, "ABCD-EFGH");
    expect(packStore.calls).toEqual([["packByCode", "ABCDEFGH"]]);
    const card = d.querySelector("[data-pack-found]")!;
    expect(card.textContent).toMatch(/Late nights2 stickers · by AMAN/);
    await act(async () => ([...card.querySelectorAll("button")].find((b) => b.textContent === "Add") as HTMLElement).click());
    expect(packStore.calls).toEqual([["packByCode", "ABCDEFGH"], ["savePack", "ABCDEFGH"]]);
    expect(d.querySelector("[data-pack-found]")!.textContent).toMatch(/In your stickers/);
    expect(host.querySelectorAll('nav [aria-label="Late nights"] [data-fresh]')).toHaveLength(2);
  });

  it("your own pack reads Yours already and offers nothing to add", async () => {
    packStore.answers = [{ ok: true, value: OWN }];
    const d = await finder();
    await type(d, "K7Q2M9XD");
    expect(d.querySelector("[data-pack-found]")!.textContent).toMatch(/Yours already/);
    expect([...d.querySelectorAll("[data-pack-found] button")]).toHaveLength(0);
  });
});

describe("a pack card in the thread", () => {
  const card = {
    packId: OWN.id, code: "K7Q2M9XD", name: "Soft hours", count: 4, ownerId: UID, cover: [S1, S2, S3],
  };

  async function draw(props: Record<string, unknown>) {
    const { PackCardBubble } = await import("@/components/stickers/PackCardBubble");
    const onAdd = vi.fn();
    await act(async () => root.render(createElement(PackCardBubble, { card, by: "you", mine: false, onAdd, ...props } as never)));
    return onAdd;
  }

  it("Add pack only when it is not yours and not on your rail; the other two are not buttons", async () => {
    const onAdd = await draw({ state: "add", by: "Naitik" });
    const btn = host.querySelector("[data-pack-card] button") as HTMLButtonElement;
    expect(btn.textContent).toBe("Add pack");
    expect(btn.className).toMatch(/bg-\[#a3e635\]/);
    await act(async () => btn.click());
    expect(onAdd).toHaveBeenCalledOnce();
    expect(host.textContent).toMatch(/Sticker pack · 4 · by Naitik/);
    for (const [state, words] of [["mine", "Yours already"], ["added", "In your stickers"]] as const) {
      await draw({ state });
      expect(host.querySelector("[data-pack-card] button")).toBe(null);
      expect(host.querySelector("[data-pack-card-done]")!.textContent).toBe(words);
    }
  });

  it("tapping the art opens the whole pack", async () => {
    await draw({ state: "add" });
    expect(host.querySelector('[data-pack-card] a')!.getAttribute("href")).toBe("/stickers/p/K7Q2M9XD");
    expect(host.querySelectorAll("[data-pack-card] a img")).toHaveLength(3);
  });

  it("the thread works the button out from who is reading, never from the message", () => {
    const chat = strip(read("src/components/messages/RealChatView.tsx"));
    expect(chat).toMatch(/state=\{packCardState\(card, currentUserId, packRail\)\}/);
    expect(chat).toMatch(/savePack\(supabase, code\)/);
    const block = chat.slice(chat.indexOf('m.kind === "sticker_pack" && readPackCard(m)'), chat.indexOf('(m.kind === "gif" || m.kind === "image") && m.body ? ('));
    expect(block).toMatch(/PackCardBubble/);
    expect(block).not.toMatch(/metadata/);
  });

  it("is called a sticker pack wherever it can't be drawn", () => {
    expect(msgSnippet({ kind: "sticker_pack", body: null })).toBe("Sticker pack");
    expect(read("packages/core/src/inbox-preview.ts")).toMatch(/sticker_pack: "sent a sticker pack"/);
    expect(read("src/components/messages/InAppNotifier.tsx")).toMatch(/sticker_pack: "sent a sticker pack"/);
  });

  it("forwarding one sends the same pack again, through the server's own check", () => {
    const fwd = strip(read("src/components/messages/ForwardSheet.tsx"));
    expect(fwd).toMatch(/one\.kind === "sticker_pack"[\s\S]*sendPack\(supabase, convId, card\.packId\)/);
  });
});

describe("a pack's own page", () => {
  beforeEach(() => {
    packStore.calls = [];
    packStore.answer = null;
    packStore.answers = [];
  });

  async function page(viewerId: string | null, answers: { ok: boolean; value?: unknown; error?: string }[]) {
    store.fake = true;
    packStore.answers = answers;
    const { PackPage } = await import("@/components/stickers/PackPage");
    await act(async () => root.render(createElement(PackPage, { code: "K7Q2M9XD", viewerId })));
    await act(async () => {});
  }
  const btn = (re: RegExp) => [...host.querySelectorAll("button")].find((b) => re.test(b.textContent ?? ""));

  it("signed out: the pack, and Join Hypefy to add — no Add, no Report", async () => {
    await page(null, [{ ok: true, value: pk({ mine: false, owner: AMAN }) }]);
    expect(host.querySelector("h1")!.textContent).toBe("Soft hours");
    expect(btn(/^Join Hypefy to add$/)).toBeTruthy();
    expect(btn(/^Add pack$/)).toBeUndefined();
    expect(btn(/Report pack/)).toBeUndefined();
    expect(host.querySelectorAll(".grid img")).toHaveLength(2);
  });

  it("signed in: Add pack, and after it In your stickers", async () => {
    const theirs = pk({ mine: false, owner: AMAN });
    await page(UID, [{ ok: true, value: theirs }, { ok: true, value: { ...theirs, saved: true } }]);
    await act(async () => btn(/^Add pack$/)!.click());
    expect(packStore.calls).toEqual([["packByCode", "K7Q2M9XD"], ["savePack", "K7Q2M9XD"]]);
    expect(host.querySelector("[data-pack-page-done]")!.textContent).toBe("In your stickers");
    expect(btn(/Report pack/)).toBeTruthy();
  });

  it("your own reads Yours already, with nothing to report", async () => {
    await page(UID, [{ ok: true, value: OWN }]);
    expect(host.querySelector("[data-pack-page-done]")!.textContent).toBe("Yours already");
    expect(btn(/Report pack/)).toBeUndefined();
  });

  it("a pack this viewer may not open says nothing about it", async () => {
    await page(null, [{ ok: true, value: null }]);
    expect(host.textContent).toMatch(/This pack can't be opened/);
    expect(host.querySelector("h1")).toBe(null);
  });

  it("is reachable signed out, while the studio still is not", () => {
    const mw = strip(read("src/lib/supabase/middleware.ts"));
    const list = mw.slice(mw.indexOf("protectedPrefixes"), mw.indexOf("const { pathname }"));
    expect(list).toMatch(/"\/stickers\/new"/);
    expect(list).not.toMatch(/"\/stickers"/);
  });
});

describe("the scanner", () => {
  it("only a link from a host we serve counts, each code once, and the camera stops when it closes", async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }));
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
    Object.defineProperty(HTMLMediaElement.prototype, "readyState", { get: () => 4, configurable: true });
    HTMLMediaElement.prototype.play = () => Promise.resolve();
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class {
      static async getSupportedFormats() { return ["qr_code"]; }
      async detect() {
        return [
          { rawValue: "https://app.hypefy.chat.evil.example/stickers/p/K7Q2M9XD" },
          { rawValue: "https://app.hypefy.chat/stickers/p/abcd-efgh" },
        ];
      }
    };
    vi.useFakeTimers();
    try {
      const { PackScanner } = await import("@/components/stickers/PackScanner");
      const onCode = vi.fn();
      await act(async () => root.render(createElement(PackScanner, { onCode, onType: vi.fn(), onClose: vi.fn() })));
      for (let i = 0; i < 4; i++) await act(async () => { await vi.advanceTimersByTimeAsync(260); });
      expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: "environment" }, audio: false });
      expect(onCode.mock.calls).toEqual([["ABCDEFGH"]]);
      await act(async () => root.render(createElement("div")));
      expect(stop).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector;
    }
  });

  it("reads codes with the browser's own detector, else ZXing served from here — never a CDN", () => {
    const src = strip(read("src/components/stickers/PackScanner.tsx"));
    expect(src).toMatch(/ZXING_WASM = "\/vendor\/zxing_reader-3\.1\.7\.wasm"/);
    expect(src).toMatch(/setZXingModuleOverrides\(\{ locateFile/);
    expect(src).not.toMatch(/jsdelivr|unpkg|cdn/i);
    expect(src).toMatch(/codeFromScan\(hit\.rawValue, hosts\)/);
  });

  it("the served reader is the one the polyfill expects, byte for byte", async () => {
    const { createHash } = await import("node:crypto");
    const served = createHash("sha256").update(readFileSync("public/vendor/zxing_reader-3.1.7.wasm")).digest("hex");
    const { ZXING_WASM_SHA256 } = await import("barcode-detector/ponyfill");
    expect(served).toBe(ZXING_WASM_SHA256);
  });
});
