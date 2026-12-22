import { GIPHY_STICKER_META } from "@hypefy/core/giphy-sticker";
import { emptyShelfText, type Shelf } from "@hypefy/core/sticker-rail";
import { readPack, readPacks, type StickerPack } from "@hypefy/core/sticker-packs";
import { readStickerRow, recentStickers, unkeptGiphyUrl, type Sticker } from "@hypefy/core/stickers";

/**
 * The phone's sticker drawer: reading your shelves and sending one.
 *
 * The same reads as the web's src/lib/sticker-store.ts and
 * sticker-pack-store.ts (the phone cannot import from src/), each handing
 * its error back: "you have no stickers" and "the read was refused" must
 * never look the same. The client comes in as an argument so tests drive it.
 */

type Answer = { data: unknown; error: { message: string } | null };
type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  is(column: string, value: null): Builder;
  or(filter: string): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(n: number): Builder;
};
export type StickerClient = {
  from(table: string): Builder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
};

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const COLUMNS = "id, path, edge, width, height";

const stickers = (data: unknown): Sticker[] =>
  (Array.isArray(data) ? data : []).map(readStickerRow).filter((s): s is Sticker => s !== null);

export type Shelves = { recent: Sticker[]; favourites: Sticker[]; yours: Sticker[]; packs: StickerPack[] };

/**
 * Every shelf the drawer shows, read together. One refused read is said,
 * not drawn as an empty shelf.
 */
export async function loadShelves(client: StickerClient, userId: string): Promise<Result<Shelves>> {
  const [recent, favourites, yours, packs] = await Promise.all([
    client
      .from("messages")
      .select("kind, body, is_unsent, metadata")
      .eq("sender_id", userId)
      .or("kind.eq.sticker,metadata->>giphy_sticker.eq.true")
      .eq("is_unsent", false)
      .order("created_at", { ascending: false })
      .limit(120),
    client.rpc("my_favourite_stickers"),
    client
      .from("stickers")
      .select(COLUMNS)
      .eq("owner_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200),
    client.rpc("my_sticker_packs"),
  ]);
  const failed = [recent, favourites, yours, packs].find((r) => r.error);
  if (failed?.error) return { ok: false, error: failed.error.message };
  return {
    ok: true,
    value: {
      recent: recentStickers((recent.data ?? []) as { kind: string }[]),
      favourites: stickers(favourites.data),
      yours: stickers(yours.data),
      packs: readPacks(packs.data),
    },
  };
}

/**
 * Send a sticker into a conversation, as the web's drawer does: a sticker
 * with a row goes through send_sticker, which copies the rest from the row;
 * a GIPHY sticker sent before but never kept has no row, so it goes again
 * as the GIF message it was, flagged as a sticker.
 */
export async function sendStickerTo(client: StickerClient, conversationId: string, s: Sticker): Promise<Result<null>> {
  const giphy = unkeptGiphyUrl(s);
  const { data, error } = giphy
    ? await client.rpc("send_message", {
        p_conversation_id: conversationId,
        p_body: giphy,
        p_kind: "gif",
        p_metadata: { w: s.width, h: s.height, ...GIPHY_STICKER_META },
      })
    : await client.rpc("send_sticker", { p_conversation_id: conversationId, p_sticker_id: s.id, p_forwarded: false });
  if (error || !data) return { ok: false, error: error?.message ?? "Couldn't send that sticker." };
  return { ok: true, value: null };
}

/**
 * What an empty shelf says on the phone: the web's words, except Yours,
 * which on the web points at the Create tile. The phone has no Create (the
 * cutter cannot run in Expo; see StickerDrawer), so it says where to go.
 */
export function phoneEmptyText(shelf: Shelf): string {
  return shelf.kind === "yours" ? "Make your first one on the web." : emptyShelfText(shelf);
}

/* ── Packs: the web's sticker-pack-store reads, for cards and the pack page ── */

function onePack(data: unknown, error: { message: string } | null): Result<StickerPack> {
  if (error) return { ok: false, error: error.message };
  const pack = readPack(data);
  return pack ? { ok: true, value: pack } : { ok: false, error: "That pack couldn't be read." };
}

/** Your rail: the packs you made, then the ones you added. What a card's button is decided against. */
export async function listMyPacks(client: StickerClient): Promise<Result<StickerPack[]>> {
  const { data, error } = await client.rpc("my_sticker_packs");
  if (error) return { ok: false, error: error.message };
  return { ok: true, value: readPacks(data) };
}

/** A pack by its code, as its page opens it; null when no pack opens with it. */
export async function packByCode(client: StickerClient, code: string): Promise<Result<StickerPack | null>> {
  const { data, error } = await client.rpc("sticker_pack_by_code", { p_code: code });
  if (error) return { ok: false, error: error.message };
  if (data === null || data === undefined) return { ok: true, value: null };
  const pack = readPack(data);
  return pack ? { ok: true, value: pack } : { ok: false, error: "That pack couldn't be read." };
}

/** Add someone's pack to your rail, from its card or its page. */
export async function savePack(client: StickerClient, code: string): Promise<Result<StickerPack>> {
  const { data, error } = await client.rpc("save_sticker_pack", { p_code: code });
  return onePack(data, error);
}
