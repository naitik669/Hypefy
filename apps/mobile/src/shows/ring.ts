import { getBlockedIds } from "@hypefy/core/blocked";
import { isRestricted } from "@hypefy/core/show-audience";
import { isGone } from "../own/held";
import { rows, tolerate } from "@hypefy/core/query";

/**
 * The row of Shows at the top of Home, as the web's home page builds it
 * (src/app/(app)/home/page.tsx): your own bubble, then one bubble per
 * person you follow with a live Show, and one per shared Show you joined.
 *
 * Who is in it, and why, is the web's rule word for word: follows only
 * ("you follow them" is the one-sentence answer the ring has to give),
 * plus collabs you joined; blocked people never. A bubble enters at the
 * oldest Show you have not watched, and is grey only when every one of
 * its Shows has your view on it.
 *
 * Forced difference: the web also remembers, per account in
 * localStorage, which bubbles were opened on this device. The phone goes
 * by the server's views alone, read again whenever Home comes back into
 * view, so a watched bubble greys on return rather than on the tap.
 */

export type RingBubble = {
  /** The Show it opens at. */
  id: string;
  name: string;
  hue: number;
  avatar_url: string | null;
  /** The newest of them. */
  latestId: string;
  seen: boolean;
  /** Any of them went to a narrower room than everybody: the ring is gold. */
  restricted: boolean;
  /** One cover for a shared Show. */
  shared: boolean;
};

export type OwnBubble = {
  name: string;
  hue: number;
  avatarUrl: string | null;
  hasActiveShow: boolean;
  /** Your oldest live Show, where watching your own starts. */
  showId: string | null;
  /** Your newest: watching it greys your own ring, as on the web. */
  latestShowId: string | null;
};

/**
 * Shows opened on this phone since the app started. Your own Shows carry
 * no view of yours (the viewer does not record the author), so this is
 * what greys your own bubble once you have watched it. The web keeps the
 * same thing in localStorage; on the phone it lasts the session.
 */
const watchedHere = new Set<string>();

export function markWatched(id: string): void {
  watchedHere.add(id);
}

export function watchedOnThisPhone(id: string | null): boolean {
  return !!id && watchedHere.has(id);
}

/** One live Show as the ring queries read it. */
export type RingShow = {
  id: string;
  user_id: string;
  audience?: string | null;
  collab?: { id: string; title: string } | { id: string; title: string }[] | null;
  profiles?: unknown;
};

/** The ring's columns: the web's select, word for word. */
export const RING_COLUMNS =
  "id, user_id, audience, collab_id, collab:show_collabs(id, title), profiles!shows_user_id_fkey(display_name, avatar_hue, avatar_url, username)";

function one<T>(raw: T | T[] | null | undefined): T | null {
  if (Array.isArray(raw)) return raw[0] ?? null;
  return raw ?? null;
}

/**
 * The web's grouping, pure. `shows` newest first, as both queries ask.
 * A Show in a collab is one bubble for the collab, keyed apart from its
 * author, so someone's own Shows and the collab they posted into stay two
 * separate things to open.
 */
export function buildRing(
  shows: readonly RingShow[],
  viewed: ReadonlySet<string>,
  blocked: ReadonlySet<string>,
): RingBubble[] {
  // Merged by id first: a Show can arrive from both queries.
  const unique: RingShow[] = [];
  const ids = new Set<string>();
  for (const s of shows) {
    if (ids.has(s.id)) continue;
    ids.add(s.id);
    unique.push(s);
  }

  const byKey = new Map<string, RingBubble & { allIds: string[] }>();
  for (const s of unique) {
    if (blocked.has(s.user_id)) continue;
    const p = one(s.profiles as Record<string, unknown> | Record<string, unknown>[] | null) as {
      display_name?: string | null;
      username?: string | null;
      avatar_hue?: number | null;
      avatar_url?: string | null;
    } | null;
    const c = one(s.collab);
    const key = c?.id ? `collab:${c.id}` : s.user_id;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        id: s.id,
        name: c?.title ?? p?.display_name ?? p?.username ?? "User",
        hue: p?.avatar_hue ?? 280,
        avatar_url: p?.avatar_url ?? null,
        latestId: s.id,
        allIds: [s.id],
        seen: false,
        restricted: isRestricted(s.audience),
        shared: Boolean(c?.id),
      });
    } else {
      existing.id = s.id;
      existing.allIds.push(s.id);
      existing.restricted ||= isRestricted(s.audience);
    }
  }

  return [...byKey.values()].map(({ allIds, ...v }) => {
    const oldestFirst = [...allIds].reverse();
    return {
      ...v,
      id: oldestFirst.find((id) => !viewed.has(id)) ?? v.id,
      seen: allIds.every((id) => viewed.has(id)),
    };
  });
}

/** Unseen first, seen to the right, as the web's row sorts them. */
export function ringOrder(bubbles: readonly RingBubble[]): RingBubble[] {
  return [...bubbles.filter((b) => !b.seen), ...bubbles.filter((b) => b.seen)];
}

type Builder = PromiseLike<{ data: unknown; error: unknown }> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  gt(column: string, value: unknown): Builder;
  in(column: string, values: readonly unknown[]): Builder;
  not(column: string, op: string, value: unknown): Builder;
  order(column: string, options: { ascending: boolean }): Builder;
  limit(n: number): Builder;
  maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>;
};

export type RingClient = {
  from(table: string): Builder;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

/** As the web caps a follow list spread into a URL. */
const FOLLOW_CAP = 2000;

export async function loadRing(
  supabase: RingClient,
  userId: string,
  now: Date = new Date(),
): Promise<{ own: OwnBubble; bubbles: RingBubble[] }> {
  const nowIso = now.toISOString();
  const following = rows<{ following_id: string }>(
    await supabase.from("follows").select("following_id").eq("follower_id", userId).limit(FOLLOW_CAP),
    "follows",
  ).map((r) => r.following_id);

  const [meRes, mineRes, followedRes, collabRes, blocked] = await Promise.all([
    supabase.from("profiles").select("display_name, username, avatar_hue, avatar_url").eq("id", userId).maybeSingle(),
    supabase
      .from("shows")
      .select("id")
      .eq("user_id", userId)
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: true })
      .limit(50),
    following.length
      ? supabase
          .from("shows")
          .select(RING_COLUMNS)
          .gt("expires_at", nowIso)
          .in("user_id", following)
          .order("created_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("show_collab_members")
      .select("collab_id")
      .eq("user_id", userId)
      .not("joined_at", "is", null)
      .limit(40),
    getBlockedIds(supabase as never),
  ]);

  // Shows and collabs decorate Home; a plainer Home beats none, so these
  // degrade, but loudly.
  const me = tolerate(meRes, "your own profile") as {
    display_name?: string | null;
    username?: string | null;
    avatar_hue?: number | null;
    avatar_url?: string | null;
  } | null;
  // Not one you just deleted: its row stays until Undo's window passes (own/held).
  const mine = ((tolerate(mineRes, "your Shows") ?? []) as { id: string }[]).filter((s) => !isGone("show", s.id));
  const followed = (tolerate(followedRes, "Shows from people you follow") ?? []) as RingShow[];
  const collabIds = ((tolerate(collabRes, "the Show collabs you joined") ?? []) as { collab_id: string }[]).map(
    (m) => m.collab_id,
  );

  const collabShows = collabIds.length
    ? ((tolerate(
        await supabase
          .from("shows")
          .select(RING_COLUMNS)
          .gt("expires_at", nowIso)
          .in("collab_id", collabIds)
          .order("created_at", { ascending: false })
          .limit(50),
        "Shows in your collabs",
      ) ?? []) as RingShow[])
    : [];

  const all = [...followed, ...collabShows].filter((s) => !isGone("show", s.id));
  const ids = [...new Set(all.map((s) => s.id))];
  const viewed = new Set(
    ids.length
      ? ((tolerate(
          await supabase.from("show_views").select("show_id").eq("viewer_id", userId).in("show_id", ids),
          "which Shows you have already seen",
        ) ?? []) as { show_id: string }[]).map((v) => v.show_id)
      : [],
  );

  return {
    own: {
      name: me?.display_name ?? me?.username ?? "You",
      hue: me?.avatar_hue ?? 280,
      avatarUrl: me?.avatar_url ?? null,
      hasActiveShow: mine.length > 0,
      showId: mine[0]?.id ?? null,
      latestShowId: mine[mine.length - 1]?.id ?? null,
    },
    bubbles: ringOrder(buildRing(all, viewed, blocked)),
  };
}
