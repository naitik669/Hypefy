import { INTERESTS } from "./profile";

/**
 * The words offered as tappable topics under a caption.
 *
 * Moved from the web's TopicSuggestions so the phone's composer offers the
 * same topics in the same order.
 *
 * Last-resort vocabulary, so the suggestions are never empty.
 *
 * Drawn from INTERESTS in profile.ts so the words people can pick as
 * interests and the words they can tag posts with are the same vocabulary —
 * otherwise the interest term in the ranker matches against tags that do not
 * exist. Lowercased and stripped to the hashtag form here.
 */
export const STARTERS = INTERESTS.slice(0, 8).map((t) =>
  t.toLowerCase().replace(/[^a-z0-9]/g, "")
);

export const cleanTopic = (t: unknown) =>
  String(t ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/**
 * Trending when it has something to say, then what this author already
 * uses, then what they told us about themselves, then the starters.
 *
 * The starters are what breaks the loop. Every other source is empty
 * for a new account, and the chips return null when they have
 * nothing — so the accounts most in need of the prompt were the exact
 * ones never shown it. That kept hashtags at 1 post in 31, which keeps
 * the ranker's tag term permanently at zero.
 */
export function mergeTopics(sources: {
  trending: unknown;
  myPosts: unknown;
  profile: unknown;
}): string[] {
  // Typed loosely on purpose: these are rows as the queries returned them,
  // and a missing or odd field is skipped rather than trusted.
  type Row = Record<string, unknown> | null | undefined;
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const fromTrending = list(sources.trending).map((t) =>
    cleanTopic((t as Row)?.tag)
  );
  const fromMyPosts = list(sources.myPosts).flatMap((p) =>
    list((p as Row)?.hashtags).map(cleanTopic)
  );
  const prof = sources.profile as Row;
  const mine = [
    ...list(prof?.interests),
    ...list(prof?.profile_tags),
  ].map(cleanTopic);
  return [...new Set([...fromTrending, ...fromMyPosts, ...mine, ...STARTERS])]
    .filter(Boolean)
    .slice(0, 8);
}

/** Never offer a tag the caption already carries. */
export function availableTopics(topics: readonly string[], caption: string): string[] {
  const lower = caption.toLowerCase();
  return topics.filter((t) => !lower.includes(`#${t}`));
}
