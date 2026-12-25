import { useSyncExternalStore } from "react";
import type { Words } from "./rows";

/**
 * What you just rewrote on a post, until the next read brings it: the web's
 * liveCaption and liveBody. Kept here and not in the card, because a list
 * throws a card away when it scrolls off and would draw the old words when
 * it came back.
 *
 * Used only while the post still arrives with the words that were edited, so
 * a later edit made on the website is not covered by this one.
 */
type Edit = { from: Words; to: Words };
let edits: ReadonlyMap<string, Edit> = new Map();
const listeners = new Set<() => void>();
const blank = (v: string | null | undefined) => v || null;

export function rememberWords(id: string, loaded: Words, to: Words): void {
  edits = new Map(edits).set(id, { from: { caption: loaded.caption, body: loaded.body }, to });
  listeners.forEach((l) => l());
}

export function wordsOf(all: ReadonlyMap<string, Edit>, id: string, loaded: Words): Words {
  const e = all.get(id);
  const same = e && blank(e.from.caption) === blank(loaded.caption) && blank(e.from.body) === blank(loaded.body);
  return same ? e.to : loaded;
}

export const editsNow = () => edits;

export function useWords(id: string, loaded: Words): Words {
  const all = useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, editsNow);
  return wordsOf(all, id, loaded);
}
