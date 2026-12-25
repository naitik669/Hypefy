/**
 * The arithmetic behind a poll under a post, kept apart from the component so
 * it can be driven directly and so the Expo app can use the same rules when
 * it starts showing post polls (today it does not show them at all).
 *
 * A post poll is one changeable vote per person (poll_votes, 0016). Ballots
 * are private to the voter (0027); the counts come from get_poll_counts.
 */

export type Poll = { options: string[] };

/** Parse a posts.poll jsonb defensively — bad shapes become null. */
export function parsePoll(raw: unknown): Poll | null {
  if (!raw || typeof raw !== "object") return null;
  const opts = (raw as Record<string, unknown>).options;
  if (!Array.isArray(opts)) return null;
  const options = opts.map((o) => String(o)).filter((o) => o.trim().length > 0).slice(0, 4);
  return options.length >= 2 ? { options } : null;
}

/**
 * Whether the counts are on screen.
 *
 * Your own poll shows them straight away, because the results are why you
 * asked. Anyone else sees them only after voting: showing them first turns a
 * question into a bandwagon. The DM poll and the Show poll follow the same
 * rule (show-stickers.ts, `revealed`).
 */
export function pollRevealed(isOwn: boolean, myVote: number | null): boolean {
  return isOwn || myVote !== null;
}

/**
 * Whole-number percentages that add up to exactly 100.
 *
 * Rounding each share on its own can show 33% + 33% + 33% or 50% + 50% + 1%,
 * which reads as a bug on a card whose whole job is the split. Largest
 * remainder: floor every share, then hand the missing points to the options
 * that lost the most to the floor, earlier option first on a tie so the
 * answer is the same on every render.
 */
export function pollPercents(counts: readonly number[]): number[] {
  const safe = counts.map((c) => (Number.isFinite(c) && c > 0 ? c : 0));
  const total = safe.reduce((a, b) => a + b, 0);
  if (total === 0) return safe.map(() => 0);
  const exact = safe.map((c) => (c * 100) / total);
  const out = exact.map(Math.floor);
  let missing = 100 - out.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, rest: x - Math.floor(x) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (missing <= 0) break;
    out[i] += 1;
    missing -= 1;
  }
  return out;
}

/**
 * The options in the lead. Several on a tie; none before anyone has voted,
 * because a 0-0 poll has no winner to tag.
 */
export function pollLeaders(counts: readonly number[]): Set<number> {
  const max = Math.max(0, ...counts);
  const lead = new Set<number>();
  if (max === 0) return lead;
  counts.forEach((c, i) => {
    if (c === max) lead.add(i);
  });
  return lead;
}

/**
 * The counts after the viewer's vote moves from `from` to `to`: one added to
 * the new choice and, when there was one, taken off the old. Never below zero,
 * so a stale tally that missed your earlier vote cannot show a negative.
 */
export function moveVote(counts: readonly number[], from: number | null, to: number): number[] {
  // Voting for what you already chose changes nothing.
  if (from === to) return counts.slice();
  return counts.map((n, i) => {
    let next = n;
    if (i === to) next += 1;
    if (i === from) next -= 1;
    return Math.max(0, next);
  });
}

/** How many options a folded poll shows before "Show more". */
export const PEEK_ROWS = 2;

/**
 * Which options a folded poll shows, in letter order, or null when the poll
 * is short enough to show whole (direction D, "Peek two", 2 Dec 2026).
 *
 * Before the counts are on screen it is the first two: the order the author
 * wrote them in, nothing ranked, so the peek does not steer the vote. Once
 * they are on screen it is your pick first, then the most votes (the earlier
 * option on a tie), so the folded card always answers "what did I pick" and
 * "what is winning". Your own poll has no pick, so it is the top two.
 */
export function pollPeek(
  counts: readonly number[],
  myVote: number | null,
  revealed: boolean,
): number[] | null {
  const n = counts.length;
  if (n <= PEEK_ROWS) return null;
  if (!revealed) return Array.from({ length: PEEK_ROWS }, (_, i) => i);
  const picked: number[] = [];
  if (myVote !== null && myVote >= 0 && myVote < n) picked.push(myVote);
  const byVotes = counts
    .map((c, i) => ({ i, c: Number.isFinite(c) && c > 0 ? c : 0 }))
    .sort((a, b) => b.c - a.c || a.i - b.i);
  for (const { i } of byVotes) {
    if (picked.length >= PEEK_ROWS) break;
    if (!picked.includes(i)) picked.push(i);
  }
  return picked.sort((a, b) => a - b);
}
