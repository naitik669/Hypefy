/**
 * "Not interested" on a Shot takes it off the screen at once, with Undo.
 *
 * Naitik, 3 Dec 2026: "When clicked not interested it should remove the shot
 * from feed. And show option to undo". Before this it only recorded the
 * choice and refreshed the page, so the Shot stayed on screen.
 *
 * Undo is a deferral, the same as deleting your own Shot (lib/undoable): the
 * Shot leaves the feed now, and the hide is written to the database only
 * when the undo window closes (or the page is hidden, which flushes it).
 * Pressing Undo means it is never written, so there is no stored signal left
 * behind to take back. If Undo is pressed after the write has gone (a toast
 * that outlived the window, or a flush when the tab was hidden), the row is
 * deleted instead: 0125 gives hidden_content an own-row delete policy.
 *
 * Moved to packages/core (18 Dec 2026) so the phone's reel runs the same steps.
 */

/** The feed without what was dismissed this visit. Same array when nothing was. */
export function withoutDismissed<T extends { id: string }>(items: T[], dismissed: ReadonlySet<string>): T[] {
  if (dismissed.size === 0) return items;
  return items.filter((x) => !dismissed.has(x.id));
}

/**
 * Where the feed stands after the Shot on screen is taken out.
 *
 * Nothing moves when there is a slide after it: that slide slides into the
 * same place, which is what "taken off the feed" looks like. When it was the
 * last slide, the feed steps back one, rather than standing on nothing.
 */
export function activeAfterDrop(activeIdx: number, slideCount: number): number {
  return activeIdx < slideCount - 1 ? activeIdx : Math.max(0, slideCount - 2);
}

/** The slide a restored Shot is on, to go back to it. -1 if it is not there. */
export function slideOf(slides: readonly { kind: string; post?: { id: string } }[], id: string): number {
  return slides.findIndex((s) => s.kind === "post" && s.post?.id === id);
}

export type DismissDeps = {
  /** Take it off the feed. */
  drop: () => void;
  /** Put it back, and go to it. */
  restore: () => void;
  /** Write the hide. True when it was saved. */
  hide: () => Promise<boolean>;
  /** Take a written hide back. */
  unhide: () => Promise<boolean>;
  /** Hold `commit` for the undo window; the result cancels it. */
  schedule: (commit: () => Promise<void>) => () => void;
  /** Offer Undo, which runs `undo`. */
  offerUndo: (undo: () => void) => void;
  /** The hide could not be saved. */
  failed: () => void;
};

/**
 * The whole of it, in order: off the feed, the write held, Undo offered.
 *
 * A failed write leaves the Shot off this visit's feed and says so. Putting
 * it back under someone who has already swiped on would move the feed under
 * their thumb; the next visit simply shows it again.
 */
export function dismissShot(d: DismissDeps): void {
  d.drop();
  let undone = false;
  /** The write has started, so cancelling the timer no longer stops it. */
  let sent: Promise<boolean> | null = null;
  const cancel = d.schedule(async () => {
    if (undone) return;
    sent = d.hide();
    if (!(await sent)) d.failed();
  });
  d.offerUndo(() => {
    if (undone) return;
    undone = true;
    cancel();
    d.restore();
    // Too late to stop it: wait for it to land, then take it back.
    const late = sent;
    if (late) void late.then((saved) => (saved ? d.unhide() : false));
  });
}

/**
 * Where to go when several Shots leave at once, as a person's do when you
 * mute or block them: the first one still here after the one on screen, else
 * the last one before it. Null when nothing is left.
 */
export function shotAfter<P extends { id: string }>(
  slides: readonly { kind: string; post?: P }[],
  activeIdx: number,
  gone: (post: P) => boolean,
): string | null {
  const stays = (s: { kind: string; post?: P }) => s.kind === "post" && !!s.post && !gone(s.post);
  const next = slides.slice(activeIdx).find(stays) ?? slides.slice(0, activeIdx).reverse().find(stays);
  return next?.post?.id ?? null;
}
