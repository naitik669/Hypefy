import { beginRead, noteRead } from "../feed/marks";

/**
 * Hyping and replying to a Show from its viewer: what the web's ShowViewer
 * reads and writes (loadHype, sendReply). Your hype itself is kept and
 * toggled through feed/marks, so going back a Show finds the star as you
 * left it.
 */

type Answer = PromiseLike<{ data: unknown; error: unknown }>;
type Query = { eq(column: string, value: string): Query; maybeSingle(): Answer };
export type ReactClient = {
  from(table: string): { select(columns: string): Query };
  rpc(fn: string, args: Record<string, unknown>): Answer;
};

/** Whether you hyped it, and how many have. A half that does not load is left as it was, never as "no" or 0. */
export async function loadShowHype(client: ReactClient, showId: string, viewerId: string): Promise<void> {
  const read = beginRead(viewerId);
  const [mine, total] = await Promise.all([
    client.from("hypes").select("id").eq("user_id", viewerId).eq("target_type", "show").eq("target_id", showId).maybeSingle(),
    client.from("shows").select("hype_count").eq("id", showId).maybeSingle(),
  ]);
  const count = (total.data as { hype_count?: number | null } | null)?.hype_count;
  noteRead(read, "show", [
    [showId, { ...(mine.error ? {} : { hyped: !!mine.data }), hypes: count ?? undefined }],
  ]);
}

/** The web's words. */
export const REPLY_WORDS = {
  sent: "Reply sent ⚡",
  failed: "Couldn't send reply",
  restricted: "They only accept DMs from people they follow",
  blocked: "Can't reply to this account",
} as const;

function problemOf(error: unknown): string {
  const said = String((error as { message?: unknown } | null)?.message ?? "");
  if (said.includes("dm_restricted")) return REPLY_WORDS.restricted;
  if (said.includes("blocked")) return REPLY_WORDS.blocked;
  return REPLY_WORDS.failed;
}

/**
 * A reply is a message in your chat with its author. The Show it answers
 * travels in the metadata (0191, 0239), which the chat draws above the words.
 */
export async function sendShowReply(client: ReactClient, show: { id: string; user_id: string }, text: string): Promise<{ ok: true } | { ok: false; problem: string }> {
  try {
    const chat = await client.rpc("get_or_create_dm", { p_other: show.user_id });
    if (chat.error || !chat.data) throw chat.error;
    const sent = await client.rpc("send_message", {
      p_conversation_id: chat.data,
      p_body: text,
      p_kind: "text",
      p_metadata: { show_id: show.id },
    });
    if (sent.error) throw sent.error;
    return { ok: true };
  } catch (e) {
    console.warn("[shows] reply not sent", e);
    return { ok: false, problem: problemOf(e) };
  }
}
