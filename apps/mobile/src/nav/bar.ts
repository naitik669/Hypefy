/**
 * The phone's bottom bar, in the order the web's BottomNav draws it.
 *
 * The web hard-codes its bar (src/components/layout/BottomNav.tsx): Home,
 * Messages, the create button, Shots, then your own photo. @hypefy/core's
 * DESTINATIONS lists the same four places in another order (Home, Shots,
 * Messages, Profile), which is the desktop rail's order; the phone used to
 * read that and so drew a different bar. tests/mobile-bottom-bar.test.ts
 * reads the order out of the web's JSX, so the two cannot drift again.
 */

export type BarSlot = "/home" | "/messages" | "create" | "/shots" | "/profile";

export const BAR_ORDER: readonly BarSlot[] = ["/home", "/messages", "create", "/shots", "/profile"];

/** The route file a slot navigates to: `/home` -> `home`. */
export function routeOf(slot: Exclude<BarSlot, "create">): string {
  return slot.slice(1);
}

/** The web's badge: the number up to 9, then "9+". Nothing at 0. */
export function unreadLabel(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 9 ? "9+" : String(Math.floor(n));
}

export type BarProfile = { name: string; hue: number; avatarUrl: string | null };

type Client = {
  auth: { getUser(): PromiseLike<{ data: { user: { id: string } | null } }> };
  from(table: string): {
    select(cols: string): {
      eq(col: string, v: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
  rpc(fn: string): PromiseLike<{ data: unknown; error: unknown }>;
};

/** Your own photo for the Profile slot, as the web passes avatarUrl/avatarHue/displayName. */
export async function loadBarProfile(client: Client): Promise<BarProfile | null> {
  const { data } = await client.auth.getUser();
  const id = data.user?.id;
  if (!id) return null;
  const { data: row, error } = await client
    .from("profiles")
    .select("display_name, username, avatar_hue, avatar_url")
    .eq("id", id)
    .maybeSingle();
  if (error || !row) return null;
  const r = row as { display_name?: string | null; username?: string | null; avatar_hue?: number | null; avatar_url?: string | null };
  return {
    name: r.display_name || r.username || "",
    hue: typeof r.avatar_hue === "number" ? r.avatar_hue : 200,
    avatarUrl: r.avatar_url ?? null,
  };
}

/** The web's badge count: unread_dm_count, conversations not messages. Null when it could not be asked. */
export async function askUnread(client: Client): Promise<number | null> {
  const { data, error } = await client.rpc("unread_dm_count");
  return error || typeof data !== "number" ? null : data;
}
