import { tolerate } from "@hypefy/core/query";
import { shareMetadata, withFiller, type Target } from "@hypefy/core/share-targets";
import type { ShareLanding } from "@hypefy/core/share-report";

/**
 * Sending a post or a Shot from the phone, as the web's ShareSheet does it.
 *
 * Without React, so the tests drive it with a stand-in client. The same
 * calls in the same order as the web: share_suggestions for who is offered,
 * follows both ways for who can be searched, get_or_create_dm for a person
 * (a group already is a conversation), send_message with the post or Shot,
 * then the note as its own text message, and record_share for every place
 * a share actually went.
 */

type Res = PromiseLike<{ data: unknown; error: unknown }>;

/** A query builder, as loose as the calls below need it. */
type Query = Res & {
  eq(column: string, value: unknown): Query;
  in(column: string, values: unknown[]): Query;
  limit(n: number): Query;
  maybeSingle(): Res;
};

export type ShareClient = {
  rpc(fn: string, args: Record<string, unknown>): Res;
  from(table: string): {
    select(columns: string): Query;
    insert(row: Record<string, unknown>): Res;
  };
};

export type ShareKind = "post" | "shot";
export type ShareDestination = "copy" | "native" | "whatsapp" | "show" | "dm";

/** The link a share carries: the web's path on the site. */
export function shareLink(kind: ShareKind, id: string): string {
  return `https://app.hypefy.chat${kind === "shot" ? `/shots/${id}` : `/p/${id}`}`;
}

/** WhatsApp's own link with the share's address in it, as the web opens it. */
export function whatsappLink(kind: ShareKind, id: string): string {
  return `https://wa.me/?text=${encodeURIComponent(shareLink(kind, id))}`;
}

/**
 * Where a share went (record_share). Fire and forget: the share has
 * happened, and failing to record it must not make it look like it failed.
 */
export function noteShare(client: ShareClient, kind: ShareKind, id: string, destination: ShareDestination): Promise<void> {
  return Promise.resolve(
    client.rpc("record_share", { p_target_type: kind, p_target_id: id, p_destination: destination }),
  ).then(
    () => undefined,
    () => undefined,
  );
}

type SuggestionRow = {
  kind: string;
  id: string;
  name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  members: number | null;
};
type ProfileRow = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

/**
 * Who the sheet offers: the ranked suggestions, and everyone you follow or
 * who follows you (mutuals first), found by searching. A source that fails
 * is empty rather than a failed sheet, and says so (tolerate).
 */
export async function loadShareTargets(
  client: ShareClient,
  userId: string,
): Promise<{ targets: Target[]; pool: Target[] }> {
  const [suggested, followingRes, followerRes] = await Promise.all([
    client.rpc("share_suggestions", { p_limit: 40 }),
    client.from("follows").select("following_id").eq("follower_id", userId).limit(150),
    client.from("follows").select("follower_id").eq("following_id", userId).limit(150),
  ]);
  const targets: Target[] = ((tolerate(suggested as never, "share_suggestions") ?? []) as SuggestionRow[]).map((r) => ({
    key: `${r.kind === "group" ? "g" : "u"}:${r.id}`,
    kind: r.kind === "group" ? "group" : "person",
    id: r.id,
    name: r.name ?? r.username ?? (r.kind === "group" ? "Group" : "User"),
    username: r.username,
    avatar_hue: r.avatar_hue,
    avatar_url: r.avatar_url,
    members: r.members,
  }));

  const following = new Set(
    ((tolerate(followingRes as never, "share following") ?? []) as { following_id: string }[]).map((r) => r.following_id),
  );
  const followers = new Set(
    ((tolerate(followerRes as never, "share followers") ?? []) as { follower_id: string }[]).map((r) => r.follower_id),
  );
  const ids = [...new Set([...following, ...followers])].filter((id) => id !== userId);
  let pool: Target[] = [];
  if (ids.length) {
    const res = await client
      .from("profiles")
      .select("id, display_name, username, avatar_hue, avatar_url")
      .in("id", ids)
      .eq("profile_completed", true)
      .limit(200);
    const mutual = (id: string) => following.has(id) && followers.has(id);
    pool = ((tolerate(res as never, "share people") ?? []) as ProfileRow[])
      .slice()
      .sort((a, b) => Number(mutual(b.id)) - Number(mutual(a.id)))
      .map((p) => ({
        key: `u:${p.id}`,
        kind: "person" as const,
        id: p.id,
        name: p.display_name ?? p.username ?? "User",
        username: p.username,
        avatar_hue: p.avatar_hue,
        avatar_url: p.avatar_url,
      }));
  }
  return { targets, pool };
}

/**
 * Everyone you could send to (suggestions first, each once), and what the
 * grid shows: a search reaches everyone; no search shows the suggestions,
 * with people you follow after them while they are thin (withFiller).
 */
export function shareChoices(targets: Target[], pool: Target[], query: string): { everyone: Target[]; filtered: Target[] } {
  const everyone = [...targets, ...pool.filter((p) => !targets.some((t) => t.key === p.key))];
  const q = query.trim().toLowerCase();
  const filtered = q
    ? everyone.filter((t) => t.name.toLowerCase().includes(q) || (t.username ?? "").toLowerCase().includes(q))
    : withFiller(targets, pool);
  return { everyone, filtered };
}

export type SharePreview = { thumb: string | null; caption: string | null; username: string | null };

/** What is being sent, for the line under the title. */
export async function loadSharePreview(
  client: ShareClient,
  kind: ShareKind,
  id: string,
  shownPhoto: string | null,
): Promise<SharePreview | null> {
  type Author = { username: string | null } | { username: string | null }[] | null;
  const author = (p: Author) => (Array.isArray(p) ? p[0] : p)?.username ?? null;
  if (kind === "shot") {
    const res = await client
      .from("shots")
      .select("caption, poster_url, profiles!shots_user_id_fkey(username)")
      .eq("id", id)
      .maybeSingle();
    const row = tolerate(res as never, "share preview") as { caption: string | null; poster_url: string | null; profiles: Author } | null;
    if (!row) return null;
    return { thumb: row.poster_url ?? null, caption: row.caption ?? null, username: author(row.profiles) };
  }
  const res = await client
    .from("posts")
    .select("caption, body, image_url, image_urls, profiles!posts_user_id_fkey(username)")
    .eq("id", id)
    .maybeSingle();
  const row = tolerate(res as never, "share preview") as {
    caption: string | null;
    body: string | null;
    image_url: string | null;
    image_urls: string[] | null;
    profiles: Author;
  } | null;
  if (!row) return null;
  return {
    thumb: shownPhoto ?? row.image_urls?.[0] ?? row.image_url ?? null,
    caption: row.caption ?? row.body ?? null,
    username: author(row.profiles),
  };
}

/**
 * Send to everyone picked. Each one on its own: a share that reached nobody
 * must not say it was sent, and one that reached some says how many.
 */
export async function sendShare(
  client: ShareClient,
  args: {
    kind: ShareKind;
    id: string;
    picked: Target[];
    note: string;
    imageCount: number;
    slide: number;
  },
): Promise<{ sent: number; failed: number; landings: ShareLanding[] }> {
  const message = args.note.trim();
  const metadata = shareMetadata(args.kind, args.imageCount, args.slide);
  // Per recipient, with the conversation it reached: the toast after the
  // sheet closes names who missed and offers the chat of the one who did,
  // and neither is a count (share-report.ts).
  const results: ShareLanding[] = await Promise.all(
    args.picked.map(async (t): Promise<ShareLanding> => {
      const missed = { name: t.name, conversationId: null };
      try {
        let convId: string | null = t.kind === "group" ? t.id : null;
        if (!convId) {
          const dm = await client.rpc("get_or_create_dm", { p_other: t.id });
          if (dm.error || !dm.data) return missed;
          convId = dm.data as string;
        }
        const sent =
          args.kind === "shot"
            ? await client.rpc("send_message", { p_conversation_id: convId, p_kind: "shot", p_shot_id: args.id })
            : await client.rpc("send_message", {
                p_conversation_id: convId,
                p_kind: "post",
                p_post_id: args.id,
                ...(metadata ? { p_metadata: metadata } : {}),
              });
        if (sent.error) return missed;
        void noteShare(client, args.kind, args.id, "dm");
        // What you wrote goes after the post, as its own message.
        if (message) await client.rpc("send_message", { p_conversation_id: convId, p_body: message, p_kind: "text" });
        return { name: t.name, conversationId: convId };
      } catch {
        return missed;
      }
    }),
  );
  const failed = results.filter((r) => !r.conversationId).length;
  return { sent: results.length - failed, failed, landings: results };
}

/**
 * Add it to your Show, as the web's shareToShow: a Shot's clip, or the
 * chosen photo of a post (linked back to the post). A post with no photo
 * has nothing to show, which is said rather than tried.
 */
export async function addToShow(
  client: ShareClient,
  args: { userId: string; kind: ShareKind; id: string; imageUrls: string[]; slide: number },
): Promise<{ ok: true } | { error: string }> {
  if (args.kind === "shot") {
    const res = await client.from("shots").select("media_url").eq("id", args.id).maybeSingle();
    const media = (tolerate(res as never, "show from shot") as { media_url: string | null } | null)?.media_url ?? null;
    if (!media) return { error: "Couldn't add to your Show." };
    const ins = await client.from("shows").insert({ user_id: args.userId, media_url: media });
    if (ins.error) return { error: "Couldn't add to your Show." };
  } else {
    const url = args.imageUrls[args.slide] ?? args.imageUrls[0] ?? null;
    if (!url) return { error: "That post has no image to share." };
    const ins = await client.from("shows").insert({ user_id: args.userId, media_url: url, linked_post_id: args.id });
    if (ins.error) {
      // linked_post_id may predate the column, as the web allows for.
      const again = await client.from("shows").insert({ user_id: args.userId, media_url: url });
      if (again.error) return { error: "Couldn't add to your Show." };
    }
  }
  void noteShare(client, args.kind, args.id, "show");
  return { ok: true };
}
