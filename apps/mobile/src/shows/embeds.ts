import type { ShowLayer } from "@hypefy/core/show-layers";
import { tolerate } from "@hypefy/core/query";

/**
 * What the posts, Shots, Spotlight pages and Hype cards on a Show look like
 * now: the web's ShowViewer embed lookup and its EmbedSheet's list of your
 * own (src/components/shows/ShowViewer.tsx, ShowWidgetPickers.tsx), with
 * the same selects.
 *
 * Read by id rather than copied onto the layer when it was placed, so a
 * post that has since been deleted or taken down stops appearing inside
 * every Show that embedded it. Every read goes through RLS, so one hidden
 * from this reader comes back as nothing — which is what `gone` means.
 *
 * Not ported: a Spotlight page's own colour (the web's diaryTheme), so a
 * page on the phone wears the web's fallback gradient; and Spotlight in
 * the picker, since the phone has no Spotlight pages to point at.
 */

/** What an embedded thing shows once somebody is looking at it (web EmbedState). */
export type EmbedState = {
  thumb: string | null;
  caption: string | null;
  /** Deleted, or taken down, since the Show was made. */
  gone?: boolean;
  /** A Shot's clip, so it can play where it sits. */
  video?: string | null;
  /** Whose it is. */
  author?: string | null;
  /** A Spotlight page's own colour, or a Hype card owner's accent. */
  color?: string | null;
  memberNo?: number | null;
  since?: string | null;
  hue?: number | null;
};

/** One of your own posts or Shots, as the picker lists it (web EmbedChoice, less Spotlight). */
export type EmbedChoice = {
  kind: "post" | "shot";
  id: string;
  thumb: string | null;
  caption: string | null;
  video?: string | null;
};

/** The web's selects, word for word. */
export const POST_EMBED_COLUMNS = "id, image_url, image_urls, caption, body, author:profiles!posts_user_id_fkey(username)";
export const SHOT_EMBED_COLUMNS = "id, poster_url, caption, media_url, author:profiles!shots_user_id_fkey(username)";
export const CARD_OWNER_COLUMNS = "id, username, display_name, avatar_url, avatar_hue, member_no, created_at";
export const MY_POST_COLUMNS = "id, image_url, image_urls, caption, body, created_at";
export const MY_SHOT_COLUMNS = "id, poster_url, caption, media_url, created_at";
/** The picker lists this many of each, newest first, as the web's does. */
export const MINE_LIMIT = 24;

const EMBEDDED = new Set(["post", "shot", "spotlight", "hypecard"]);

/** The layers whose look is read from somewhere else. */
export function embeddedOf(layers: readonly ShowLayer[]): ShowLayer[] {
  return layers.filter((l) => EMBEDDED.has(l.type));
}

type Row = Record<string, unknown>;
type Result = { data: unknown; error: unknown };

/** As much of a Supabase query as these reads use, so a test can hand one in. */
export type Query = PromiseLike<Result> & {
  select: (columns: string) => Query;
  in: (column: string, values: string[]) => Query;
  eq: (column: string, value: string) => Query;
  is: (column: string, value: null) => Query;
  order: (column: string, options: { ascending: boolean }) => Query;
  limit: (n: number) => Query;
};
export type EmbedClient = {
  from: (table: string) => Query;
  rpc: (fn: string) => PromiseLike<Result>;
};

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A joined author's handle: Supabase gives an object, or a one-item list. */
export function authorOf(raw: unknown): string | null {
  const p = Array.isArray(raw) ? raw[0] : raw;
  return p && typeof p === "object" ? str((p as Row).username) : null;
}

/** A read's rows; a failed read is logged and reads as none (everything gone, not an error screen). */
function listOf(result: Result, what: string): Row[] {
  const data = tolerate(result, what);
  return Array.isArray(data) ? (data as Row[]) : [];
}

/** Somebody's Spotlight page from get_notes, or undefined when it has ended. */
export function spotlightOf(notes: unknown, ownerId: string): EmbedState | undefined {
  if (!Array.isArray(notes)) return undefined;
  const note = notes.find((r) => r && typeof r === "object" && (r as Row).user_id === ownerId) as Row | undefined;
  if (!note) return undefined;
  return { thumb: str(note.image_url), caption: str(note.text), color: null, author: str(note.username) };
}

const NONE: Result = { data: [], error: null };

/** What every embedded layer on a Show looks like now, by layer id. Anything not found is gone. */
export async function loadEmbeds(client: EmbedClient, layers: readonly ShowLayer[]): Promise<Record<string, EmbedState>> {
  const embedded = embeddedOf(layers);
  if (embedded.length === 0) return {};
  const idsOf = (type: string, key: string) =>
    embedded.filter((l) => l.type === type).map((l) => String((l.payload as Row)[key]));
  const postIds = idsOf("post", "postId");
  const shotIds = idsOf("shot", "shotId");
  const cardOwners = idsOf("hypecard", "ownerId");
  const wantsSpotlight = embedded.some((l) => l.type === "spotlight");

  const [posts, shots, notes, owners] = await Promise.all([
    postIds.length ? client.from("posts").select(POST_EMBED_COLUMNS).in("id", postIds).is("removed_at", null) : NONE,
    shotIds.length ? client.from("shots").select(SHOT_EMBED_COLUMNS).in("id", shotIds).is("removed_at", null) : NONE,
    wantsSpotlight ? client.rpc("get_notes") : NONE,
    cardOwners.length ? client.from("profiles").select(CARD_OWNER_COLUMNS).in("id", cardOwners) : NONE,
  ]);

  const byPost = new Map(
    listOf(posts, "embedded posts").map((p) => [
      str(p.id),
      {
        thumb: str(p.image_url) ?? (Array.isArray(p.image_urls) ? str(p.image_urls[0]) : null),
        caption: str(p.caption) ?? str(p.body),
        author: authorOf(p.author),
      } satisfies EmbedState,
    ]),
  );
  const byShot = new Map(
    listOf(shots, "embedded shots").map((s) => [
      str(s.id),
      { thumb: str(s.poster_url), caption: str(s.caption), video: str(s.media_url), author: authorOf(s.author) } satisfies EmbedState,
    ]),
  );
  const byOwner = new Map(
    listOf(owners, "Hype card owners").map((o) => [
      str(o.id),
      {
        thumb: str(o.avatar_url),
        caption: str(o.display_name),
        author: str(o.username),
        memberNo: num(o.member_no),
        since: str(o.created_at),
        hue: num(o.avatar_hue),
      } satisfies EmbedState,
    ]),
  );
  const noteRows = tolerate(notes, "Spotlight pages");

  const out: Record<string, EmbedState> = {};
  for (const layer of embedded) {
    const p = layer.payload as Row;
    const found =
      layer.type === "hypecard"
        ? byOwner.get(String(p.ownerId))
        : layer.type === "spotlight"
          ? spotlightOf(noteRows, String(p.ownerId))
          : layer.type === "post"
            ? byPost.get(String(p.postId))
            : byShot.get(String(p.shotId));
    out[layer.id] = found ?? { thumb: null, caption: null, gone: true };
  }
  return out;
}

/** Your own posts and Shots, newest first, to embed one. Only your own: see the web's EmbedSheet. */
export async function loadMine(client: EmbedClient, me: string | null): Promise<EmbedChoice[]> {
  if (!me) return [];
  const [posts, shots] = await Promise.all([
    client.from("posts").select(MY_POST_COLUMNS).eq("user_id", me).is("removed_at", null).order("created_at", { ascending: false }).limit(MINE_LIMIT),
    client.from("shots").select(MY_SHOT_COLUMNS).eq("user_id", me).is("removed_at", null).order("created_at", { ascending: false }).limit(MINE_LIMIT),
  ]);
  return [
    ...listOf(posts, "your posts").map((p) => ({
      kind: "post" as const,
      id: String(p.id),
      thumb: str(p.image_url) ?? (Array.isArray(p.image_urls) ? str(p.image_urls[0]) : null),
      caption: str(p.caption) ?? str(p.body),
    })),
    ...listOf(shots, "your Shots").map((s) => ({
      kind: "shot" as const,
      id: String(s.id),
      thumb: str(s.poster_url),
      caption: str(s.caption),
      video: str(s.media_url),
    })),
  ];
}
