import { tolerate } from "@hypefy/core/query";
import { SHARED_KINDS, SHARED_SELECT, sortShared, type Shared, type SharedMedia, type SharedPost, type SharedRow, type SharedTab } from "@hypefy/core/chat-shared";

/**
 * What has been shared in one chat, from the phone: the reads of the web's
 * info page (src/app/(app)/messages/[threadId]/info/page.tsx) and the words
 * of its SharedPanel (src/components/messages/ConversationMedia.tsx).
 *
 * The sorting is core's sortShared, the same module the web uses, so the two
 * clients put the same message in the same tab.
 */

export const SHARED_EMPTY: Record<SharedTab, { title: string; text: string }> = {
  media: { title: "No photos or videos yet", text: "Photos and videos sent in this chat collect here." },
  posts: { title: "No posts or Shots yet", text: "Posts and Shots shared into this chat collect here." },
  more: { title: "Nothing here yet", text: "Voice notes, files and links sent in this chat collect here." },
};
/** When a sender filter leaves nothing (the web's words). */
export const SHARED_EMPTY_FILTERED = { title: "Nothing from them here", text: "Try All to see everything shared in this chat." };

/** The web's SHARED_TAB_ICONS labels; the icons are picked in the panel. */
export const SHARED_TAB_LABELS: Record<SharedTab, string> = {
  media: "Photos and videos",
  posts: "Posts and Shots",
  more: "Voice notes, files and links",
};

export const NO_SHARED: Shared = { media: [], posts: [], more: [] };

type Answer = { data: unknown; error: unknown };
type Chain = PromiseLike<Answer> & {
  select(columns: string): Chain;
  eq(column: string, value: string | boolean): Chain;
  in(column: string, values: string[]): Chain;
  ilike(column: string, pattern: string): Chain;
  order(column: string, opts: { ascending: boolean }): Chain;
  limit(n: number): Chain;
};
export type SharedClient = { from(table: string): Chain };

/**
 * The web's two reads: the media kinds (newest 300), and text messages
 * holding a link (newest 100), merged newest first and sorted into tabs.
 * A refused read counts as nothing shared, as the web's `?? []` does.
 */
export async function loadShared(client: SharedClient, conversationId: string): Promise<Shared> {
  const [kinds, links] = await Promise.all([
    client
      .from("messages")
      .select(SHARED_SELECT)
      .eq("conversation_id", conversationId)
      .in("kind", SHARED_KINDS)
      .eq("is_unsent", false)
      .order("created_at", { ascending: false })
      .limit(300),
    client
      .from("messages")
      .select("id, kind, body, sender_id, created_at")
      .eq("conversation_id", conversationId)
      .eq("kind", "text")
      .eq("is_unsent", false)
      .ilike("body", "%http%")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  const rows = [
    ...((tolerate(kinds, "shared media") ?? []) as SharedRow[]),
    ...((tolerate(links, "shared links") ?? []) as SharedRow[]),
  ].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return sortShared(rows);
}

/** "5 Dec" (the web's shortDate). */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short" });
}
/** "5 Dec, 3:04 PM" (the web's sentAt, under the viewer's sender). */
export function sentAt(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en", { day: "numeric", month: "short" })}, ${d.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })}`;
}

export type SharedPerson = { name: string; hue: number; avatarUrl: string | null };

/** "You" or the sender's name; "Them" when they've left. */
export function whoSent(id: string, me: string, people: Record<string, SharedPerson>): string {
  return id === me ? "You" : (people[id]?.name ?? "Them");
}

/** The third filter chip: "Others" in a group, the other person's name in a DM. */
export function theirsLabel(people: Record<string, SharedPerson>, me: string, isGroup: boolean): string {
  if (isGroup) return "Others";
  return Object.entries(people).find(([id]) => id !== me)?.[1].name ?? "Them";
}

/** The photo that was tapped, with the others sent in the same message. */
export function albumOf(all: SharedMedia[], open: SharedMedia): { items: SharedMedia[]; start: number } {
  const items = all.filter((m) => m.messageId === open.messageId);
  return { items, start: Math.max(0, items.findIndex((m) => m.id === open.id)) };
}

/** Where a shared post or Shot opens on the phone; a gone one opens nothing. */
export function sharedPostRoute(
  post: SharedPost,
): { pathname: "/post/[id]"; params: { id: string } } | { pathname: "/shots"; params: { start: string } } | null {
  if (!post.targetId) return null;
  return post.kind === "shot" ? { pathname: "/shots", params: { start: post.targetId } } : { pathname: "/post/[id]", params: { id: post.targetId } };
}

/** "0:07" for a voice note's length. */
export function voiceLength(seconds: number | undefined): string {
  if (!seconds || seconds <= 0) return "0:00";
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
