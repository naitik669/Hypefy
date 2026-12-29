import { useCallback, useSyncExternalStore } from "react";
import { undoable } from "../comments/actions";
import { deleteWithUndo } from "../shots/owner";
import { clearToast, toast } from "../ui/toast";

/**
 * Your own posts and Shows that have left the screen: deleted (now, or once
 * Undo's five seconds pass) or archived.
 *
 * Kept for the whole app and not by a screen, because the screen that does
 * it is often the one that closes: deleting a Show closes its viewer, and a
 * post deleted on its own page must be off Home too. A list leaves out what
 * is in here, so a refresh inside the five seconds does not bring it back.
 */
export type OwnKind = "post" | "show";
const keyOf = (kind: OwnKind, id: string) => `${kind}:${id}`;

let gone: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const waiting = new Set<{ flush: () => void }>();

function set(key: string, away: boolean) {
  const next = new Set(gone);
  if (away) next.add(key);
  else next.delete(key);
  gone = next;
  listeners.forEach((l) => l());
}

export function isGone(kind: OwnKind, id: string): boolean {
  return gone.has(keyOf(kind, id));
}

/** Takes one off every list without deleting it: archived. */
export function takeAway(kind: OwnKind, id: string): void {
  set(keyOf(kind, id), true);
}

/** Redraws when something goes or comes back; returns the test for one, the same until then. */
export function useGone(): (kind: OwnKind, id: string) => boolean {
  const now = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => gone,
  );
  return useCallback((kind: OwnKind, id: string) => now.has(keyOf(kind, id)), [now]);
}

/** Runs `then` each time something goes or comes back. */
export function onGone(then: () => void): () => void {
  listeners.add(then);
  return () => listeners.delete(then);
}

/** Runs every delete still inside its Undo window. */
export function flushHeld(): void {
  [...waiting].forEach((h) => h.flush());
}

/**
 * Off the screen now, deleted after Undo's window; back with the reason if
 * the delete is refused. shots/owner's deleteWithUndo, with the app's own
 * toast and list behind it.
 */
export function deleteOwn(args: {
  kind: OwnKind;
  id: string;
  /** "Post deleted". */
  said: string;
  /** Deletes the row: null when it went, else what to say. */
  remove: () => Promise<string | null>;
  /** Its files, once the row has gone. */
  release: () => void;
}): void {
  const key = keyOf(args.kind, args.id);
  let shown = 0;
  deleteWithUndo({
    drop: () => set(key, true),
    restore: () => set(key, false),
    remove: args.remove,
    release: args.release,
    schedule: (commit) => {
      const h = undoable(async () => {
        waiting.delete(h);
        clearToast(shown);
        await commit();
      });
      waiting.add(h);
      return () => {
        waiting.delete(h);
        h.cancel();
      };
    },
    offerUndo: (run) => {
      shown = toast(args.said, "plain", { label: "Undo", run });
    },
    failed: (problem) => toast(problem, "error"),
  });
}
