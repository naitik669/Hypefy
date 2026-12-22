/**
 * A sticker pack in a thread and on its own page: the web's PackCardBubble
 * and PackPage rules that are not drawing, so a Node test can drive them.
 *
 * Before this the phone wrote "Sent a sticker_pack — open it on the web".
 */

import type { StickerPack } from "@hypefy/core/sticker-packs";

/** The web's PackFinder NO_PACK: what a code that opens nothing says. */
export const NO_PACK = "No pack opens with that code. It may have been deleted, or it's only for people its maker sent it to.";

/** What a card says when adding fails: the web's addPackFromCard wording. */
export function cardAddError(error: string): string {
  return error === "No such pack" ? "This pack isn't available any more." : error;
}

/** What the page says when adding fails: the web PackPage's. */
export function pageAddError(error: string): string {
  return error === "No such pack" ? NO_PACK : error;
}

/**
 * Who made the pack, as the card's second line says it: "you", the member's
 * name when they are in this chat, else nothing (the web's packMaker).
 */
export function packMaker(ownerId: string, me: string | null, nameIn: (id: string) => string | null): string | null {
  if (ownerId === me) return "you";
  return nameIn(ownerId);
}

/**
 * The page's button. The phone is always signed in to get here, so the
 * web's "join" never arises (packPageAction's signedIn is true).
 */
export function pageAction(pack: Pick<StickerPack, "mine" | "saved">): "mine" | "added" | "add" {
  return pack.mine ? "mine" : pack.saved ? "added" : "add";
}

/** The rail once a pack is added: the web's replace-or-append. */
export function railWith(rail: readonly StickerPack[], pack: StickerPack): StickerPack[] {
  return [...rail.filter((p) => p.id !== pack.id), pack];
}
