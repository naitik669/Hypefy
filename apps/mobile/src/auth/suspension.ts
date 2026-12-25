import { parsePrivateProfile } from "@hypefy/core/profile";
import { suspendedNow } from "@hypefy/core/suspension";

/** Why the account is suspended and until when, as the suspended screen shows them. */
export type Suspension = { reason: string | null; until: string | null };

type Db = {
  auth: { getSession(): PromiseLike<{ data: { session: { user: { id: string } } | null }; error?: unknown }> };
  rpc(name: "my_private_profile"): PromiseLike<{ data: unknown; error: unknown }>;
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
};

/**
 * The suspension, "over" when there is none any more, or null when it could
 * not be read. Never "over" on a failure: that would open the app to screens
 * full of refusals.
 *
 * The reason is only readable by its owner, through my_private_profile.
 */
export async function loadSuspension(supabase: Db): Promise<Suspension | "over" | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    // A session that could not be read or renewed is not a sign-out.
    if (error) return null;
    // Signed out somewhere else: the launch router knows what to do.
    if (!data.session) return "over";
    const [row, mine] = await Promise.all([
      supabase.from("profiles").select("suspended_at, suspended_until").eq("id", data.session.user.id).maybeSingle(),
      supabase.rpc("my_private_profile"),
    ]);
    if (row.error || !row.data) return null;
    const { suspended_at, suspended_until } = row.data as { suspended_at: string | null; suspended_until: string | null };
    if (!suspendedNow(suspended_at, suspended_until)) return "over";
    return { reason: mine.error ? null : (parsePrivateProfile(mine.data)?.suspensionReason ?? null), until: suspended_until };
  } catch {
    return null;
  }
}
