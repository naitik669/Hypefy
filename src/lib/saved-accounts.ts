const KEY = "hypefy_accounts";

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

export function getSavedAccounts(): SavedAccount[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as SavedAccount[];
  } catch { return []; }
}

export function upsertSavedAccount(account: SavedAccount) {
  const list = getSavedAccounts();
  const idx = list.findIndex((a) => a.userId === account.userId);
  if (idx >= 0) list[idx] = account;
  else list.push(account);
  localStorage.setItem(KEY, JSON.stringify(list));
}

type SignedIn = {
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
 * Keep this session in the switcher, with who it belongs to.
 *
 * A profile that could not be read (offline, or a session that owes a
 * two-step code) says nothing about who they are, so what was known stays.
 * Writing the blanks used to turn a photo and a name into a letter and an
 * email address.
 */
export function saveSession(session: SignedIn, profile: SavedProfileRow): void {
  const known = getSavedAccounts().find((a) => a.userId === session.user.id);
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
  // Nothing moved: skip the write, so other tabs are not woken by a storage
  // event for an identical value.
  if (known && (Object.keys(next) as (keyof SavedAccount)[]).every((k) => next[k] === known[k])) return;
  upsertSavedAccount(next);
}

/**
 * What to call an account in a list. Never its email: that is how it signs
 * in, not who it is, and a list of accounts is often on show to other people.
 */
export function accountName(a: Pick<SavedAccount, "displayName" | "username">): string {
  return a.displayName || a.username || "Hypefy account";
}

export function removeSavedAccount(userId: string) {
  const list = getSavedAccounts().filter((a) => a.userId !== userId);
  localStorage.setItem(KEY, JSON.stringify(list));
}
