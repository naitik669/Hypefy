import { toVaultOverview, type ChatLevel, type VaultOverview } from "@hypefy/core/chat-lock";
import { must, rows } from "../query";
import { tellLevels } from "./level-news";

/**
 * Chat lock and the Vault, as the phone asks the server about them: the
 * same functions the web calls (migrations 0115-0118). Without React, so
 * the tests drive it.
 *
 * Which chats are locked, and whether the PIN has been entered, are the
 * server's answers. A question that fails is thrown, never taken as "not
 * locked": that is how a chat somebody hid would come to be shown.
 */

type Answer = { data: unknown; error: unknown };
export type VaultClient = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer> };

const messageOf = (error: unknown): string => {
  const text = (error as { message?: unknown } | null)?.message;
  return typeof text === "string" ? text : "";
};

/** Every chat of yours and its level (my_chat_levels; the columns themselves cannot be read, 0116). */
export async function chatLevels(client: VaultClient): Promise<Map<string, ChatLevel>> {
  const got = await client.rpc("my_chat_levels");
  const levels = new Map(
    rows<{ conversation_id: string; level: ChatLevel }>(got as never, "chat levels").map((r) => [r.conversation_id, r.level]),
  );
  tellLevels(levels, false);
  return levels;
}

/** Has the PIN been entered, and not yet run out? */
export async function vaultUnlocked(client: VaultClient): Promise<boolean> {
  return must((await client.rpc("vault_unlocked")) as { data: unknown; error: unknown }, "vault_unlocked") === true;
}

/** One chat's level, and whether it is to be kept behind the PIN right now. */
export async function chatDoor(client: VaultClient, id: string): Promise<{ level: ChatLevel; shut: boolean }> {
  const [levels, open] = await Promise.all([chatLevels(client), vaultUnlocked(client)]);
  const level = levels.get(id) ?? "normal";
  return { level, shut: level !== "normal" && !open };
}

/**
 * What the inbox may know while locked. A failed call throws: taken as "no
 * locked chats" it would remove the only way to them without a word.
 */
export async function loadOverview(client: VaultClient): Promise<VaultOverview> {
  return toVaultOverview(must(await client.rpc("vault_overview"), "vault_overview"));
}

/** How many digits the PIN has; null when nobody knows, and then the pad takes any PIN. */
export async function pinPlaces(client: VaultClient): Promise<number | null> {
  const got = await client.rpc("chat_pin_places");
  return got.error ? null : (got.data as number | null);
}

export async function hasPin(client: VaultClient): Promise<boolean> {
  const got = await client.rpc("has_lock_pin", { p_scope: "chat" });
  return !got.error && got.data === true;
}

/** Try a PIN. `wrong` tells a wrong PIN from a call that failed; the rate limit's own words are passed on. */
export async function unlock(
  client: VaultClient,
  pin: string,
): Promise<{ ok: true } | { ok: false; wrong: boolean; error: string }> {
  const got = await client.rpc("unlock_vault", { p_pin: pin });
  if (got.error) return { ok: false, wrong: false, error: messageOf(got.error) || "Couldn't check that. Try again." };
  return got.data === true ? { ok: true } : { ok: false, wrong: true, error: "Wrong PIN" };
}

/** Set the chat PIN. The message to show, or null. Whether it is allowed is the database's decision. */
export async function setPin(client: VaultClient, pin: string): Promise<string | null> {
  const got = await client.rpc("set_lock_pin", { p_scope: "chat", p_pin: pin });
  return got.error ? messageOf(got.error) || "Couldn't set the PIN. Try again." : null;
}

/** Lock, hide, unhide or unlock one chat. */
export async function setChatLevel(
  client: VaultClient,
  id: string,
  level: ChatLevel,
): Promise<{ ok: true } | { ok: false; needsPin: boolean; error: string }> {
  const got = await client.rpc("set_chat_level", { p_conversation_id: id, p_level: level });
  if (!got.error) {
    tellLevels(new Map([[id, level]]), true);
    return { ok: true };
  }
  const message = messageOf(got.error);
  return { ok: false, needsPin: /set a pin first/i.test(message), error: message || "Couldn't change that chat." };
}

/** What moving one chat says once done (web MessagesInbox setLevel). */
export function movedWords(from: ChatLevel, to: ChatLevel): string {
  if (to === "hidden") return "Hidden in your Vault";
  if (to === "locked") return from === "hidden" ? "Back in Locked chats" : "Chat locked";
  return "Chat unlocked";
}

/**
 * Move several. One at a time: each is its own decision by the database,
 * and a refusal (the PIN having timed out, say) stops the rest.
 */
export async function moveChats(
  client: VaultClient,
  ids: string[],
  to: ChatLevel,
): Promise<{ moved: number; refusal: string | null }> {
  let moved = 0;
  for (const id of ids) {
    const got = await setChatLevel(client, id, to);
    if (!got.ok) return { moved, refusal: got.error };
    moved += 1;
  }
  return { moved, refusal: null };
}

export type Job = "add" | "hide" | "unhide" | "unlock";
export type LockedLevel = Exclude<ChatLevel, "normal">;

/** The ⋯ menu's jobs in each list, in the web's order (VaultHeader). */
export const JOBS: Record<LockedLevel, Job[]> = {
  locked: ["add", "hide", "unlock"],
  hidden: ["add", "unhide", "unlock"],
};

/** What each job is: where it sends chats, and the words for it. The web's jobFor. */
export function jobFor(job: Job, level: LockedLevel): { to: ChatLevel; menu: string; title: string; verb: string; done: string } {
  switch (job) {
    case "add":
      return level === "locked"
        ? { to: "locked", menu: "Add chats", title: "Add to Locked chats", verb: "Lock", done: "locked" }
        : { to: "hidden", menu: "Add chats to Vault", title: "Add to Vault", verb: "Hide", done: "hidden in your Vault" };
    case "hide":
      return { to: "hidden", menu: "Hide chats", title: "Hide in Vault", verb: "Hide", done: "hidden in your Vault" };
    case "unhide":
      return { to: "locked", menu: "Unhide chats", title: "Move to Locked chats", verb: "Unhide", done: "back in Locked chats" };
    case "unlock":
      return { to: "normal", menu: "Unlock chats", title: "Unlock chats", verb: "Unlock", done: "unlocked" };
  }
}
