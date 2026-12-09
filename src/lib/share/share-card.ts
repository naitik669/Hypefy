/**
 * What a shared post, Shot, Show or Showcase link unfurls into, as data.
 *
 * Design A, "Photo first" (Naitik, 9 Dec 2026; canvas
 * https://claude.ai/artifact/6Yh3u9GAwtm8YLC2Mp3fNN): the content's own
 * picture fills the card and a band across the foot says who it is from.
 * The drawing is in ./ShareCardImage; this file decides what goes in it.
 *
 * Every loader takes the database client as an argument and is only ever
 * handed createAnonClient(): see src/lib/supabase/anon.ts for why. Null
 * means "draw the plain Hypefy card": not found, private, removed, expired
 * and audience-limited all look the same, so a preview never confirms that
 * something hidden exists.
 */

export type ShareAuthor = {
  name: string;
  username: string;
  avatarUrl: string | null;
  hue: number;
};

export type ShareCard =
  /** A post with a photo, or a Show: the picture full-bleed. */
  | { kind: "photo"; picture: string; author: ShareAuthor; line: string }
  /** A Shot: the upright cover over a blurred copy of itself, with a play mark. */
  | { kind: "shot"; picture: string | null; author: ShareAuthor }
  /** A post with no photo: its words become the picture. */
  | { kind: "words"; text: string; author: ShareAuthor }
  /** A Showcase board: its first four covers as a strip. */
  | { kind: "board"; pictures: string[]; title: string; count: number; author: ShareAuthor };

type ProfileRow = {
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  avatar_hue: number | null;
} | null;

/** PostgREST hands an embedded to-one back as an object or a one-item array. */
function one<T>(v: T | T[] | null | undefined): T | null {
  return (Array.isArray(v) ? v[0] : v) ?? null;
}

export function shareAuthor(p: ProfileRow): ShareAuthor | null {
  if (!p?.username) return null;
  return {
    name: p.display_name?.trim() || p.username,
    username: p.username,
    avatarUrl: p.avatar_url,
    hue: p.avatar_hue ?? 280,
  };
}

/** "1 hype", "128 hypes", "1.2K hypes". */
export function hypes(n: number | null | undefined): string {
  const v = Math.max(0, n ?? 0);
  const shown =
    v < 1000 ? String(v) : v < 1_000_000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, "")}K` : `${(v / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  return `${shown} ${v === 1 ? "hype" : "hypes"}`;
}

/** "6 hours left", "1 hour left", "Less than an hour left"; null once gone. */
export function timeLeft(expiresAt: string | null, now: number): string | null {
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt) - now;
  if (!(ms > 0)) return null;
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return "Less than an hour left";
  return `${h} ${h === 1 ? "hour" : "hours"} left`;
}

/** Only https pictures, and only stills: a video URL can't be drawn. */
function still(url: string | null | undefined): string | null {
  if (!url || !url.startsWith("https://")) return null;
  return /\.(?:mp4|mov|webm|m4v)(?:\?|$)/i.test(url) ? null : url;
}

/** The part of a Supabase client the loaders use; a test can hand in its own. */
type Query = {
  select(columns: string): Query;
  eq(column: string, value: string): Query;
  is(column: string, value: null): Query;
  maybeSingle(): PromiseLike<{ data: unknown }>;
};
type Db = { from(table: string): unknown };
const table = (db: Db, name: string) => db.from(name) as Query;

const AUTHOR = "profiles!{fk}(display_name, username, avatar_url, avatar_hue)";

export type PostRow = {
  caption: string | null;
  body: string | null;
  image_url: string | null;
  image_urls: string[] | null;
  hype_count: number | null;
  poll: { question?: string | null } | null;
  profiles: ProfileRow | ProfileRow[];
};

export function postCard(row: PostRow | null): ShareCard | null {
  if (!row) return null;
  const author = shareAuthor(one(row.profiles));
  if (!author) return null;
  const picture = still(row.image_url ?? row.image_urls?.[0]);
  if (picture) {
    return { kind: "photo", picture, author, line: `@${author.username} · ${hypes(row.hype_count)}` };
  }
  const text = (row.body ?? row.caption ?? row.poll?.question ?? "").trim();
  if (!text) return null;
  return { kind: "words", text, author };
}

export async function loadPostCard(db: Db, id: string): Promise<ShareCard | null> {
  const { data } = await table(db, "posts")
    .select(`caption, body, image_url, image_urls, hype_count, poll, ${AUTHOR.replace("{fk}", "posts_user_id_fkey")}`)
    .eq("id", id)
    .is("removed_at", null)
    .maybeSingle();
  return postCard(data as PostRow | null);
}

export type ShotRow = { poster_url: string | null; profiles: ProfileRow | ProfileRow[] };

export function shotCard(row: ShotRow | null): ShareCard | null {
  if (!row) return null;
  const author = shareAuthor(one(row.profiles));
  if (!author) return null;
  return { kind: "shot", picture: still(row.poster_url), author };
}

export async function loadShotCard(db: Db, id: string): Promise<ShareCard | null> {
  const { data } = await table(db, "shots")
    .select(`poster_url, ${AUTHOR.replace("{fk}", "shots_user_id_fkey")}`)
    .eq("id", id)
    .is("removed_at", null)
    .maybeSingle();
  return shotCard(data as ShotRow | null);
}

export type ShowRow = {
  media_url: string | null;
  poster_url: string | null;
  expires_at: string | null;
  profiles: ProfileRow | ProfileRow[];
};

/**
 * A Show still on air, or kept on a board (the read policy lets those
 * through after expiry). The hours left are written into the picture when it
 * is drawn, so they are only roughly right an hour later; a kept Show that
 * has passed its day says "Show" with no clock.
 */
export function showCard(row: ShowRow | null, now: number): ShareCard | null {
  if (!row) return null;
  const author = shareAuthor(one(row.profiles));
  if (!author) return null;
  const picture = still(row.poster_url) ?? still(row.media_url);
  if (!picture) return { kind: "shot", picture: null, author };
  const left = timeLeft(row.expires_at, now);
  return { kind: "photo", picture, author, line: left ? `${author.name}'s Show · ${left}` : `${author.name}'s Show` };
}

export async function loadShowCard(db: Db, id: string, now: number): Promise<ShareCard | null> {
  const { data } = await table(db, "shows")
    .select(`media_url, poster_url, expires_at, ${AUTHOR.replace("{fk}", "shows_user_id_fkey")}`)
    .eq("id", id)
    .maybeSingle();
  return showCard(data as ShowRow | null, now);
}

type Media = { media_url: string | null; poster_url: string | null } | null;

export type BoardRow = {
  title: string | null;
  cover_url: string | null;
  profiles: ProfileRow | ProfileRow[];
  showcase_items: {
    media_url: string | null;
    poster_url: string | null;
    position: number | null;
    shows: Media | Media[];
    shots: Media | Media[];
  }[];
};

export function boardCard(row: BoardRow | null): ShareCard | null {
  if (!row) return null;
  const author = shareAuthor(one(row.profiles));
  if (!author) return null;
  const items = [...(row.showcase_items ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const pictures = items
    .map((i) => {
      const src = one(i.shows) ?? one(i.shots);
      return still(i.poster_url) ?? still(i.media_url) ?? still(src?.poster_url) ?? still(src?.media_url);
    })
    .filter((p): p is string => !!p)
    .slice(0, 4);
  const cover = still(row.cover_url);
  if (pictures.length === 0 && cover) pictures.push(cover);
  return { kind: "board", pictures, title: row.title?.trim() || "Showcase", count: items.length, author };
}

export async function loadBoardCard(db: Db, id: string): Promise<ShareCard | null> {
  const { data } = await table(db, "showcases")
    .select(
      `title, cover_url, ${AUTHOR.replace("{fk}", "showcases_user_id_fkey")}, showcase_items(media_url, poster_url, position, shows(media_url, poster_url), shots(media_url, poster_url))`,
    )
    .eq("id", id)
    .is("removed_at", null)
    .is("showcase_items.removed_at", null)
    .maybeSingle();
  return boardCard(data as BoardRow | null);
}
