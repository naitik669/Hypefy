import { moveVote } from "@hypefy/core/post-poll";
import { onForget } from "./marks";

/**
 * Every post poll's counts and your vote, by post.
 *
 * Kept here and not in the card, because a list throws a card away when it
 * scrolls off: each time it came back the poll would be asked for again, two
 * reads a card, and would grow its bars from nothing. It belongs to one
 * account and is emptied with feed/marks.
 *
 * A card drawn again more than STALE_MS after the counts were read asks for
 * them again, with the old ones on screen until the answer comes. If that
 * quiet read fails the old ones stay; only a poll with nothing to show says
 * it did not load, and the next card drawn of it asks again.
 */
export type PollCard = {
  /** Votes by option number, null until they have been read. */
  votes: Readonly<Record<number, number>> | null;
  mine: number | null;
  loadFailed: boolean;
  busy: boolean;
  saveFailed: boolean;
};

type Answer = PromiseLike<{ data: unknown; error: unknown }>;
export type PollClient = {
  rpc(fn: string, args: Record<string, unknown>): Answer;
  from(table: string): {
    select(columns: string): { eq(column: string, value: string): { maybeSingle(): Answer } };
    upsert(row: Record<string, unknown>, options: { onConflict: string }): Answer;
  };
};

export const STALE_MS = 60_000;
const EMPTY: PollCard = { votes: null, mine: null, loadFailed: false, busy: false, saveFailed: false };

type Kept = { card: PollCard; readAt: number; reading: boolean; /** Votes started: a read that spans one knows nothing of it. */ votes: number };
const kept = new Map<string, Kept>();
const listeners = new Set<() => void>();

onForget(() => {
  kept.clear();
  listeners.forEach((l) => l());
});

export function onPolls(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const readPoll = (postId: string): PollCard => kept.get(postId)?.card ?? EMPTY;

/** Another account's entry is a new one, so an answer still on its way for the last account changes nothing on screen. */
function put(k: Kept, card: Partial<PollCard>): void {
  k.card = { ...k.card, ...card };
  listeners.forEach((l) => l());
}

export async function loadPoll(db: PollClient, postId: string, now = Date.now()): Promise<void> {
  const k = kept.get(postId) ?? { card: EMPTY, readAt: 0, reading: false, votes: 0 };
  kept.set(postId, k);
  if (k.reading || k.card.busy || (k.card.votes && now - k.readAt < STALE_MS)) return;
  k.reading = true;
  const began = k.votes;
  try {
    // The counts come from a function: ballots are private, and the table
    // answers only with your own.
    const [tally, mine] = await Promise.all([
      db.rpc("get_poll_counts", { p_post_id: postId }),
      db.from("poll_votes").select("option_idx").eq("post_id", postId).maybeSingle(),
    ]);
    if (tally.error || mine.error) throw tally.error ?? mine.error;
    if (k.votes !== began) return;
    const votes: Record<number, number> = {};
    for (const row of (tally.data ?? []) as { option_idx: number; votes: number | string }[]) votes[row.option_idx] = Number(row.votes);
    k.readAt = now;
    put(k, { votes, mine: (mine.data as { option_idx: number } | null)?.option_idx ?? null, loadFailed: false });
  } catch (e) {
    console.warn("[feed] poll did not load", e);
    if (!k.card.votes) put(k, { loadFailed: true });
  } finally {
    k.reading = false;
  }
}

/** The poll's counts in its options' order. */
export function countsOf(card: PollCard, options: number): number[] {
  return Array.from({ length: options }, (_, i) => card.votes?.[i] ?? 0);
}

/** Moves your vote at once, and back if it is refused. Answers whether there was anything to do. */
export function castVote(db: PollClient, postId: string, voterId: string, options: number, to: number): boolean {
  const k = kept.get(postId);
  if (!k || !k.card.votes || k.card.busy || k.card.mine === to) return false;
  const { votes, mine } = k.card;
  k.votes += 1;
  put(k, { votes: { ...moveVote(countsOf(k.card, options), mine, to) }, mine: to, busy: true, saveFailed: false });
  void (async () => {
    try {
      const { error } = await db.from("poll_votes").upsert({ post_id: postId, voter_id: voterId, option_idx: to }, { onConflict: "post_id,voter_id" });
      if (error) throw error;
      put(k, { busy: false });
    } catch (e) {
      console.warn("[feed] vote not saved", e);
      put(k, { votes, mine, busy: false, saveFailed: true });
    }
  })();
  return true;
}
