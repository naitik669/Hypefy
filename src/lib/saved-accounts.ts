import { upsert, withSession, type SavedAccount, type SavedProfileRow, type SignedIn } from "@hypefy/core/account-list";

export { SAVED_PROFILE_COLUMNS, accountName, type SavedAccount, type SavedProfileRow } from "@hypefy/core/account-list";

const KEY = "hypefy_accounts";

export function getSavedAccounts(): SavedAccount[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as SavedAccount[];
  } catch { return []; }
}

export function upsertSavedAccount(account: SavedAccount) {
  localStorage.setItem(KEY, JSON.stringify(upsert(getSavedAccounts(), account)));
}

/**
 * Keep this session in the switcher, with who it belongs to (core
 * account-list withSession has the rules). Nothing moved: skip the write,
 * so other tabs are not woken by a storage event for an identical value.
 */
export function saveSession(session: SignedIn, profile: SavedProfileRow): void {
  const next = withSession(getSavedAccounts(), session, profile);
  if (next) localStorage.setItem(KEY, JSON.stringify(next));
}

export function removeSavedAccount(userId: string) {
  const list = getSavedAccounts().filter((a) => a.userId !== userId);
  localStorage.setItem(KEY, JSON.stringify(list));
}
