import { fetchDeck, type DeckPerson } from "@hypefy/core/rehype";
import { hypersToDeck, type Previewer } from "@hypefy/core/hype-faces";
import { rows } from "../query";

/**
 * Who passed a Shot on, and who you follow that hyped it: the reads behind
 * the faces on the reel and the "Hyped by" list. Without React, so the
 * tests drive it.
 */

type Db = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

export type ShotFaces = {
  others: DeckPerson[];
  me: DeckPerson | null;
  hypers: DeckPerson[];
  /** How many people you follow hyped it, for the list's first line. */
  friendCount: number;
};

export const NO_FACES: ShotFaces = { others: [], me: null, hypers: [], friendCount: 0 };

/** Faces are a garnish: whatever cannot be read is simply not drawn, as on the web. */
export async function loadFaces(db: Db, shotId: string, viewerId: string): Promise<ShotFaces> {
  const [deck, proof] = await Promise.all([fetchDeck(db, "shot", shotId), hypeProof(db, shotId)]);
  return { ...deck, hypers: hypersToDeck(proof.previewers, viewerId), friendCount: proof.friendCount };
}

async function hypeProof(db: Db, shotId: string): Promise<{ previewers: Previewer[]; friendCount: number }> {
  const none = { previewers: [], friendCount: 0 };
  try {
    const got = rows<{ target_id: string; previewers: Previewer[] | null; friend_count: number | null }>(
      (await db.rpc("hype_proof", { p_target_type: "shot", p_target_ids: [shotId] })) as never,
      "hype_proof",
    );
    const mine = got.find((r) => r.target_id === shotId);
    if (!mine || !Array.isArray(mine.previewers)) return none;
    return { previewers: mine.previewers, friendCount: mine.friend_count ?? mine.previewers.length };
  } catch (e) {
    console.warn("[shots] hype_proof did not load", e);
    return none;
  }
}

export type Hyper = {
  id: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
  hue: number | null;
  relation: "you" | "close" | "talk" | "mutual" | "following" | "other";
  is_verified: boolean | null;
};

export const HYPERS_PAGE = 30;

export const RELATION: Record<Hyper["relation"], string | null> = {
  you: "you",
  close: "close friend",
  talk: "you talk",
  mutual: "mutual",
  following: "you follow",
  other: null,
};

/** A page of everyone who hyped it, your people first. Throws when refused: that is not an empty list. */
export async function loadHypedBy(db: Db, shotId: string, offset: number): Promise<{ people: Hyper[]; last: boolean }> {
  const people = rows<Hyper>(
    (await db.rpc("hyped_by", { p_target_type: "shot", p_target_id: shotId, p_limit: HYPERS_PAGE, p_offset: offset })) as never,
    "hyped_by",
  );
  return { people, last: people.length < HYPERS_PAGE };
}
