/**
 * Tells the database which device this session is on, so Settings → Security
 * can name it and a sign-in on a new phone raises the "New sign-in" alert.
 *
 * The web does this in its (app) layout, on every page load. The phone has no
 * such request, so it reports when a session appears and when the app comes
 * back to the front, at most once in five minutes for each session.
 *
 * Without React or Supabase, so the tests drive it.
 */
import type { ProofDb } from "@hypefy/core/session-proofs";
import { readSessionId } from "@hypefy/core/login-alert";
import { stillOwes } from "./entry";

export const QUIET_MS = 5 * 60_000;

export type SeenSession = {
  access_token: string;
  user: { factors?: { status?: string | null }[] | null; app_metadata?: unknown };
} | null;

type Deps = {
  label: string;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error: unknown }>;
  /** This phone's alerts belong to this session: see tagPush in notifications/push.ts. */
  tagPush(): Promise<void>;
  now?: () => number;
};

export function createDeviceSeen({ label, rpc, tagPush, now = Date.now }: Deps) {
  let last: { id: string; at: number } | null = null;

  return async function seen(session: SeenSession): Promise<void> {
    const id = readSessionId(session?.access_token);
    if (!session || !id) return;
    // Still owes a two-step code: the database would refuse this, and that
    // refusal sends the phone back to its first screen (second-factor-owed.ts).
    if (last && last.id === id && now() - last.at < QUIET_MS) return;
    if (await stillOwes(session, { rpc: rpc as ProofDb["rpc"] })) return;
    last = { id, at: now() };
    try {
      const { error } = await rpc("record_login_session", { p_session_id: id, p_label: label });
      if (error) throw error;
      await tagPush();
    } catch {
      // Offline, most likely. Forget it, so the next opening tries again.
      last = null;
    }
  };
}
