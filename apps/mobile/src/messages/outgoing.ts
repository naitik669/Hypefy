import type { ChatMessage } from "./load";

/**
 * Messages sent from this phone, from the tap to the server's row.
 *
 * A sent message is drawn at once as a stand-in (id `temp-...`). Two things
 * then race to replace it: the row send_message returns, and the same row
 * coming back through the chat's channel. Reading what was missed can bring
 * it too. Whichever is first takes the stand-in's place; the rest find the
 * row already there.
 *
 * Not shared with the web's lib/chat-settle, which asks the same question of
 * a different list. The web's stand-ins can be photos and sealed envelopes,
 * and one send waits for the last, so a stand-in is only ever matched to its
 * own row. Here the box stays open while a message goes, several can be on
 * their way, and one that failed stays among them, so which stand-in a row
 * belongs to has to be worked out.
 */

/** How long one try may take. Android gives a request no limit of its own. */
export const SEND_LIMIT_MS = 30_000;

/** Before every message there is: where an empty chat reads from. */
export const FROM_THE_START = "1970-01-01T00:00:00Z";

/** On this phone only: on its way, or not sent. */
export function isStandIn(m: ChatMessage): boolean {
  return m._status !== undefined;
}

/** The list key: the stand-in's, kept once the real row takes over, so the bubble is not drawn anew. */
export function rowKey(m: ChatMessage): string {
  return m._key ?? m.id;
}

/** When the newest of the server's rows was made. A stand-in carries the phone's clock, which may be wrong. */
export function newestAt(list: readonly ChatMessage[], from = FROM_THE_START): string {
  return list.reduce((at, m) => (!isStandIn(m) && m.created_at > at ? m.created_at : at), from);
}

export function standIn(o: {
  key: string;
  conversationId: string;
  me: string;
  body: string;
  replyToId: string | null;
  now: string;
  shown: readonly ChatMessage[];
  /** Everything up to here has been read: where to look for it before trying again. */
  after: string;
}): ChatMessage {
  const newest = newestAt(o.shown);
  return {
    id: o.key,
    conversation_id: o.conversationId,
    sender_id: o.me,
    body: o.body,
    kind: "text",
    // Never before the message it is drawn under, whatever the phone's clock says.
    created_at: o.now > newest ? o.now : newest,
    is_unsent: false,
    removed_at: null,
    metadata: null,
    reply_to_id: o.replyToId,
    _status: "pending",
    _key: o.key,
    _after: o.after,
  };
}

/** The server's rows in its own order, then what has not arrived. */
function inOrder(list: ChatMessage[]): ChatMessage[] {
  const sent = list.filter((m) => !isStandIn(m)).sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  return [...sent, ...list.filter(isStandIn)];
}

const takeOver = (was: ChatMessage, row: ChatMessage): ChatMessage => ({
  ...was,
  ...row,
  _status: undefined,
  _after: undefined,
  _key: rowKey(was),
});

/**
 * Which stand-in this row of mine is, or -1. One on its way comes before one
 * that failed: the same words sent twice are two messages, and the row that
 * just arrived belongs to the try still being made.
 */
function standInFor(list: readonly ChatMessage[], row: ChatMessage, me: string): number {
  if (row.sender_id !== me) return -1;
  const same = (state: ChatMessage["_status"]) =>
    list.findIndex(
      (m) =>
        m._status === state &&
        // One already read when this was written is an older message with the same words.
        !(m._after && row.created_at <= m._after) &&
        m.kind === row.kind &&
        m.body === row.body &&
        (m.reply_to_id ?? null) === (row.reply_to_id ?? null),
    );
  const going = same("pending");
  return going !== -1 ? going : same("failed");
}

/** Rows from the server, through the channel or read after a gap: each once, in its place. */
export function settleRows(prev: ChatMessage[], rows: readonly ChatMessage[], me: string): ChatMessage[] {
  if (rows.length === 0) return prev;
  const next = [...prev];
  for (const row of rows) {
    const held = next.findIndex((m) => m.id === row.id);
    const at = held !== -1 ? held : standInFor(next, row, me);
    if (held !== -1) next[held] = { ...next[held], ...row };
    else if (at !== -1) next[at] = takeOver(next[at], row);
    else next.push(row);
  }
  return inOrder(next);
}

/** A chat read afresh, with what this phone had not finished sending when it was last on screen. */
export function withUnsent(read: readonly ChatMessage[], held: readonly ChatMessage[], me: string): ChatMessage[] {
  return settleRows(held.filter(isStandIn), [...read, ...held.filter((m) => !isStandIn(m))], me);
}

/** send_message answered with `row`, for the stand-in `key`. */
export function settleSent(prev: ChatMessage[], key: string, row: ChatMessage, me: string): ChatMessage[] {
  const at = prev.findIndex((m) => m.id === key);
  // It came through the channel first: only a stand-in still up has to go.
  if (prev.some((m) => m.id === row.id)) return at === -1 ? prev : prev.filter((m) => m.id !== key);
  // Its stand-in was taken by another message with the same words.
  if (at === -1) return settleRows(prev, [row], me);
  const next = [...prev];
  next[at] = takeOver(prev[at], row);
  return inOrder(next);
}

export function markStandIn(prev: ChatMessage[], key: string, state: "pending" | "failed"): ChatMessage[] {
  return prev.map((m) => (m.id === key && isStandIn(m) ? { ...m, _status: state } : m));
}

/**
 * What to keep as this chat's draft: what is in the box, or the words of
 * messages that did not go when the box is empty. Not of one still on its
 * way, which may yet arrive.
 */
export function wordsToKeep(box: string, list: readonly ChatMessage[] | null): string {
  if (box.trim()) return box;
  return (list ?? []).flatMap((m) => (m._status === "failed" && m.body ? [m.body] : [])).join("\n");
}

/**
 * What `run` comes to, or `late` when it takes longer than `ms`. A request
 * from a phone that slept may never be answered, and must not hold up what
 * waits for it.
 */
export function orElse<T>(run: Promise<T>, ms: number, late: T): Promise<T> {
  return new Promise((done, failed) => {
    const timer = setTimeout(() => done(late), ms);
    run.then(done, failed).finally(() => clearTimeout(timer));
  });
}

/**
 * Runs one at a time. Asked while one is running, it runs once more after,
 * however many asked: an answer already on its way may be too old for them.
 */
export function oneAtATime<T>(): (run: () => Promise<T>) => Promise<T> {
  let going: Promise<T> | null = null;
  let next: Promise<T> | null = null;
  const start = (run: () => Promise<T>): Promise<T> => {
    const mine = run();
    going = mine;
    const done = () => {
      if (going === mine) going = null;
    };
    mine.then(done, done);
    return mine;
  };
  return (run) => {
    if (!going) return start(run);
    const after = () => {
      next = null;
      return start(run);
    };
    return (next ??= going.then(after, after));
  };
}
