/**
 * Discover's topics: the filter's Topics group, each a rail of posts that
 * carry one of its tags.
 *
 * Moved from the web's discover page (src/app/(app)/discover/page.tsx) on
 * 14 Dec 2026 so the phone's Discover builds the same rails from the same
 * lists, rather than a copy that drifts.
 */

export const CATEGORY_DEFS: { label: string; tags: string[] }[] = [
  {
    label: "Technology",
    tags: [
      "tech",
      "technology",
      "coding",
      "code",
      "dev",
      "ai",
      "programming",
      "startup",
      "startups",
      "software",
    ],
  },
  {
    label: "Gaming",
    tags: [
      "gaming",
      "game",
      "games",
      "minecraft",
      "bedrock",
      "valorant",
      "gta",
      "fortnite",
      "esports",
    ],
  },
  {
    label: "Art & Design",
    tags: [
      "art",
      "design",
      "drawing",
      "sketch",
      "artist",
      "illustration",
      "animation",
    ],
  },
  {
    label: "Photography",
    tags: [
      "photo",
      "photography",
      "randompic",
      "picoftheday",
      "camera",
      "portrait",
    ],
  },
  {
    label: "Music",
    tags: ["music", "song", "rap", "singer", "playlist", "concert"],
  },
  { label: "Memes", tags: ["meme", "memes", "funny", "lol", "shitpost"] },
];

/** A post's hashtags as the rails compare them: no #, lower case. */
export function tagsOf(p: { hashtags?: string[] | null }): string[] {
  return (p.hashtags ?? []).map((t) => t.replace(/^#/, "").toLowerCase());
}

/**
 * The rails: per topic, its posts best first (by `_score`), at most 40, and
 * only topics with at least two.
 */
export function categoryRails<P extends { hashtags?: string[] | null; _score: number }>(
  posts: P[],
): { label: string; posts: P[] }[] {
  return CATEGORY_DEFS.map(({ label, tags: catTags }) => {
    const set = new Set(catTags);
    const items = posts
      .filter((p) => tagsOf(p).some((t) => set.has(t)))
      .sort((a, b) => b._score - a._score)
      .slice(0, 40);
    return { label, posts: items };
  }).filter((c) => c.posts.length >= 2);
}
