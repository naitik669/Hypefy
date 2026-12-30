import { shotShows, type ShotSettingsColumns } from "@hypefy/core/shot-settings";
import type { HypeState } from "@hypefy/core/hype";
import { must, rows } from "../query";
import { loadRehyped, loadSaved, setSaved, type FeedClient } from "./post-view";
import { setShotSaved } from "../shots/viewer";

/**
 * The peek (hold a post or a Shot to lift it out of where it is), without
 * React: its box, what it reads as it opens, and which held tile is open.
 * The web's PostPeek, PeekFor and GridPeek. feed/PostPeek.tsx draws it.
 */

/** Hold before it opens (web FeedCard and GridPeek HOLD_MS). */
export const PEEK_HOLD_MS = 350;
/** Taps are ignored for this long after it opens: letting go of the hold must not close it (web ARM_MS). */
export const ARM_MS = 420;
/** The tallest the media may be, as a share of the screen (web PEEK_MAX_H, 58vh), and the widest (440px). */
export const PEEK_MAX_H = 0.58;
export const PEEK_MAX_W = 440;
/** The room left at each side (web p-3). */
const GUTTER = 12;

export type PeekKind = "post" | "shot";
/** What the holder already knows, so it opens at once. */
export type PeekTarget = {
  kind: PeekKind;
  id: string;
  image: string | null;
  /** A Shot's video, which the peek plays from its poster. */
  video?: string | null;
  ratio: number | null;
  caption?: string | null;
  ownerId?: string | null;
  hypeCount?: number | null;
  commentCount?: number | null;
};

/** The media's own shape, whole, inside the screen (web peekPhotoBox and peekCardBox). */
export function peekBox(ratio: number | null | undefined, screen: { width: number; height: number }): { width: number; height: number } {
  const r = ratio && ratio > 0 ? ratio : 1;
  const width = Math.min(screen.width - GUTTER * 2, PEEK_MAX_W, screen.height * PEEK_MAX_H * r);
  return { width, height: width / r };
}

export type PeekState = {
  ownerId: string;
  hype: HypeState;
  commentCount: number;
  rehypeCount: number;
  saved: boolean;
  rehyped: boolean;
  /** What a Shot's author lets this person see (0231). A post shows all. */
  shows: { hypes: boolean; rehype: boolean };
};

/**
 * Who owns it, its counts, and what you have done to it.
 *
 * As in the reel (shots/viewer), the hypes read may not fail quietly:
 * toggle_hype is a toggle, so a star drawn unlit on something you hyped
 * would take the hype away. A failure here is thrown and the peek stays a
 * picture. Saves and rehypes are safe to press when unlit.
 */
export async function loadPeek(client: FeedClient, target: Pick<PeekTarget, "kind" | "id">, me: string): Promise<PeekState> {
  const { kind, id } = target;
  const none = () => new Set<string>();
  const marks =
    kind === "post"
      ? [loadSaved(client, me, [id]), loadRehyped(client, me, [id])]
      : ["saved_shots", "shot_reposts"].map(async (table) =>
          new Set(rows<{ shot_id: string }>((await client.from(table).select("shot_id").eq("user_id", me).in("shot_id", [id])) as never, table).map((r) => r.shot_id)),
        );
  const [found, hypes, saved, rehyped] = await Promise.all([
    kind === "post"
      ? client.from("posts").select("user_id, hype_count, comment_count, repost_count").in("id", [id])
      : client.from("shots").select("user_id, hype_count, comment_count, repost_count, hide_hype_count, hide_share_count, allow_rehype").in("id", [id]),
    client.from("hypes").select("target_id").eq("user_id", me).eq("target_type", kind).in("target_id", [id]),
    marks[0].catch(none),
    marks[1].catch(none),
  ]);
  type Row = { user_id: string; hype_count: number | null; comment_count: number | null; repost_count: number | null } & ShotSettingsColumns;
  const row = must({ data: rows<Row>(found as never, kind)[0] ?? null, error: null }, `the ${kind} that was held`);
  return {
    ownerId: row.user_id,
    hype: { hyped: rows(hypes as never, "hypes").length > 0, count: row.hype_count ?? 0 },
    commentCount: row.comment_count ?? 0,
    rehypeCount: row.repost_count ?? 0,
    saved: saved.has(id),
    rehyped: rehyped.has(id),
    shows: kind === "shot" ? shotShows(row, me) : { hypes: true, rehype: true },
  };
}

export function setPeekSaved(client: FeedClient, me: string, target: Pick<PeekTarget, "kind" | "id">, next: boolean): Promise<boolean> {
  return target.kind === "post" ? setSaved(client, me, target.id, next) : setShotSaved(client as never, me, target.id, next);
}

/** The held tile, for the one host in the root layout (PeekHost). Tiles only say what was held. */
let open: PeekTarget | null = null;
const listeners = new Set<() => void>();
export const peekStore = {
  get: (): PeekTarget | null => open,
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  set(next: PeekTarget | null): void {
    open = next;
    for (const fn of listeners) fn();
  },
};

/** A tile was held. One with nothing to show (a post of words alone) does not lift, as on the web. */
export function openPeek(target: PeekTarget): boolean {
  if (!target.image && !target.video) return false;
  peekStore.set(target);
  return true;
}
