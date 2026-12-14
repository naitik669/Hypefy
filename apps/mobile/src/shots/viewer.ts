import { rows } from "../query";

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
  const [hypes, saved, rehyped] = await Promise.all([
    client.from("hypes").select("target_id").eq("user_id", userId).eq("target_type", "shot").in("target_id", shotIds),
    soft("saved_shots", client.from("saved_shots").select("shot_id").eq("user_id", userId).in("shot_id", shotIds), "shot_id"),
    soft("shot_reposts", client.from("shot_reposts").select("shot_id").eq("user_id", userId).in("shot_id", shotIds), "shot_id"),
  ]);
  const hyped = new Set(rows<{ target_id: string }>(hypes, "hypes").map((r) => r.target_id));
  return { hyped, saved, rehyped };
}
