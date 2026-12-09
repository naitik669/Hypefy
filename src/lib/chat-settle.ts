import type { ChatMsg } from "@/lib/chat-thread";

/**
 * Where a message this device sent meets the row the server made for it.
 *
 * Every send puts a stand-in in the thread at once (id `temp-…`), then two
 * things race to replace it with the real row: the send RPC's return value
 * and the realtime INSERT echo of the same row. Whichever lands first
 * swaps the stand-in for the row; the second finds the row already there.
 *
 * Pure functions over the message list, so the thread's setState calls
 * stay one line and a test can drive the race in either order.
 */

/**
 * The React key for a message row.
 *
 * Not the id: settling changes the id from `temp-…` to the row's uuid, and
 * a row keyed by id is then a different element to React — the stand-in is
 * unmounted, a fresh bubble mounts and its entrance animation plays again.
 * That second play was the "blinks twice" on every send (9 Dec 2026). The
 * stand-in's id is carried across the swap as `_key`, so the bubble that
 * appeared when you pressed send is the one that stays.
 */
export function rowKey(m: ChatMsg): string {
  return m._key ?? m.id;
}

/** The key of the newest row, or null for an empty thread. */
export function lastRowKey(list: ChatMsg[]): string | null {
  const last = list[list.length - 1];
  return last ? rowKey(last) : null;
}

/** The send RPC came back with `real`, the row for stand-in `tempId`. */
export function settleSent(prev: ChatMsg[], tempId: string, real: ChatMsg): ChatMsg[] {
  // If the realtime echo already added the real row, just drop the temp —
  // and when the echo already replaced it, there is nothing to drop, so hand
  // back the same list: a new array is a re-render of every row for nothing.
  if (prev.some((m) => m.id === real.id)) {
    return prev.some((m) => m.id === tempId) ? prev.filter((m) => m.id !== tempId) : prev;
  }
  return prev.map((m) => (m.id === tempId ? { ...m, ...real, _status: undefined, _key: rowKey(m) } : m));
}

/**
 * A realtime INSERT arrived. Returns the list unchanged if the row is
 * already held, replaces my own stand-in if this is its echo, else appends.
 */
export function settleEcho(prev: ChatMsg[], m: ChatMsg, currentUserId: string): ChatMsg[] {
  if (prev.some((x) => x.id === m.id)) return prev; // already have the real row
  // Reconcile my own optimistic temp if the realtime echo wins the
  // race against the send RPC's return — replace it instead of
  // appending a duplicate.
  if (m.sender_id === currentUserId) {
    // An encrypted message's optimistic copy holds the plaintext,
    // so compare against the envelope we actually sent.
    const tempIdx = prev.findIndex(
      (x) => x.id.startsWith("temp-") && x.kind === m.kind && (x.body === m.body || (!!x._cipher && x._cipher === m.body)),
    );
    if (tempIdx !== -1) {
      const copy = [...prev];
      const was = prev[tempIdx];
      copy[tempIdx] = { ...m, post: null, _preview: was._preview, _localUrl: was._localUrl, _key: rowKey(was) };
      return copy;
    }
  }
  return [...prev, { ...m, post: null }];
}
