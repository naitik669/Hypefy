import { tolerate } from "@hypefy/core/query";
import { tidyCollabTitle } from "@hypefy/core/show-collab";
import { isGone } from "../own/held";

/**
 * Your Shows and one shared Show, from the phone: the reads of the web's
 * src/app/(app)/shows/page.tsx and shows/collab/[collabId]/page.tsx, and
 * the writes of CollabView and NewCollabButton
 * (src/components/shows/*). Every function takes its client, so the
 * tests drive them.
 *
 * Everything comes through RLS: the collab policy returns only collabs
 * you own, are in or were asked into, and Shows come back through
 * can_see_show. Nothing here filters after the fact.
 */

type Answer = { data: unknown; error: unknown };
type Chain = PromiseLike<Answer> & {
  select(columns: string): Chain;
  eq(column: string, value: string): Chain;
  order(column: string, opts: { ascending: boolean }): Chain;
  limit(n: number): Chain;
  maybeSingle(): PromiseLike<Answer>;
};
export type ShowsClient = {
  from(table: string): Chain;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer>;
};

export const YOUR_SHOW_COLUMNS = "id, media_url, poster_url, caption, expires_at, hype_count, audience, showcase_items(id)";
export const COLLAB_ROW_COLUMNS = "joined_at, collab:show_collabs!inner(id, title, owner_id)";

export type YourShow = {
  id: string;
  media_url: string;
  poster_url: string | null;
  caption: string | null;
  expires_at: string;
  hype_count: number;
  audience: string;
  showcase_items?: { id: string }[] | null;
};
export type CollabRow = { id: string; title: string; joined: boolean };
export type YourShows = { collabs: CollabRow[]; live: YourShow[]; archive: YourShow[] };

const one = <T>(v: unknown): T | null => ((Array.isArray(v) ? v[0] : v) as T | null) ?? null;

/** Up now, the archive, and the shared Shows you are in or were asked into. */
export async function loadYourShows(client: ShowsClient, me: string, now = Date.now()): Promise<YourShows> {
  const [collabRes, showsRes] = await Promise.all([
    client.from("show_collab_members").select(COLLAB_ROW_COLUMNS).eq("user_id", me).limit(40),
    client.from("shows").select(YOUR_SHOW_COLUMNS).eq("user_id", me).order("created_at", { ascending: false }).limit(200),
  ]);
  const collabs = ((tolerate(collabRes, "your shared shows") ?? []) as { joined_at: string | null; collab: unknown }[]).flatMap((r) => {
    const c = one<{ id?: string; title?: string }>(r.collab);
    return c?.id ? [{ id: c.id, title: c.title ?? "", joined: r.joined_at != null }] : [];
  });
  const all = ((tolerate(showsRes, "your shows") ?? []) as YourShow[]).filter((s) => !isGone("show", s.id));
  const nowIso = new Date(now).toISOString();
  return {
    collabs,
    live: all.filter((s) => s.expires_at > nowIso),
    archive: all.filter((s) => s.expires_at <= nowIso),
  };
}

/** "4h left" / "18m left" (the web's timeLeft). */
export function timeLeft(iso: string, now = Date.now()): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "gone";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m left`;
  return `${Math.floor(mins / 60)}h left`;
}

/* ── One shared Show ─────────────────────────────────────────────────── */

export const COLLAB_MEMBER_COLUMNS =
  "user_id, joined_at, profile:profiles!show_collab_members_user_id_fkey(id, display_name, username, avatar_hue, avatar_url)";
export const COLLAB_SHOW_COLUMNS = "id, media_url, poster_url, caption, user_id, expires_at";
export const COLLAB_FOLLOWING_COLUMNS = "profile:profiles!follows_following_id_fkey(id, display_name, username, avatar_hue, avatar_url)";

export type CollabPerson = { id: string; name: string; username: string | null; hue: number; avatarUrl: string | null; joined: boolean };
export type CollabShow = { id: string; media_url: string; poster_url?: string | null; caption: string | null; user_id: string; expires_at: string };
export type CollabPage = {
  id: string;
  title: string;
  ownerId: string;
  people: CollabPerson[];
  shows: CollabShow[];
  /** Who the viewer could invite: who they follow. */
  candidates: CollabPerson[];
};

function person(raw: unknown, joined: boolean): CollabPerson | null {
  const p = one<Record<string, unknown>>(raw);
  if (!p?.id) return null;
  return {
    id: p.id as string,
    name: (p.display_name as string) ?? (p.username as string) ?? "User",
    username: (p.username as string) ?? null,
    hue: (p.avatar_hue as number) ?? 280,
    avatarUrl: (p.avatar_url as string) ?? null,
    joined,
  };
}

/** Null when it isn't there or isn't yours to see — the same answer, as on the web. */
export async function loadCollab(client: ShowsClient, collabId: string, me: string): Promise<CollabPage | null> {
  const collab = tolerate(await client.from("show_collabs").select("id, title, owner_id").eq("id", collabId).maybeSingle(), "shared show") as
    | { id: string; title: string; owner_id: string }
    | null;
  if (!collab) return null;
  const [membersRes, showsRes, followingRes] = await Promise.all([
    client.from("show_collab_members").select(COLLAB_MEMBER_COLUMNS).eq("collab_id", collabId),
    client.from("shows").select(COLLAB_SHOW_COLUMNS).eq("collab_id", collabId).order("created_at", { ascending: false }).limit(60),
    client.from("follows").select(COLLAB_FOLLOWING_COLUMNS).eq("follower_id", me).limit(300),
  ]);
  const people = ((tolerate(membersRes, "shared show members") ?? []) as { joined_at: string | null; profile: unknown }[]).flatMap((m) => {
    const p = person(m.profile, m.joined_at != null);
    return p ? [p] : [];
  });
  const candidates = ((tolerate(followingRes, "shared show candidates") ?? []) as { profile: unknown }[]).flatMap((f) => {
    const p = person(f.profile, false);
    return p ? [p] : [];
  });
  return {
    id: collab.id,
    title: collab.title,
    ownerId: collab.owner_id,
    people,
    shows: (tolerate(showsRes, "shared show shows") ?? []) as CollabShow[],
    candidates,
  };
}

/** The new collab's id, or null when it was refused. */
export async function createCollab(client: ShowsClient, title: string): Promise<string | null> {
  const res = await client.rpc("create_show_collab", { p_title: tidyCollabTitle(title) });
  return res.error || !res.data ? null : String(res.data);
}
export async function joinCollab(client: ShowsClient, collabId: string): Promise<boolean> {
  return !(await client.rpc("join_show_collab", { p_collab: collabId })).error;
}
export async function inviteToCollab(client: ShowsClient, collabId: string, userId: string): Promise<boolean> {
  return !(await client.rpc("invite_to_show_collab", { p_collab: collabId, p_user: userId })).error;
}
export async function leaveCollab(client: ShowsClient, collabId: string): Promise<boolean> {
  return !(await client.rpc("leave_show_collab", { p_collab: collabId })).error;
}

/** Who to offer in the invite sheet: followed, not already in, not just asked. */
export function offerable(candidates: CollabPerson[], people: CollabPerson[], justInvited: string[]): CollabPerson[] {
  return candidates.filter((c) => !people.some((p) => p.id === c.id) && !justInvited.includes(c.id));
}

export const SHOWS_WORDS = {
  emptyTitle: "Nothing on tonight",
  emptyText: "Post a Show, it's gone in 24h.",
  emptyCta: "Post a Show",
  joined: "You're in it",
  asked: "You were asked to join",
  newCollabTitle: "Start a shared Show",
  newCollabNote: "One cover, everybody posting behind it. Ask people in once it exists.",
  newCollabFailed: "Couldn't start that. Try again.",
  joinFailed: "Couldn't join that. Try again.",
  inviteFailed: "Couldn't invite them.",
  leaveFailed: "Couldn't do that. Try again.",
  invitedTitle: "You were asked to join this Show.",
  invitedText: "Join and what you post into it shows up for everybody else in it.",
  emptyCollab: "Nothing in it yet",
  emptyCollabCanPost: "Add the first one and everybody else in it will see it.",
  emptyCollabCannot: "Nobody has posted into this one yet.",
  nobodyLeft: "Nobody left to ask.",
  closeTitle: "Close this Show?",
  closeBody: "It closes for everybody in it. Nobody's Shows are deleted — they just stop appearing under this cover.",
  leaveTitle: "Leave this Show?",
  leaveBody: "What you posted into it stays yours. It just stops appearing under this cover.",
} as const;

/** "Only you can see these. They go for good 30 days after they end, unless a Showcase holds them." */
export function archiveNote(days: number): string {
  return `Only you can see these. They go for good ${days} days after they end, unless a Showcase holds them.`;
}
