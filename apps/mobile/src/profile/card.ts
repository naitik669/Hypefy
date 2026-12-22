import { hueFromId, pronounLabel, PUBLIC_PROFILE_COLUMNS } from "@hypefy/core/profile";
import { anthemLine, MAX_LINKS as MAX_LINKS_N, memberNumber, memberSince, type ProfileLink } from "@hypefy/core/profile-card";
import { remarkRows, type RemarkSource } from "@hypefy/core/card-remarks";
import { row, rows } from "@hypefy/core/query";
import { loadFollowState, loadStats, type ProfileStats } from "./load";

/**
 * The profile card: the web's /u/[username]/card, for the phone.
 *
 * Kept free of React Native so the tests can drive it. The screen is
 * app/card/[username].tsx — not under /u/[username], because expo-router
 * cannot nest a route under u/[username].tsx, which is a file.
 */

/** The web's ProfileCardData, field for field. */
export type CardData = {
  accentId: string | null;
  userId: string;
  name: string;
  username: string | null;
  bio: string | null;
  tags: string[];
  hue: number;
  avatarUrl: string | null;
  verified: boolean;
  joinedAt: string | null;
  memberNo: number | null;
  interests: string[];
  pronouns: string | null;
  anthem: unknown;
  lastSeenAt: string | null;
  showActivity: boolean;
  avatarDecoration: string | null;
  cosmetics: { is_premium: boolean; name_font: string | null; name_glow: string | null };
  stats: ProfileStats;
  isOwn: boolean;
};

/** Whether the viewer follows the card's owner. Null on your own card. */
export type CardFollow = { following: boolean; requested: boolean } | null;

type Row = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * The web page's mapping from a profiles row to the card, with its
 * fallbacks: the name falls back to the username and then "User", the hue
 * to hueFromId, and last-seen sharing defaults to on.
 */
export function cardData(profile: Row, stats: ProfileStats, viewerId: string | null): CardData {
  const id = String(profile.id);
  return {
    accentId: str(profile.accent_id),
    userId: id,
    name: str(profile.display_name) ?? str(profile.username) ?? "User",
    username: str(profile.username),
    bio: str(profile.bio),
    tags: strs(profile.profile_tags),
    hue: typeof profile.avatar_hue === "number" ? profile.avatar_hue : hueFromId(id),
    avatarUrl: str(profile.avatar_url),
    verified: profile.is_verified === true,
    joinedAt: str(profile.created_at),
    memberNo: typeof profile.member_no === "number" ? profile.member_no : null,
    interests: strs(profile.interests),
    pronouns: str(profile.pronouns),
    anthem: profile.anthem ?? null,
    lastSeenAt: str(profile.last_seen_at),
    showActivity: typeof profile.show_activity === "boolean" ? profile.show_activity : true,
    avatarDecoration: str(profile.avatar_decoration),
    cosmetics: {
      is_premium: profile.is_premium === true,
      name_font: str(profile.name_font),
      name_glow: str(profile.name_glow),
    },
    stats,
    isOwn: viewerId === id,
  };
}

/** What HypefyIdFace hands remarkRows, in the same terms. */
export function remarkSource(data: CardData): RemarkSource {
  return {
    userId: data.userId,
    tags: data.tags,
    interests: data.interests,
    hasAnthem: !!anthemLine(data.anthem),
    memberNo: data.memberNo,
    joinedAt: data.joinedAt,
    posts: data.stats.posts,
    hypers: data.stats.followers,
    lastSeenAt: data.lastSeenAt,
    showActivity: data.showActivity,
    frame: data.avatarDecoration,
    isPremium: data.cosmetics.is_premium,
    verified: data.verified,
  };
}

export type IdRow = { label: string; value: string; strong?: boolean; lower?: boolean };

/**
 * The rows under the code on the back, in the web's order: Member (spaced
 * out, strong), Since, Pronouns, Roles, the remark lines (dimmer), Anthem.
 * A row with nothing to say is left off, never shown blank.
 */
export function idRows(data: CardData): IdRow[] {
  const rows: IdRow[] = [];
  const no = memberNumber(data.memberNo);
  const since = memberSince(data.joinedAt);
  const pronouns = pronounLabel(data.pronouns);
  const anthem = anthemLine(data.anthem);
  if (no) rows.push({ label: "Member", value: no.split("").join(" "), strong: true });
  if (since) rows.push({ label: "Since", value: since });
  if (pronouns) rows.push({ label: "Pronouns", value: pronouns });
  if (data.tags.length > 0) rows.push({ label: "Roles", value: data.tags.join(" · ").toUpperCase() });
  for (const r of remarkRows(remarkSource(data))) rows.push({ label: r.label, value: r.value, lower: true });
  if (anthem) rows.push({ label: "Anthem", value: anthem });
  return rows;
}

/** The front's line under the name: "@handle · pronouns", either half alone, or nothing. */
export function handleLine(data: CardData): string | null {
  const pronouns = pronounLabel(data.pronouns);
  const parts = [data.username ? `@${data.username}` : null, pronouns].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** The colour and initial drawn when there is no photo: the web's 140deg gradient stops. */
export function photoFallback(data: CardData): { from: string; to: string; initial: string } {
  return {
    from: `hsl(${data.hue} 70% 46%)`,
    to: `hsl(${(data.hue + 50) % 360} 65% 30%)`,
    initial: data.name.trim()[0]?.toUpperCase() ?? "?",
  };
}

type Answer = { data: unknown; error: unknown; count?: number | null };
type Builder = PromiseLike<Answer> & {
  select(columns: string, options?: { count: "exact"; head: true }): Builder;
  eq(column: string, value: string | boolean): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  maybeSingle(): PromiseLike<Answer>;
};
export type CardClient = {
  from(table: string): Builder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

export const LINK_COLUMNS = "id, label, url, position";

/** A profile's links, in their order. A refused read is an error, not an empty list. */
export async function loadLinks(client: CardClient, userId: string): Promise<ProfileLink[]> {
  const res = await client.from("profile_links").select(LINK_COLUMNS).eq("user_id", userId).order("position", { ascending: true });
  return rows<ProfileLink>(res, "profile links");
}

export type LoadedCard = { data: CardData; links: ProfileLink[]; follow: CardFollow };

/**
 * Everything the card shows, or null when no finished profile has that
 * username — the web page's notFound(). Lower-cased and profile_completed,
 * as the web looks it up.
 */
export async function loadCard(client: CardClient, username: string, viewerId: string | null): Promise<LoadedCard | null> {
  const found = await client
    .from("profiles")
    .select(PUBLIC_PROFILE_COLUMNS)
    .eq("username", username.toLowerCase())
    .eq("profile_completed", true)
    .maybeSingle();
  const profile = row(found, "profile") as Row | null;
  if (!profile) return null;
  const id = String(profile.id);
  const [stats, links, state] = await Promise.all([
    loadStats(client as never, id),
    loadLinks(client, id),
    viewerId && viewerId !== id ? loadFollowState(client as never, viewerId, id) : Promise.resolve(null),
  ]);
  return {
    data: cardData(profile, stats, viewerId),
    links,
    follow: state === null ? null : { following: state === "following", requested: state === "requested" },
  };
}

type ShowBuilder = PromiseLike<Answer> & {
  select(columns: string): ShowBuilder;
  eq(column: string, value: string): ShowBuilder;
  gt(column: string, value: string): ShowBuilder;
  order(column: string, options: { ascending: boolean }): ShowBuilder;
  limit(n: number): ShowBuilder;
};

/**
 * The Show a tap on someone's profile photo opens: their oldest one still
 * live, as the web's profile page picks it. Never for a locked account —
 * the web will not expose it to a non-follower of a private profile —
 * and null when there is none, when the photo opens the card instead.
 */
export async function loadEntryShow(
  client: { from(table: string): ShowBuilder },
  userId: string,
  locked: boolean,
  now: Date = new Date(),
): Promise<string | null> {
  if (locked) return null;
  const res = await client
    .from("shows")
    .select("id")
    .eq("user_id", userId)
    .gt("expires_at", now.toISOString())
    .order("created_at", { ascending: true })
    .limit(1);
  const first = rows<{ id: string }>(res, "entry show")[0];
  return first?.id ?? null;
}

/* ── Editing the card: the web's ProfileCardEditor ─────────────────────── */

export { MAX_LINKS } from "@hypefy/core/profile-card";

/**
 * A typed address as the web stores it: "example.com" becomes
 * "https://example.com/", anything already carrying a scheme is kept, and
 * the scheme and host are lower-cased with a "/" for a bare host — what
 * the web's `new URL(candidate).toString()` hands the insert.
 *
 * Written out rather than calling URL because React Native's URL is a
 * partial polyfill: on Hermes its getters are not all implemented, so the
 * web's `parsed.protocol` check cannot be relied on there. The tests hold
 * this to Node's URL for the addresses people type.
 */
export function normaliseLink(raw: string): string | null {
  const trimmed = raw.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const m = /^(https?):\/\/([^\s/?#@]+)([/?#][^\s]*)?$/i.exec(candidate);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  let host = m[2].toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.?(:\d{1,5})?$/.test(host)) return null;
  // URL drops the scheme's own port.
  if ((scheme === "https" && host.endsWith(":443")) || (scheme === "http" && host.endsWith(":80"))) {
    host = host.replace(/:\d+$/, "");
  }
  const rest = m[3] ?? "/";
  return `${scheme}://${host}${rest.startsWith("/") ? rest : `/${rest}`}`;
}

/** The web's checks before an insert, in its words; the database re-checks shape and the cap. */
export function linkProblem(label: string, url: string): { error: string } | { label: string; url: string } {
  const trimmed = label.trim();
  if (!trimmed) return { error: "Give the button a label." };
  const href = normaliseLink(url);
  if (!href) return { error: "That does not look like a web address." };
  return { label: trimmed, url: href };
}

type Single = PromiseLike<Answer>;
export type LinkClient = {
  from(table: string): {
    insert(values: Record<string, unknown>): { select(columns: string): { single(): Single } };
    delete(): { eq(column: string, value: string): Single };
  };
};

/**
 * Add a link button at the end. Writes go straight to profile_links under
 * RLS, as the web's do — the owner policy is what authorises them.
 */
export async function addCardLink(
  client: LinkClient,
  userId: string,
  link: { label: string; url: string },
  position: number,
): Promise<{ ok: true; link: ProfileLink } | { ok: false; error: string }> {
  const res = await client
    .from("profile_links")
    .insert({ user_id: userId, label: link.label, url: link.url, position })
    .select(LINK_COLUMNS)
    .single();
  if (res.error) {
    const message = String((res.error as { message?: unknown }).message ?? "");
    return { ok: false, error: message.includes("at most") ? `A card holds up to ${MAX_LINKS_N} links.` : "Could not save that link." };
  }
  return { ok: true, link: res.data as ProfileLink };
}

/** Delete a link. Held for Undo by the caller first, as the web holds it. */
export async function removeCardLink(client: LinkClient, id: string): Promise<boolean> {
  const res = await client.from("profile_links").delete().eq("id", id);
  return !res.error;
}
