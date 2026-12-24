/**
 * Pages: the shared rules moved to @hypefy/core/spotlight (the phone shows
 * Spotlight from them). Re-exported so the files importing them did not
 * change. What stays here is the browser half: which pages you have seen and
 * which reactions have flown in, kept in localStorage.
 */

import type { DiaryEntry, DiaryReaction, SeenMap } from "@hypefy/core/spotlight";
export * from "@hypefy/core/spotlight";

/* ─── Seen tracking ──────────────────────────────────────────────────────
 *
 * Which diaries you have already looked at, so the Messages icon can say how
 * many are new. Kept on the device, keyed by the diary's created_at rather
 * than a flag, because a diary is replaced in place: the same person writing
 * a new one keeps their user id but gets a new created_at, and that has to
 * count as new again. No table, no migration, nothing to clean up — the map
 * is pruned to people who currently have a diary every time it is written.
 */

const SEEN_KEY = "hypefy:diary:seen";

export function loadSeen(): SeenMap {
  if (typeof window === "undefined") return {};
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
    return v && typeof v === "object" ? (v as SeenMap) : {};
  } catch {
    return {};
  }
}

/** Mark every given diary seen, forgetting anyone who no longer has one. */
export function markSeen(entries: Pick<DiaryEntry, "userId" | "createdAt">[]) {
  const next: SeenMap = {};
  for (const e of entries) next[e.userId] = e.createdAt;
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
  } catch {
    /* private mode, quota — the badge just stays up, which is harmless */
  }
}

/**
 * Which reactions on your page have already flown in. They fly up over your
 * page the first time you see them, not every time you open Pages; kept on
 * the device per page (its created_at), holding the newest one seen.
 */
const FLOWN_KEY = "hypefy:pages:flown";

export function newReactions(page: string, all: DiaryReaction[]): DiaryReaction[] {
  let seen: { page?: string; at?: string } = {};
  try {
    seen = JSON.parse(localStorage.getItem(FLOWN_KEY) ?? "{}") ?? {};
  } catch {
    /* nothing stored, or storage unavailable: everything is new */
  }
  const since = seen.page === page ? (seen.at ?? "") : "";
  return all.filter((r) => r.at > since);
}

export function markReactionsFlown(page: string, all: DiaryReaction[]) {
  const at = all.reduce((m, r) => (r.at > m ? r.at : m), "");
  try {
    localStorage.setItem(FLOWN_KEY, JSON.stringify({ page, at }));
  } catch {
    /* private mode: they fly again next time, which is harmless */
  }
}

