import { ROW_GAP, ROW_PAD, ROW_SLACK_ABOVE, ROW_SLACK_BELOW } from "@hypefy/core/hold-row";
import type { Target } from "@hypefy/core/share-targets";

/**
 * Hold Share to send without opening anything: who the row offers, and
 * which face is under the thumb. The web's QuickShare.tsx, without React.
 */

/** Four faces, then the Share tile. */
export const QUICK = 4;
/** Quicker than the bar's hold: the web's holdMs. */
export const SHARE_HOLD_MS = 260;
export const SHARE_SLOP = 16;

type Db = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };
type Row = { kind: string; id: string; name: string | null; username: string | null; avatar_hue: number | null; avatar_url: string | null; members?: number | null };

/** Read once for each account: the list barely moves, and a hold must feel instant. */
let kept: { viewerId: string; targets: Target[] } | null = null;
/** The one request in flight, shared by every Shot that asks while it runs. */
let asking: { viewerId: string; answer: Promise<Target[]> } | null = null;

export function quickTargets(db: Db, viewerId: string): Promise<Target[]> {
  if (kept?.viewerId === viewerId) return Promise.resolve(kept.targets);
  if (asking?.viewerId === viewerId) return asking.answer;
  const answer = read(db, viewerId).finally(() => {
    if (asking?.answer === answer) asking = null;
  });
  asking = { viewerId, answer };
  return answer;
}

async function read(db: Db, viewerId: string): Promise<Target[]> {
  try {
    const { data, error } = await db.rpc("share_suggestions", { p_limit: QUICK });
    // Nothing is kept on a failure, so the next hold asks again.
    if (error) {
      console.warn("[share] share_suggestions did not load", error);
      return [];
    }
    const targets = ((data ?? []) as Row[]).map((r): Target => ({
      key: `${r.kind === "group" ? "g" : "u"}:${r.id}`,
      kind: r.kind === "group" ? "group" : "person",
      id: r.id,
      name: r.name ?? r.username ?? (r.kind === "group" ? "Group" : "User"),
      username: r.username,
      avatar_hue: r.avatar_hue,
      avatar_url: r.avatar_url,
      members: r.members ?? null,
    }));
    kept = { viewerId, targets };
    return targets;
  } catch (e) {
    console.warn("[share] share_suggestions did not load", e);
    return [];
  }
}

/** After a send the order is stale. */
export function forgetQuickTargets() {
  kept = null;
}

/** The card stands this far off the button. */
export const OFF = 8;
export type RowAt = { left: number; top: number; width: number; tile: number };
export const rowHeight = (tile: number) => tile + ROW_PAD * 2;
export const centreOf = (row: RowAt, i: number) => row.left + ROW_PAD + row.tile / 2 + i * (row.tile + ROW_GAP);

/** The face under the thumb: only while it is on the card, and then the nearest. */
export function faceAt(row: RowAt, count: number, x: number, y: number): number | null {
  if (y < row.top - ROW_SLACK_ABOVE || y > row.top + rowHeight(row.tile) + ROW_SLACK_BELOW) return null;
  if (x < row.left - 8 || x > row.left + row.width + 8) return null;
  let best: number | null = null;
  let near = Infinity;
  for (let i = 0; i < count; i++) {
    const d = Math.abs(x - centreOf(row, i));
    if (d < near) {
      near = d;
      best = i;
    }
  }
  return best;
}
