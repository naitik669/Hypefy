/**
 * The list of accounts kept on a device for switching, and how a session is
 * folded into it. Moved from the web's src/lib/saved-accounts.ts so the
 * phone keeps its list by the same rules; each client keeps the list in its
 * own store (localStorage on the web, the Keystore on the phone).
 */

export type SavedAccount = {
  userId: string;
  email: string;
  displayName: string | null;
  username: string | null;
  avatarHue: number | null;
  avatarUrl: string | null;
  accessToken: string;
  refreshToken: string;
};

export type SignedIn = {
  user: { id: string; email?: string | null };
  access_token: string;
  refresh_token: string;
};

/** The columns saveSession wants read. Pass the row, or null if it couldn't be. */
export const SAVED_PROFILE_COLUMNS = "display_name, username, avatar_hue, avatar_url";
export type SavedProfileRow = {
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
} | null;

/**
 * The list with this session kept in it, with who it belongs to, or null
 * when nothing moved (so the caller can skip the write).
 *
 * A profile that could not be read (offline, or a session that owes a
 * two-step code) says nothing about who they are, so what was known stays.
 * Writing the blanks used to turn a photo and a name into a letter and an
 * email address.
 */
export function withSession(list: SavedAccount[], session: SignedIn, profile: SavedProfileRow): SavedAccount[] | null {
  const known = list.find((a) => a.userId === session.user.id);
  const next: SavedAccount = {
    userId: session.user.id,
    email: session.user.email ?? known?.email ?? "",
    displayName: profile ? profile.display_name : (known?.displayName ?? null),
    username: profile ? profile.username : (known?.username ?? null),
    avatarHue: profile ? profile.avatar_hue : (known?.avatarHue ?? null),
    avatarUrl: profile ? profile.avatar_url : (known?.avatarUrl ?? null),
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
  };
  if (known && (Object.keys(next) as (keyof SavedAccount)[]).every((k) => next[k] === known[k])) return null;
  return upsert(list, next);
}

/** The list with this account in it, in its old place or at the end. */
export function upsert(list: SavedAccount[], account: SavedAccount): SavedAccount[] {
  const out = [...list];
  const idx = out.findIndex((a) => a.userId === account.userId);
  if (idx >= 0) out[idx] = account;
  else out.push(account);
  return out;
}

/**
 * What to call an account in a list. Never its email: that is how it signs
 * in, not who it is, and a list of accounts is often on show to other people.
 */
export function accountName(a: Pick<SavedAccount, "displayName" | "username">): string {
  return a.displayName || a.username || "Hypefy account";
}
