import { rows } from "../query";

/**
 * The Shots and Rehypes tabs of a profile, read as the web's ShotsGrid
 * (ProfileGrids.tsx) and RehypesGrid.tsx read them: the same tables, the
 * same columns, newest first. One page each; the web loads more as you
 * scroll, which the phone's grid does not do yet.
 */

export const SHOTS_PAGE = 36;
/** RehypesGrid's PAGE. */
export const REHYPES_PAGE = 30;

export const PROFILE_SHOT_COLUMNS = "id, user_id, media_url, poster_url, caption, created_at, hype_count, comment_count";
export const REHYPED_POST_EMBED =
  "created_at, posts(id, image_url, image_urls, caption, aspect_ratio, profiles!posts_user_id_fkey(username))";
export const REHYPED_SHOT_EMBED =
  "created_at, shots(id, media_url, poster_url, caption, profiles!shots_user_id_fkey(username))";

export type ProfileShot = {
  id: string;
  user_id: string;
  media_url: string;
  poster_url: string | null;
  caption: string | null;
  created_at: string;
};

export type RehypeItem =
  | {
      kind: "post";
      id: string;
      at: string;
      cover: string | null;
      caption: string | null;
      count: number;
      ratio: number | null;
      by: string | null;
    }
  | { kind: "shot"; id: string; at: string; media: string; poster: string | null; caption: string | null; by: string | null };

type Answer = { data: unknown; error: unknown };
type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: string): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(count: number): Builder;
};
type Client = { from(table: string): Builder };

type Maker = { username: string | null };

function first<T>(v: T | T[] | null | undefined): T | null {
  if (!v) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

export async function loadUserShots(client: Client, userId: string): Promise<ProfileShot[]> {
  const res = await client
    .from("shots")
    .select(PROFILE_SHOT_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(SHOTS_PAGE);
  return rows<ProfileShot>(res, "Shots");
}

/** Posts and Shots they rehyped, merged newest first. A removed original drops out. */
export async function loadUserRehypes(client: Client, userId: string): Promise<RehypeItem[]> {
  const [postsRes, shotsRes] = await Promise.all([
    client
      .from("reposts")
      .select(REHYPED_POST_EMBED)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(REHYPES_PAGE),
    client
      .from("shot_reposts")
      .select(REHYPED_SHOT_EMBED)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(REHYPES_PAGE),
  ]);
  const posts: RehypeItem[] = rows<{ created_at: string; posts: unknown }>(postsRes, "rehyped posts").flatMap((r) => {
    const p = first(
      r.posts as
        | { id: string; image_url: string | null; image_urls: string[] | null; caption: string | null; aspect_ratio: number | null; profiles: Maker | Maker[] | null }
        | null,
    );
    if (!p) return [];
    return [
      {
        kind: "post" as const,
        id: p.id,
        at: r.created_at,
        cover: p.image_urls?.[0] ?? p.image_url ?? null,
        caption: p.caption,
        count: p.image_urls?.length ?? 0,
        ratio: p.aspect_ratio ?? null,
        by: first(p.profiles)?.username ?? null,
      },
    ];
  });
  const shots: RehypeItem[] = rows<{ created_at: string; shots: unknown }>(shotsRes, "rehyped Shots").flatMap((r) => {
    const s = first(
      r.shots as
        | { id: string; media_url: string; poster_url: string | null; caption: string | null; profiles: Maker | Maker[] | null }
        | null,
    );
    if (!s) return [];
    return [
      {
        kind: "shot" as const,
        id: s.id,
        at: r.created_at,
        media: s.media_url,
        poster: s.poster_url,
        caption: s.caption,
        by: first(s.profiles)?.username ?? null,
      },
    ];
  });
  return [...posts, ...shots]
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, REHYPES_PAGE);
}

export type ProfileTab = "Posts" | "Shots" | "Rehypes";

/** The tab row, in the web's order. Studio (your numbers) is still web-only. */
export const PROFILE_TABS: ProfileTab[] = ["Posts", "Shots", "Rehypes"];

const OTHER_EMPTY_TITLES = ["Blank canvas", "Curtains closed", "Still setting up"];

/** PublicProfileTabs' sceneFor: the same person always gets the same scene. */
function otherTitle(userId: string): string {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) | 0;
  return OTHER_EMPTY_TITLES[Math.abs(h) % OTHER_EMPTY_TITLES.length];
}

/** What an empty tab says: the web's titles and lines (its drawings are not ported). */
export function profileEmpty(
  tab: ProfileTab,
  isOwn: boolean,
  name: string,
  userId: string,
): { title: string; text: string } {
  if (tab === "Posts") {
    return isOwn
      ? { title: "Blank wall", text: "Hang your first post." }
      : { title: otherTitle(userId), text: `${name} hasn't posted yet.` };
  }
  if (tab === "Shots") {
    return { title: "No Shots fired", text: isOwn ? "Lights, camera, you." : `${name} hasn't posted a Shot yet.` };
  }
  return isOwn
    ? { title: "Nothing rehyped yet", text: "Tap the arrows on a post or Shot to pass it on to your followers." }
    : { title: "No rehypes", text: `${name} hasn't rehyped anything yet.` };
}
