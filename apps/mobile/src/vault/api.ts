import type { ChatLevel } from "@hypefy/core/chat-lock";
import { must, rows } from "../query";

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

/** Every chat of yours and its level (my_chat_levels; the columns themselves cannot be read, 0116). */
export async function chatLevels(client: VaultClient): Promise<Map<string, ChatLevel>> {
  const got = await client.rpc("my_chat_levels");
  return new Map(
    rows<{ conversation_id: string; level: ChatLevel }>(got as never, "chat levels").map((r) => [r.conversation_id, r.level]),
  );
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
