import { DECK_SEATS, type DeckPerson } from "./rehype";

/** The people you follow who hyped a thing, as hype_proof names them. */
export type Previewer = {
  id: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
  hue: number | null;
};

/** A name to put in the line, never an empty string. */
export function previewerName(p: Previewer): string {
  return p.name?.trim() || p.username || "Someone";
}

/**
 * The hypers you follow, as faces for the deck.
 *
 * The same floating, tilting, throwable row the rehypes use — see
 * RehypeDeck — because a second copy of that gesture code would be a second
 * copy of the bugs it took to get right. Only the mark differs: a star
 * where a rehype wears the loop.
 *
 * Names and hues fall back exactly as the sentence's do, so a face and the
 * line beneath it never disagree about who someone is.
 */
export function hypersToDeck(previewers: Previewer[], myId: string): DeckPerson[] {
  return previewers.slice(0, DECK_SEATS).map((p) => ({
    userId: p.id,
    name: previewerName(p),
    username: p.username,
    avatarUrl: p.avatar_url,
    hue: p.hue ?? 200,
    isMe: p.id === myId,
  }));
}
