/**
 * The cards a thread draws in place of a bubble: a post or Shot shared into
 * the chat, and a reply to someone's Spotlight page. The web's
 * SharedPostCard, SharedShotCard and PageReplyEmbed, minus the drawing —
 * which is in SharedCards.tsx, because a file that imports react-native
 * cannot be loaded by a Node test.
 *
 * Before this the phone wrote "Sent a post — open it on the web" for all
 * of them. On live that is 52 shared posts, 10 Shots and 72 page replies.
 */

import { isEmojiReply } from "@hypefy/core/inbox-preview";
import { DIARY_COLORS } from "@hypefy/core/diary-colors";
import { colorKey, DIARY_HOURS, pageSnapshot, pageStops, type PageSnapshot } from "@hypefy/core/page-look";
import { sharedSlide } from "@hypefy/core/shared-cards";
import { hslToHex } from "../profile/css-color";

/** Whose post or Shot it is, as the card names them. */
export type CardAuthor = {
  username: string | null;
  display_name: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

export type SharedPostRow = {
  id: string;
  user_id?: string | null;
  caption: string | null;
  image_url: string | null;
  image_urls: string[] | null;
  aspect_ratio: number | null;
  /** PostgREST hands a to-one embed back as an object, or an array of one. */
  profiles?: CardAuthor | CardAuthor[] | null;
};

export type SharedShotRow = {
  id: string;
  user_id?: string | null;
  media_url: string;
  poster_url: string | null;
  caption: string | null;
  profiles?: CardAuthor | CardAuthor[] | null;
};

/**
 * The thread's embeds, exactly as the web's thread select asks for them
 * (src/lib/chat-thread.ts). Named so tests/mobile-columns.test.ts checks
 * each against its own table.
 */
export const SHARED_POST_COLUMNS =
  "id, user_id, caption, image_url, image_urls, aspect_ratio, profiles!posts_user_id_fkey(username, display_name, avatar_hue, avatar_url)";
export const SHARED_SHOT_COLUMNS =
  "id, user_id, media_url, poster_url, caption, profiles!shots_user_id_fkey(username, display_name, avatar_hue, avatar_url)";

/** The parts of a message the cards read. */
export type CardMessage = {
  kind: string | null;
  body: string | null;
  metadata: unknown;
  is_unsent?: boolean | null;
  removed_at?: string | null;
  post_id?: string | null;
  shot_id?: string | null;
  post?: SharedPostRow | null;
  shot?: SharedShotRow | null;
};

function authorOf(p: CardAuthor | CardAuthor[] | null | undefined): CardAuthor | null {
  if (Array.isArray(p)) return p[0] ?? null;
  return p ?? null;
}

/** The name on a card: the web's `username ?? display_name ?? "Someone"`. */
export function cardName(a: CardAuthor | null): string {
  return a?.username ?? a?.display_name ?? "Someone";
}

export type Card =
  | {
      as: "post";
      post: SharedPostRow;
      author: CardAuthor | null;
      /** Which photo was shared, from the message. */
      slide: number;
      /** Off when a forwarded comment hangs off the card (the web's showCaption). */
      showCaption: boolean;
    }
  | { as: "shot"; shot: SharedShotRow; author: CardAuthor | null }
  | { as: "page"; page: PageSnapshot; body: string | null };

/**
 * What card a message is, or null for a bubble.
 *
 * The web's order and conditions: a post card only when the post was read
 * (a deleted post falls through to the bubble), the same for a Shot, and a
 * page reply only when its snapshot reads.
 */
export function cardOf(m: CardMessage): Card | null {
  if (m.is_unsent || m.removed_at) return null;
  const meta = (m.metadata ?? null) as { slide?: unknown; comment_id?: unknown } | null;
  if (m.kind === "post" && m.post) {
    const slide = typeof meta?.slide === "number" ? meta.slide : null;
    return {
      as: "post",
      post: m.post,
      author: authorOf(m.post.profiles),
      slide: sharedSlide(m.post.image_urls, slide),
      showCaption: !meta?.comment_id,
    };
  }
  if (m.kind === "shot" && m.shot) return { as: "shot", shot: m.shot, author: authorOf(m.shot.profiles) };
  if (m.kind === "page_reply") {
    const page = pageSnapshot(m.metadata);
    if (page) return { as: "page", page, body: m.body };
  }
  return null;
}

/** The photo a post card shows, and how many there are (the stack mark). */
export function postPicture(post: SharedPostRow, slide: number): { image: string | null; count: number } {
  const image = post.image_urls?.[slide] || post.image_urls?.[0] || post.image_url || null;
  const count = post.image_urls?.length ?? (post.image_url ? 1 : 0);
  return { image, count };
}

/**
 * Where a card opens: the post, or the Shot in the reel.
 *
 * The web opens a post at the photo that was shared (`/p/<id>?slide=n`);
 * the phone's post page cannot start its gallery at a photo (see
 * app/post/[id]/index.tsx), so it opens at the first.
 */
export function cardRoute(
  card: Extract<Card, { as: "post" | "shot" }>,
): { pathname: "/post/[id]"; params: { id: string } } | { pathname: "/shots"; params: { start: string } } {
  if (card.as === "shot") return { pathname: "/shots", params: { start: card.shot.id } };
  return { pathname: "/post/[id]", params: { id: card.post.id } };
}

/** The web's line above a page reply, from where you sit. */
export function pageReplyLine(body: string | null, mine: boolean, ownerName: string | null): string {
  const whose = ownerName ? `${ownerName.split(" ")[0]}'s page` : "your page";
  if (isEmojiReply(body)) return mine ? `You reacted to ${whose}` : `Reacted to ${whose}`;
  return mine ? `You replied to ${whose}` : `Replied to ${whose}`;
}

/** Whether the page has run its 24 hours (the web's `ended`). */
export function pageEnded(writtenAt: string | null, now = Date.now()): boolean {
  return !!writtenAt && now > new Date(writtenAt).getTime() + DIARY_HOURS * 3_600_000;
}

/**
 * The page's burn line along its foot: the `burn` of the web's diaryTheme
 * and pageTint, which build it inside a CSS object the phone cannot use.
 * tests/mobile-chat-cards.test.ts holds the two to the same strings for
 * every colour.
 */
export function pageBurn(color: string | null | undefined, hue: number): string[] {
  const c = DIARY_COLORS.find((d) => d.key === colorKey(color))!;
  if (c.key === "ink") return [`hsl(${hue} 75% 66%)`];
  const h = c.hue;
  const bs = c.sat < 20 ? c.sat + 40 : 90;
  return c.hue2 !== undefined ? [`hsl(${h} ${bs}% 72%)`, `hsl(${c.hue2} ${bs}% 72%)`] : [`hsl(${h} ${bs}% 72%)`];
}

/**
 * Reads the card for a message that arrived live.
 *
 * A realtime insert carries the row alone, without the post or Shot the
 * thread's select joins in, so the web's hydratePost/hydrateShot read it
 * then. Returns the message with its card, or the message as it was when
 * there is nothing to read or the read fails (a refused read leaves the
 * row drawn as a bubble rather than throwing in a realtime callback).
 */
export type CardReader = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        maybeSingle: () => PromiseLike<{ data: unknown; error: unknown }>;
      };
    };
  };
};

export async function withCard<M extends CardMessage>(client: CardReader, m: M): Promise<M> {
  if (m.kind === "post" && m.post_id && !m.post) {
    const res = await client.from("posts").select(SHARED_POST_COLUMNS).eq("id", m.post_id).maybeSingle();
    if (res.error || !res.data) return m;
    return { ...m, post: res.data as SharedPostRow };
  }
  if (m.kind === "shot" && m.shot_id && !m.shot) {
    const res = await client.from("shots").select(SHARED_SHOT_COLUMNS).eq("id", m.shot_id).maybeSingle();
    if (res.error || !res.data) return m;
    return { ...m, shot: res.data as SharedShotRow };
  }
  return m;
}

/**
 * A page colour as an SVG stop takes it: `hsl(h s% l% / a)` to a hex and an
 * opacity. An SVG stop given the alpha inside the colour draws nothing.
 */
export function stopOf(css: string): { color: string; opacity: number } {
  const alpha = css.match(/\/\s*([\d.]+)\s*\)$/);
  return { color: hslToHex(css) ?? css, opacity: alpha ? Number(alpha[1]) : 1 };
}

/**
 * The page's background as the web writes it, in numbers: the glow's reach
 * and the linear's angle. Ink (pageTint) and a chosen colour (diaryTheme)
 * differ in both.
 */
export function pagePaint(color: string | null | undefined, hue: number) {
  const ink = colorKey(color) === "ink";
  const stops = pageStops(color, hue);
  return {
    from: stopOf(stops.from),
    to: stopOf(stops.to),
    glow: stopOf(stops.glow),
    /** radial-gradient(120% 85%|90% at 0% 0%, glow, transparent 62%|60%) */
    glowRx: 1.2,
    glowRy: ink ? 0.85 : 0.9,
    glowStop: ink ? 0.62 : 0.6,
    /** linear-gradient(172deg|165deg, from, to) */
    angle: ink ? 172 : 165,
  };
}
