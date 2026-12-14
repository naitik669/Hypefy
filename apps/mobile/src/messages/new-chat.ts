import { dmStartErrorText, rpcErrorText } from "@hypefy/core/rpc-error-text";
import { rows } from "../query";

/**
 * Starting a chat, as the web's /messages/new does
 * (src/app/(app)/messages/new/page.tsx): the people offered are the ones
 * you follow, the ones who follow you and the ones who have notified you,
 * finished profiles only; one picked opens their DM, two or more make a
 * group.
 */

export type Person = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

export const PEOPLE_COLUMNS = "id, display_name, username, avatar_hue, avatar_url";

type Answer = { data: unknown; error: { message?: string } | null };
type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  in(column: string, values: string[]): Builder;
  not(column: string, op: string, value: unknown): Builder;
  limit(count: number): Builder;
};
type Client = {
  from(table: string): Builder;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer>;
};

/** Everyone the web would offer you, by the web's three reads and limits. */
export async function loadChatCandidates(client: Client, userId: string): Promise<Person[]> {
  const [followingRes, followerRes, notifRes] = await Promise.all([
    client.from("follows").select("following_id").eq("follower_id", userId).limit(200),
    client.from("follows").select("follower_id").eq("following_id", userId).limit(200),
    client.from("notifications").select("actor_id").eq("user_id", userId).not("actor_id", "is", null).limit(50),
  ]);
  const ids = new Set<string>();
  for (const r of rows<{ following_id: string }>(followingRes, "people you follow")) ids.add(r.following_id);
  for (const r of rows<{ follower_id: string }>(followerRes, "your followers")) ids.add(r.follower_id);
  for (const r of rows<{ actor_id: string | null }>(notifRes, "your notifications")) {
    if (r.actor_id) ids.add(r.actor_id);
  }
  ids.delete(userId);
  if (ids.size === 0) return [];
  const res = await client
    .from("profiles")
    .select(PEOPLE_COLUMNS)
    .in("id", [...ids])
    .eq("profile_completed", true)
    .limit(120);
  return rows<Person>(res, "people");
}

/** The search over them: display name or username, as typed. */
export function matchPeople(people: Person[], q: string): Person[] {
  const query = q.trim().toLowerCase();
  if (!query) return people;
  return people.filter(
    (p) =>
      (p.display_name ?? "").toLowerCase().includes(query) ||
      (p.username ?? "").toLowerCase().includes(query),
  );
}

/**
 * Open the chat: get_or_create_dm for one person, create_group for more,
 * with the web's words when the server says no.
 */
export async function startChat(
  client: Client,
  ids: string[],
  groupName: string,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  if (ids.length === 0) return { ok: false, message: "Pick someone first." };
  if (ids.length === 1) {
    const { data, error } = await client.rpc("get_or_create_dm", { p_other: ids[0] });
    if (!error && typeof data === "string" && data) return { ok: true, id: data };
    return { ok: false, message: dmStartErrorText(error?.message) };
  }
  const { data, error } = await client.rpc("create_group", {
    p_title: groupName.trim() || null,
    p_member_ids: ids,
  });
  if (!error && typeof data === "string" && data) return { ok: true, id: data };
  return { ok: false, message: rpcErrorText(error?.message, "Couldn't create that group.") };
}
