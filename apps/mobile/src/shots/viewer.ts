import { APP_ORIGIN } from "@hypefy/core/profile-card";
import { rows } from "../query";
import { beginRead, noteSet } from "../feed/marks";

/**
 * What YOU have done to each Shot on screen: hyped, saved, rehyped.
 *
 * The web reads this per Shot as each one loads (ReelsFeed's `load()`:
 * `hypes`, `saved_shots`, `isRehyped`). The phone reads it for the whole
 * reel at once, three queries for any number of Shots.
 *
 * **The hypes read is not optional.** toggle_hype is a toggle, so a card
 * that starts un-hyped on a Shot you hyped takes your hype away on the
 * next tap while drawing it as one being added. That is what the phone
 * did until 14 Dec 2026. So a refused hypes read fails the load. Saves
 * and rehypes are inserts with a duplicate check, so an unlit mark there
 * is wrong to look at but harmless to tap: those fall back to empty and
 * say so in the log.
 */

type Answer = { data: unknown; error: { message: string } | null };
type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  in(column: string, values: string[]): Builder;
  delete(): Builder;
};
export type ShotViewerClient = {
  from(table: string): Builder & { insert(row: Record<string, unknown>): PromiseLike<Answer> };
};

export type ShotViewer = { hyped: Set<string>; saved: Set<string>; rehyped: Set<string> };

export const NO_SHOT_VIEWER: ShotViewer = { hyped: new Set(), saved: new Set(), rehyped: new Set() };

async function soft(label: string, read: PromiseLike<Answer>, column: string): Promise<Set<string>> {
  try {
    return new Set(rows<Record<string, string>>(await read, label).map((r) => r[column]));
  } catch (e) {
    console.warn(`[shots] ${label} did not load`, e);
    return new Set();
  }
}

export async function loadShotViewer(client: ShotViewerClient, userId: string, shotIds: string[]): Promise<ShotViewer> {
  if (shotIds.length === 0) return { hyped: new Set(), saved: new Set(), rehyped: new Set() };
  const read = beginRead(userId);
  const [hypes, saved, rehyped] = await Promise.all([
    client.from("hypes").select("target_id").eq("user_id", userId).eq("target_type", "shot").in("target_id", shotIds),
    soft("saved_shots", client.from("saved_shots").select("shot_id").eq("user_id", userId).in("shot_id", shotIds), "shot_id"),
    soft("shot_reposts", client.from("shot_reposts").select("shot_id").eq("user_id", userId).in("shot_id", shotIds), "shot_id"),
  ]);
  const hyped = new Set(rows<{ target_id: string }>(hypes, "hypes").map((r) => r.target_id));
  // For the Shot cards on Home; the reel keeps its own.
  noteSet(read, "shot", "hyped", shotIds, hyped);
  return { hyped, saved, rehyped };
}

/**
 * Save or unsave a Shot, as the web's persistSave: a row in saved_shots or
 * none. Already saved is what a save wanted, so a duplicate counts as done.
 */
export async function setShotSaved(client: ShotViewerClient, userId: string, shotId: string, next: boolean): Promise<boolean> {
  const { error } = next
    ? await client.from("saved_shots").insert({ user_id: userId, shot_id: shotId })
    : await client.from("saved_shots").delete().eq("user_id", userId).eq("shot_id", shotId);
  return !error || (next && /duplicate|unique/i.test(error.message));
}

/** The link a share sends: the web's /shots/<id> (ShareSheet's path), open past the invite wall. */
export function shotLink(shotId: string): string {
  return `${APP_ORIGIN}/shots/${shotId}`;
}

/**
 * Note a share from the phone's own sheet (record_share, destination
 * "native"), as the web's ShareSheet noteShare. Fire and forget: the share
 * has happened, and failing to record it must not make it look like it failed.
 */
export function noteShotShare(
  client: { rpc(fn: string, args: Record<string, unknown>): PromiseLike<unknown> },
  shotId: string,
): Promise<void> {
  return Promise.resolve(
    client.rpc("record_share", { p_target_type: "shot", p_target_id: shotId, p_destination: "native" }),
  ).then(
    () => undefined,
    () => undefined,
  );
}
