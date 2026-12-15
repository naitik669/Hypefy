/**
 * The filter chips on desktop Activity (his pick AY2, 15 Dec: two panes,
 * chips All, Hypes, Comments, Follows above the list). Which filter a notification
 * belongs to goes by the family its type name starts with — hype_post,
 * hype_shot, hype_comment, hype_summary all count as Hypes; comment_post,
 * comment_reply as Comments; follow, follow_request, follow_accepted as
 * Follows; mention_post, mention_comment and the rest as Mentions. Anything
 * else (shares, rehypes, Spotlight pages, reports) shows under All only.
 *
 * Web only: the chips are a desktop layout, and the phone keeps its list.
 */
export type ActivityFilter = "all" | "hypes" | "comments" | "follows" | "mentions";

/**
 * The chips, as drawn in AY2: four. Mentions has a family (filterOf) but no
 * chip of its own; mentions show under All.
 */

export const ACTIVITY_FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "hypes", label: "Hypes" },
  { id: "comments", label: "Comments" },
  { id: "follows", label: "Follows" },
];

const FAMILY: [prefix: string, filter: Exclude<ActivityFilter, "all">][] = [
  ["hype", "hypes"],
  ["comment", "comments"],
  ["follow", "follows"],
  ["mention", "mentions"],
];

/** The filter a type belongs to, or null when only All shows it. */
export function filterOf(type: string): Exclude<ActivityFilter, "all"> | null {
  for (const [prefix, f] of FAMILY) if (type === prefix || type.startsWith(`${prefix}_`)) return f;
  return null;
}

export function passesFilter(type: string, filter: ActivityFilter): boolean {
  return filter === "all" || filterOf(type) === filter;
}

/** How many rows each filter would show, All included. */
export function filterCounts(types: string[]): Record<ActivityFilter, number> {
  const counts: Record<ActivityFilter, number> = { all: types.length, hypes: 0, comments: 0, follows: 0, mentions: 0 };
  for (const t of types) {
    const f = filterOf(t);
    if (f) counts[f] += 1;
  }
  return counts;
}
