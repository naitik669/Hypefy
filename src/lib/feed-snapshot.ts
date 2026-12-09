/**
 * The Home feed as you left it, for Back.
 *
 * Measured 9 Dec 2026 against the production build: scroll 61 posts down,
 * open a profile, press Back, and Home was at the top with every page past
 * the first gone. Even five posts down, Back put you at the top. The page
 * remounts and seeds itself from the server's first page, so the pages that
 * scrolling had appended no longer exist to scroll back to.
 *
 * So FeedList keeps what it has loaded here, in memory, and on a Back (see
 * lib/came-back) starts from it instead of the server's page, then puts the
 * card you were on back where it was. In memory and not in storage: a
 * reload is a fresh start, and a feed is too big to serialise on every
 * scroll.
 */

/** Your own hype and save on a post, as the card last showed them. */
export type Own = { hyped: boolean; saved: boolean };

type WithOwn = { id: string; initialHyped?: boolean; initialSaved?: boolean };

const own = new Map<string, Own>();

/**
 * Written by each card whenever its own hype or save changes, so that a
 * post hyped just before leaving is not drawn un-hyped on the way back:
 * the snapshot's copy of the post carries the state it was fetched with.
 */
export function noteOwn(id: string, state: Own): void {
  own.set(id, state);
}

/** The posts with the latest of your own hypes and saves laid over them. */
export function withOwn<T extends WithOwn>(posts: readonly T[], seen: ReadonlyMap<string, Own> = own): T[] {
  return posts.map((p) => {
    const o = seen.get(p.id);
    if (!o) return p;
    if (o.hyped === p.initialHyped && o.saved === p.initialSaved) return p;
    return { ...p, initialHyped: o.hyped, initialSaved: o.saved };
  });
}

/**
 * One feed, for one account. A second account on the same device never
 * gets the first one's feed back.
 */
let kept: { userId: string; data: unknown } | null = null;

export function keepFeed<T>(userId: string, data: T): void {
  kept = { userId, data };
}

export function takeFeed<T>(userId: string): T | null {
  if (!kept || kept.userId !== userId) return null;
  return kept.data as T;
}

/**
 * The anchor written into came-back: which card, and how far below the top
 * of the window its top edge sat. "post-<id>@312".
 */
export function anchorOf(key: string, top: number): string {
  return `${key}@${Math.round(top)}`;
}

export function readAnchor(raw: string | null): { key: string; top: number } | null {
  if (!raw) return null;
  const at = raw.lastIndexOf("@");
  if (at <= 0) return null;
  const top = Number(raw.slice(at + 1));
  if (!Number.isFinite(top)) return null;
  return { key: raw.slice(0, at), top };
}

/**
 * The card to remember: the first whose bottom edge is below `edge` (the
 * header), given each card's key and its box relative to the window.
 */
export function firstVisible(
  cards: readonly { key: string; top: number; bottom: number }[],
  edge: number,
): { key: string; top: number } | null {
  for (const c of cards) if (c.bottom > edge) return { key: c.key, top: c.top };
  return null;
}

/** Where the window must scroll to put a card whose top is `elTop` now
 *  (relative to the window, at scroll `scrollY`) back at `wantTop`. */
export function scrollFor(elTop: number, scrollY: number, wantTop: number): number {
  return Math.max(0, Math.round(elTop + scrollY - wantTop));
}
