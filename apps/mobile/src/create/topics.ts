import { mergeTopics } from "@hypefy/core/topic-suggest";

type Result = PromiseLike<{ data: unknown; error?: unknown }>;

/** As much of a Supabase client as the topic chips read. */
export type TopicsClient = {
  from(table: "profiles" | "posts"): {
    select(columns: string): {
      eq(column: string, value: string): {
        maybeSingle(): Result;
        order(column: string, opts: { ascending: boolean }): { limit(n: number): Result };
      };
    };
  };
  rpc(fn: "get_trending_tags", args: { p_limit: number }): Result;
};

/**
 * The topics offered under the caption, read as the web's TopicSuggestions
 * reads them: trending tags, this author's last twenty posts' tags, and their
 * interests and profile tags, merged by core (mergeTopics) with the starters
 * last so the list is never empty.
 *
 * Like the web, a source that fails is simply empty: the starters stand in,
 * and a suggestion chip is not worth an error on the composer.
 */
export async function loadTopics(client: TopicsClient, userId: string): Promise<string[]> {
  const [prof, trending, myPosts] = await Promise.all([
    client.from("profiles").select("interests, profile_tags").eq("id", userId).maybeSingle(),
    client.rpc("get_trending_tags", { p_limit: 6 }),
    client.from("posts").select("hashtags").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
  ]);
  return mergeTopics({ trending: trending.data, myPosts: myPosts.data, profile: prof.data });
}
