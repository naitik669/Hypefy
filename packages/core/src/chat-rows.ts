/**
 * How a chat thread lays out its rows: which message carries its sender's
 * face, how far that face is raised, where a new day starts and what it is
 * called, the time beside a message, and the six quick reactions.
 *
 * Moved from the web's lib/chat-thread.ts unchanged, so the phone's thread
 * draws its rows by the same rules. That file re-exports these.
 */

/** The quick reactions, in the order the hold menu offers them. */
export const QUICK = ["❤️", "🥰", "😂", "👍", "😮", "😢"];

/**
 * Does this message carry its sender's face?
 *
 * Only someone else's, and only the LAST of a run of theirs: one face at the
 * foot of what a person said, not one on every bubble. A run ends when the
 * next message is from someone else, is a notice from the thread itself, or
 * is on another day. Exported for tests.
 */
export function showsFace(
  m: { sender_id: string; kind: string; created_at: string },
  next: { sender_id: string; kind: string; created_at: string } | undefined,
  currentUserId: string,
): boolean {
  if (m.sender_id === currentUserId || m.kind === "system") return false;
  return !next || next.kind === "system" || next.sender_id !== m.sender_id || !sameDay(next.created_at, m.created_at);
}

/** Kinds whose time is written under the card, not inside the bubble. */
export const TIME_BELOW = new Set(["voice", "document", "album", "page_reply", "post", "shot"]);

/**
 * How far to raise the face so it sits level with the bubble's bottom edge,
 * in pixels.
 *
 * The face is lined up with the bottom of everything a message draws, and
 * two things can hang under the bubble: a reaction chip, which bites into
 * the bubble's edge and hangs 11px below it (21px tall, overlapping by 10), and, for cards, a
 * line with the time. Left alone, the face dropped beside those instead of
 * beside the words. Exported for tests.
 */
export function faceLift(m: { kind: string }, hasReactions: boolean, showTime: boolean): number {
  const REACTION = 11;
  const TIME_LINE = 17;
  return (hasReactions ? REACTION : 0) + (showTime && TIME_BELOW.has(m.kind) ? TIME_LINE : 0);
}

export function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
export function sameDay(a: string, b: string) {
  const x = new Date(a), y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}
export function dayLabel(iso: string) {
  const d = new Date(iso), now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff === -1) return "Tomorrow";
  if (diff > 1 && diff < 7)
    return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  return d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}
