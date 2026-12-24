import { withSession, type SavedAccount, type SavedProfileRow, type SignedIn } from "@hypefy/core/account-list";

/**
 * The accounts kept on this phone for switching: the web's
 * src/lib/saved-accounts.ts, with the list in the Keystore (the same store
 * as the session, src/session-store.ts) instead of localStorage, because
 * every entry holds a refresh token. The folding rules are core's
 * account-list. The store and the auth client are passed in, so the tests
 * drive them.
 */
export const ACCOUNTS_KEY = "hypefy_accounts";

export type AccountStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export async function readSaved(store: AccountStore): Promise<SavedAccount[]> {
  try {
    const v: unknown = JSON.parse((await store.getItem(ACCOUNTS_KEY)) ?? "[]");
    return Array.isArray(v) ? (v.filter((a) => a && typeof a.userId === "string" && typeof a.refreshToken === "string") as SavedAccount[]) : [];
  } catch {
    return [];
  }
}

/** Keep this session in the list (web saveSession). Writes only when something moved. */
export async function keepSession(store: AccountStore, session: SignedIn, profile: SavedProfileRow): Promise<void> {
  const next = withSession(await readSaved(store), session, profile);
  if (next) await store.setItem(ACCOUNTS_KEY, JSON.stringify(next));
}

export async function forgetAccount(store: AccountStore, userId: string): Promise<void> {
  const list = await readSaved(store);
  await store.setItem(ACCOUNTS_KEY, JSON.stringify(list.filter((a) => a.userId !== userId)));
}

/** Everyone but you: switching to the account you are on does nothing. */
export function otherAccounts(list: SavedAccount[], currentUserId: string | null): SavedAccount[] {
  return list.filter((a) => a.userId !== currentUserId);
}

type Auth = {
  setSession(tokens: { access_token: string; refresh_token: string }): PromiseLike<{ error: unknown }>;
};

/**
 * Sign this phone in as a saved account (web switchToSavedAccount). A dead
 * refresh token drops the entry, rather than leaving a face that fails every
 * time it is chosen; the caller says so.
 */
export async function switchTo(auth: Auth, store: AccountStore, account: SavedAccount): Promise<"ok" | "expired"> {
  const { error } = await auth.setSession({ access_token: account.accessToken, refresh_token: account.refreshToken });
  if (error) {
    await forgetAccount(store, account.userId);
    return "expired";
  }
  return "ok";
}
