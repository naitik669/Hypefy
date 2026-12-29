import type { FollowState } from "@hypefy/core/follow";

/**
 * What the phone knows about each post, Shot, Show and author on screen: your
 * hype, save, rehype and follow, and the counts beside them.
 *
 * Kept here and not in the card, because a list throws a card away when it
 * scrolls off. One drawn again from what the feed was loaded with showed
 * your hype as not given, and the next tap took it back. Follow is kept by
 * author, so every card of theirs says the same.
 *
 * Who wins, when a read and a tap disagree:
 *  - while a tap is being written, the tap is what shows;
 *  - a read that began before the tap was answered knows nothing of it, so
 *    it is dropped;
 *  - of two reads, the one that began later wins, whichever answers first;
 *  - a tap that is refused leaves whatever the reads last said.
 *
 * It belongs to one account. Another account, or none, empties it, and
 * anything still on its way for the last one is dropped (belongTo).
 *
 * The Shots reel keeps its own (app/(tabs)/shots.tsx) and reads none of this.
 */
export type MarkKind = "post" | "shot" | "show" | "author";
export type Marks = {
  hyped: boolean;
  hypes: number;
  saved: boolean;
  rehyped: boolean;
  rehypes: number;
  comments: number;
  follow: FollowState;
};
type Field = keyof Marks;
type Kept = { value: unknown; at: number; tap?: { value: unknown } };

/** Counts reads and answers in the order they happen; a phone's clock can step back. */
let clock = 0;
/** Which account's visit this is. */
let era = 0;
let owner: string | null = null;
const kept = new Map<string, Kept>();
const listeners = new Set<() => void>();
const forgetters = new Set<() => void>();

const keyOf = (kind: MarkKind, id: string, field: Field) => `${kind}:${id}:${field}`;
const fieldsOf = (values: Partial<Marks>) => (Object.keys(values) as Field[]).filter((f) => values[f] !== undefined);
const tell = () => listeners.forEach((l) => l());

export function onMarks(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Anything else kept for one account at a time (feed/polls) is emptied with this. */
export function onForget(fn: () => void): void {
  forgetters.add(fn);
}

/** Whose marks these are. Somebody else's, or nobody's, starts empty. */
export function belongTo(userId: string | null): void {
  if (userId === owner) return;
  owner = userId;
  era += 1;
  kept.clear();
  forgetters.forEach((f) => f());
  tell();
}

/** Follows who is signed in, so signing out empties this at once (app/_layout). Returns the stop. */
export function followOwner(auth: {
  onAuthStateChange(fn: (event: string, session: { user: { id: string } } | null) => void): { data: { subscription: { unsubscribe(): void } } };
}): () => void {
  const { data } = auth.onAuthStateChange((_event, session) => belongTo(session?.user.id ?? null));
  return () => data.subscription.unsubscribe();
}

export function readMark<F extends Field>(kind: MarkKind, id: string, field: F): Marks[F] | undefined {
  const k = kept.get(keyOf(kind, id, field));
  return (k?.tap ? k.tap.value : k?.value) as Marks[F] | undefined;
}

export function markBusy(kind: MarkKind, id: string, field: Field): boolean {
  return !!kept.get(keyOf(kind, id, field))?.tap;
}

/** When a read began, and for which visit. Take it BEFORE asking. */
export type Read = { at: number; era: number };

export function beginRead(userId: string): Read {
  belongTo(userId);
  return { at: ++clock, era };
}

/** What a read said. */
export function noteRead(read: Read, kind: MarkKind, seen: Iterable<readonly [string, Partial<Marks>]>): void {
  if (read.era !== era) return;
  for (const [id, values] of seen) {
    for (const field of fieldsOf(values)) {
      const key = keyOf(kind, id, field);
      const now = kept.get(key);
      if (now && now.at > read.at) continue;
      // The follows table does not hold requests, so "not following" cannot say a request has gone.
      if (field === "follow" && values.follow === "none" && now?.value === "requested") continue;
      kept.set(key, { value: values[field], at: read.at, tap: now?.tap });
    }
  }
  tell();
}

/** One yes or no for each thing asked about, from the set a read answered with. */
export function noteSet(read: Read, kind: MarkKind, field: "hyped" | "saved" | "rehyped", asked: readonly string[], yes: ReadonlySet<string>): void {
  noteRead(read, kind, asked.map((id) => [id, { [field]: yes.has(id) }] as const));
}

/** Something already written elsewhere (the peek over a grid). */
export function noteDone(kind: MarkKind, id: string, values: Partial<Marks>): void {
  noteRead({ at: ++clock, era }, kind, [[id, values]]);
}

export type Tap = {
  /** It was written: what the server said, or the guess where it said nothing. */
  settle(said?: Partial<Marks>): void;
  /** It was refused. False when the account has changed since, and there is nobody to tell. */
  fail(): boolean;
};

/**
 * Shows `next` until it is answered. `from` is what the card showed, for one
 * no read has told us about. Null while an earlier tap on it is unanswered:
 * two overlapping toggles race, and the last to answer would win.
 */
export function tap(kind: MarkKind, id: string, next: Partial<Marks>, from: Partial<Marks>): Tap | null {
  const fields = fieldsOf(next);
  if (fields.some((f) => markBusy(kind, id, f))) return null;
  const mine = era;
  for (const f of fields) {
    const key = keyOf(kind, id, f);
    kept.set(key, { ...(kept.get(key) ?? { value: from[f], at: 0 }), tap: { value: next[f] } });
  }
  tell();
  const end = (to: (f: Field, k: Kept) => Kept): boolean => {
    if (mine !== era) return false;
    for (const f of fields) {
      const key = keyOf(kind, id, f);
      const k = kept.get(key);
      if (k) kept.set(key, to(f, k));
    }
    tell();
    return true;
  };
  return {
    settle(said = {}) {
      const at = ++clock;
      end((f) => ({ value: said[f] ?? next[f], at }));
    },
    fail: () => end((_f, k) => ({ value: k.value, at: k.at })),
  };
}

/** A comment sent (+1), taken off (-1) or brought back (+1). Nothing if the count was never read. */
export function moveComments(kind: "post" | "shot", id: string, by: number): void {
  const now = readMark(kind, id, "comments");
  if (now !== undefined) noteDone(kind, id, { comments: Math.max(0, now + by) });
}
