import { canEdit } from "@hypefy/core/chat-gestures";
import { readGiphySticker } from "@hypefy/core/giphy-sticker";
import { forwardedBody } from "@hypefy/core/chat-forward";
import type { ChatMessage, ReactionRow } from "./load";

/**
 * The thread's own small questions, as the web's RealChatView answers them.
 *
 * Pure, so each is tested by running it. The layout rules (whose face, how
 * far it rises, day labels, the time) are core's chat-rows, which the web
 * reads too; these are the ones the web keeps inside the component.
 */

export type ReactionChip = { emoji: string; count: number; mine: boolean };

/** emoji → { count, mine } per message: the web's reactionsByMsg. */
export function groupReactions(rows: readonly ReactionRow[], me: string | null): Map<string, ReactionChip[]> {
  const tmp = new Map<string, Map<string, { count: number; mine: boolean }>>();
  for (const r of rows) {
    if (!tmp.has(r.message_id)) tmp.set(r.message_id, new Map());
    const em = tmp.get(r.message_id)!;
    const cur = em.get(r.emoji) ?? { count: 0, mine: false };
    cur.count += 1;
    if (r.user_id === me) cur.mine = true;
    em.set(r.emoji, cur);
  }
  const out = new Map<string, ReactionChip[]>();
  for (const [mid, em] of tmp) out.set(mid, [...em.entries()].map(([emoji, v]) => ({ emoji, ...v })));
  return out;
}

/**
 * Your reaction on one message, after you tap an emoji: one per person, the
 * same emoji again takes it back, another emoji replaces it. The web's
 * toggleReaction, which the server's toggle_reaction mirrors.
 */
export function toggleReactionRows(
  prev: readonly ReactionRow[],
  messageId: string,
  me: string,
  emoji: string,
): ReactionRow[] {
  const mineRow = prev.find((r) => r.message_id === messageId && r.user_id === me);
  const without = prev.filter((r) => !(r.message_id === messageId && r.user_id === me));
  if (mineRow && mineRow.emoji === emoji) return without;
  return [...without, { message_id: messageId, user_id: me, emoji }];
}

/**
 * What a reply quotes, in the web's words (lib/chat-thread msgSnippet).
 *
 * Not imported: msgSnippet reads the web's end-to-end envelope and music
 * modules, which the phone does not carry. The kinds below are every kind
 * the web names; tests/mobile-dm-thread-web.test.ts runs both on the same
 * messages so the words cannot drift.
 */
export function quoteSnippet(m: Pick<ChatMessage, "is_unsent" | "kind" | "body" | "metadata">): string {
  if (m.is_unsent) return "Unsent message";
  switch (m.kind) {
    case "gif": return readGiphySticker({ kind: m.kind, metadata: m.metadata }) ? "Sticker" : "GIF";
    case "sticker": return "Sticker";
    case "sticker_pack": return "Sticker pack";
    case "image": return "Photo";
    case "video": return "Video";
    case "voice": return "Voice note";
    case "shot": return "Shot";
    case "post": return "Post";
    case "oneshot": return "Photo";
    case "poll": return m.body ? `Poll: ${m.body}` : "Poll";
    default: return forwardedBody(m.body) ?? "Message";
  }
}

export type HeldAction = "reply" | "copy" | "edit" | "unsend" | "report";

/**
 * The rows of the hold menu, in the web's order, for what the phone can do.
 *
 * The web's menu is Reply, Select, Forward, Copy, Add to favourites, Pin,
 * Edit, then Unsend on yours or Report on theirs. Select, Forward,
 * favourites and Pin are not on the phone (see app/messages/[id].tsx);
 * the rest keep the web's conditions.
 */
export function heldActions(
  m: Pick<ChatMessage, "id" | "sender_id" | "kind" | "created_at" | "is_unsent" | "body">,
  me: string,
  now: number,
): HeldAction[] {
  const out: HeldAction[] = ["reply"];
  if (m.body && m.kind !== "album") out.push("copy");
  const kind = m.kind ?? "text";
  if (canEdit({ ...m, kind, is_unsent: !!m.is_unsent }, me, now) && kind === "text") out.push("edit");
  out.push(m.sender_id === me ? "unsend" : "report");
  return out;
}

/** A row the server changed (unsent, edited, pinned), merged into the thread. */
export function mergeUpdate(prev: readonly ChatMessage[], next: ChatMessage): ChatMessage[] {
  return prev.map((x) => (x.id === next.id ? { ...x, ...next } : x));
}

/** The presence line's colour: the web's text-green-500 / text-yellow-400 / text-muted. */
export const PRESENCE_COLOUR = { online: "#22c55e", idle: "#facc15" } as const;
