import { parsePrivateProfile } from "@hypefy/core/profile";
import { oldestFirst, type DailyRow, type StatItem } from "@hypefy/core/creator-overview";
import { shareTarget, type ItemRow } from "@hypefy/core/creator-content";

/**
 * Creator tools — the web's /creator (page.tsx, actions.ts,
 * ItemDetailSheet.tsx), decided here and drawn by app/creator.tsx. Same
 * RPCs, same reads, same order.
 *
 * Where the web's server render reads `data ?? {}` and draws zeroes over a
 * refusal, these throw: a dashboard of confident zeroes is the "broken"
 * impression CreatorModeIntro.tsx exists to avoid.
 *
 * Takes the client as an argument: @/supabase pulls in Expo modules Vitest
 * cannot evaluate.
 */

type Answer = { data: unknown; error: unknown };
type Chain = PromiseLike<Answer> & {
  select(cols: string): Chain;
  update(row: Record<string, unknown>): Chain;
  eq(col: string, v: unknown): Chain;
  order(col: string, opts: { ascending: boolean }): Chain;
  limit(n: number): Chain;
};
export type CreatorDb = {
  from(table: string): Chain;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
};

function must(res: Answer, what: string): unknown {
  if (res.error) throw new Error(`Couldn't load ${what}.`);
  return res.data;
}

/**
 * Whether creator tools are on — through my_private_profile, never off the
 * profiles table: a granted column there is readable about anybody (0208).
 */
export async function creatorModeOn(db: CreatorDb): Promise<boolean> {
  const mine = parsePrivateProfile(must(await db.rpc("my_private_profile"), "your settings"));
  return mine?.creatorMode === true;
}

/** Turn creator mode on or off: the web's server action, as the same update. */
export async function setCreatorMode(db: CreatorDb, viewerId: string, on: boolean): Promise<string | null> {
  const res = await db.from("profiles").update({ creator_mode: on }).eq("id", viewerId);
  return res.error ? ((res.error as { message?: string }).message ?? "Couldn't turn it on. Try again.") : null;
}

/** The last thirty days, oldest first: newest-first then reversed (see oldestFirst). */
async function recentDays(db: CreatorDb, viewerId: string): Promise<DailyRow[]> {
  const res = await db
    .from("creator_daily_stats")
    .select("day, views, followers")
    .eq("user_id", viewerId)
    .order("day", { ascending: false })
    .limit(30);
  return oldestFirst((must(res, "your daily numbers") ?? []) as DailyRow[]);
}

const record = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, number>) : {});

export type Overview = {
  totals: Record<string, number>;
  visits: Record<string, number>;
  days: DailyRow[];
  items: StatItem[];
};

export async function loadOverview(db: CreatorDb, viewerId: string): Promise<Overview> {
  const [totals, visits, days, items] = await Promise.all([
    db.rpc("creator_totals"),
    db.rpc("profile_view_stats", { p_days: 30 }),
    recentDays(db, viewerId),
    db.rpc("creator_item_stats", { p_limit: 50 }),
  ]);
  return {
    totals: record(must(totals, "your totals")),
    visits: record(must(visits, "your profile visits")),
    days,
    items: ((must(items, "your posts") ?? []) as StatItem[]),
  };
}

export async function loadContent(db: CreatorDb): Promise<ItemRow[]> {
  return ((must(await db.rpc("creator_item_stats", { p_limit: 100 }), "your posts") ?? []) as ItemRow[]);
}

export type AudienceData = { totals: Record<string, number>; visits: Record<string, number>; days: DailyRow[] };

export async function loadAudience(db: CreatorDb, viewerId: string): Promise<AudienceData> {
  const [totals, visits, days] = await Promise.all([
    db.rpc("creator_totals"),
    db.rpc("profile_view_stats", { p_days: 30 }),
    recentDays(db, viewerId),
  ]);
  return { totals: record(must(totals, "your totals")), visits: record(must(visits, "your profile visits")), days };
}

export type Watch = {
  watchers?: number;
  avg_completion?: number;
  finished?: number;
  total_watch_ms?: number;
  replays?: number;
};

/**
 * The two slower numbers for one item, fetched when its sheet opens (as on
 * the web): where it was shared, and for a Shot how much was watched.
 */
export async function loadItemDetail(
  db: CreatorDb,
  kind: string,
  id: string,
): Promise<{ shares: Record<string, number>; watch: Watch | null }> {
  const [shares, watch] = await Promise.all([
    db.rpc("share_breakdown", { p_target_type: shareTarget(kind), p_target_id: id }),
    kind === "shot" ? db.rpc("shot_watch_summary", { p_shot_id: id }) : Promise.resolve({ data: null, error: null }),
  ]);
  return {
    shares: record(must(shares, "where it went")),
    watch: (must(watch, "watch time") ?? null) as Watch | null,
  };
}

/** Followers now, and the change across the window: the web's two sums. */
export function followerFigures(days: DailyRow[]): { now: number; gain: number } {
  const now = days.length ? (days[days.length - 1].followers ?? 0) : 0;
  const gain = days.length >= 2 ? now - (days[0].followers ?? 0) : 0;
  return { now, gain };
}

export function gainFoot(gain: number): string | undefined {
  return gain !== 0 ? `${gain > 0 ? "+" : ""}${gain} in 30 days` : undefined;
}

/** The Audience tab's "who saw your work" line. */
export function outsideLine(totals: Record<string, number>): string | null {
  const reach = totals.reach ?? 0;
  if (reach <= 0) return null;
  const pct = Math.round(((totals.reach_new ?? 0) / reach) * 100);
  return pct === 0
    ? "Everybody who saw your work already follows you."
    : `${pct}% of the people who saw your work don't follow you yet.`;
}

/* ── Insights (the web's /profile/insights) ──────────────────────────── */

export type SeriesPoint = { day: string; hypes: number; comments: number; saves: number; follows: number };
export type Insights = {
  items: ItemRow[];
  totals: { views: number; reach: number; reachFollowing: number; reachNew: number; hypes: number; comments: number; saves: number };
  visits: { visits: number; visitors: number };
  series: SeriesPoint[];
  /** Followers gained across the tracked days, or null with fewer than two. */
  followerDelta: number | null;
};

/**
 * The web's five reads, in its order: every item (up to 200), the totals
 * (their own query, never a sum of the capped list), thirty days of
 * engagement, profile visits (counts only) and the daily follower history.
 */
export async function loadInsights(db: CreatorDb, viewerId: string): Promise<Insights> {
  const [items, totals, series, visits, history] = await Promise.all([
    db.rpc("creator_item_stats", { p_limit: 200 }),
    db.rpc("creator_totals"),
    db.rpc("get_creator_timeseries", { p_days: 30 }),
    db.rpc("profile_view_stats", { p_days: 30 }),
    db.from("creator_daily_stats").select("day, views, followers").eq("user_id", viewerId).order("day", { ascending: false }).limit(30),
  ]);
  const t = record(must(totals, "your totals"));
  const v = record(must(visits, "your profile visits"));
  const days = oldestFirst((must(history, "your daily numbers") ?? []) as DailyRow[]);
  return {
    items: (must(items, "your posts") ?? []) as ItemRow[],
    totals: {
      views: t.views ?? 0,
      reach: t.reach ?? 0,
      reachFollowing: t.reach_following ?? 0,
      reachNew: t.reach_new ?? 0,
      hypes: t.hypes ?? 0,
      comments: t.comments ?? 0,
      saves: t.saves ?? 0,
    },
    visits: { visits: v.visits ?? 0, visitors: v.visitors ?? 0 },
    series: (must(series, "your engagement") ?? []) as SeriesPoint[],
    followerDelta: days.length >= 2 ? (days[days.length - 1].followers ?? 0) - (days[0].followers ?? 0) : null,
  };
}

/** "+3 followers since tracking began" (the web's line). */
export function followerDeltaLine(delta: number): string {
  return `${delta >= 0 ? "+" : ""}${delta} follower${Math.abs(delta) === 1 ? "" : "s"} since tracking began`;
}

/** The reach split: the share of people reached who don't follow you, and the line under it. */
export function reachSplit(following: number, fresh: number): { pct: number; line: string } | null {
  const total = following + fresh;
  if (total <= 0) return null;
  const pct = Math.round((fresh / total) * 100);
  return {
    pct,
    line: pct >= 50 ? "Most of your reach is people who don't follow you yet." : "Most of your reach is people who already follow you.",
  };
}
