import { filesOf, type StoredFile } from "@hypefy/core/media-release";

/**
 * Asks the server to remove files a delete or a failed upload left behind.
 * Best effort and never throws: the content is already gone from the app,
 * and a file that stays is a cost, not a break. A failure is logged, not
 * swallowed, so it shows up in the console and the server log.
 */
export async function releaseMedia(
  what: { files: StoredFile[] } | { row: unknown } | { commentId: string },
  post: typeof fetch = fetch,
): Promise<boolean> {
  const files = "commentId" in what ? null : "row" in what ? filesOf(what.row) : what.files;
  if (files && files.length === 0) return true;
  const body = files ? { files } : { commentId: (what as { commentId: string }).commentId };
  try {
    const res = await post("/api/media/release", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) console.error(`[media-release] ${res.status}`);
    return res.ok;
  } catch (e) {
    console.error("[media-release] request failed", e);
    return false;
  }
}
