import { loadActivityTab, type ActivityComment, type ActivityItem, type ActivityTab } from "@hypefy/core/your-activity";
import { forgetOneView, forgetViews } from "@hypefy/core/watched";
import { setRehype } from "@hypefy/core/rehype";

/**
 * Your interactions — the web's /activity (ActivityScreen.tsx), decided here
 * and drawn by app/activity.tsx. The reads are core's loadActivityTab, the
 * same call the web's server makes; the undos are the web's calls.
 *
 * Core's loaders answer an empty list when a read is refused, on both
 * clients — a known swallowed-failure shape, recorded here rather than
 * changed under the web in a porting commit.
 *
 * Takes the client as an argument: @/supabase pulls in Expo modules Vitest
 * cannot evaluate. Core types it as SupabaseClient; these only use from/rpc.
 */

type Chain = PromiseLike<{ data: unknown; error: unknown }> & {
  update(row: Record<string, unknown>): Chain;
  eq(col: string, v: unknown): Chain;
  select(cols: string): Chain;
};
export type ActivityDb = {
  from(table: string): Chain;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

export type TabData = { items: ActivityItem[]; comments: ActivityComment[] };

export function loadTab(db: ActivityDb, viewerId: string, tab: ActivityTab): Promise<TabData> {
  return loadActivityTab(db as never, viewerId, tab);
}

/** The web's four tabs, in its order and words. */
export const TABS: { id: ActivityTab; label: string }[] = [
  { id: "hypes", label: "Hypes" },
  { id: "comments", label: "Comments" },
  { id: "watched", label: "Watched" },
  { id: "rehypes", label: "Rehypes" },
];

export const EMPTY: Record<ActivityTab, { title: string; text: string }> = {
  hypes: { title: "Nothing hyped yet", text: "Hype a post or a Shot and it collects here, so you can find it again." },
  comments: { title: "Nothing said yet", text: "Comments you leave collect here, with a way back to where you left them." },
  watched: { title: "Nothing watched yet", text: "Posts and Shots you spend a moment on collect here. Only you can see this." },
  rehypes: { title: "Nothing rehyped yet", text: "Rehype something and it collects here." },
};

/** What the button on a tile does, in that tab's words. */
export const UNDO: Record<Exclude<ActivityTab, "comments">, string> = {
  hypes: "Take the hype back",
  watched: "Forget this one",
  rehypes: "Undo the rehype",
};

/** Undo one tile's action. True when it worked. */
export async function undoItem(
  db: ActivityDb,
  viewerId: string,
  tab: Exclude<ActivityTab, "comments">,
  item: ActivityItem,
): Promise<boolean> {
  if (tab === "hypes") {
    const { error } = await db.rpc("toggle_hype", {
      p_target_type: item.kind,
      p_target_id: item.id,
      p_owner_id: undefined,
    });
    return !error;
  }
  if (tab === "watched") return forgetOneView(db as never, item.kind, item.id);
  const res = await setRehype(db as never, viewerId, item.kind, item.id, false);
  return res.ok;
}

/**
 * Delete one of your comments (soft, as the web does). Asks for the row
 * back: an update matching nothing is not an error, so that is how "did
 * anything change" gets an answer.
 */
export async function deleteComment(db: ActivityDb, id: string): Promise<boolean> {
  const { data, error } = await db
    .from("comments")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  return !error && Array.isArray(data) && data.length > 0;
}

/** Clear the whole watch history. The notice to show. */
export async function clearWatched(db: ActivityDb): Promise<{ ok: boolean; notice: string }> {
  const n = await forgetViews(db as never, "all");
  if (n === null) return { ok: false, notice: "Couldn't clear your history. Try again." };
  return { ok: true, notice: n === 0 ? "Nothing to clear" : "Watch history cleared" };
}

/**
 * Where a tile or a comment opens on the phone. The web's hrefs are
 * /p/<id> and /shots/<id>; the phone's post page is /post/<id> and a Shot
 * opens in the Shots tab at that Shot.
 */
export type Destination = { pathname: "/post/[id]"; params: { id: string } } | { pathname: "/shots"; params: { start: string } };

export function destinationOf(kind: "post" | "shot", id: string): Destination {
  return kind === "shot" ? { pathname: "/shots", params: { start: id } } : { pathname: "/post/[id]", params: { id } };
}

export function commentDestination(href: string): Destination | null {
  const m = /^\/(p|shots)\/([^/?#]+)$/.exec(href);
  if (!m) return null;
  return destinationOf(m[1] === "shots" ? "shot" : "post", m[2]);
}
