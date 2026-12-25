/**
 * Chat lock and the Vault: the small rules, kept where they can be tested.
 *
 *   normal   in the Messages list
 *   locked   behind the "Locked chats" row; the PIN opens it
 *   hidden   locked, and with no visible entry at all: the Vault
 *
 * A deterrent against someone holding your unlocked phone. It is not
 * encryption, and no screen may call it that.
 */

export type ChatLevel = "normal" | "locked" | "hidden";

export function levelOf(member: { locked_at?: string | null; hidden_at?: string | null }): ChatLevel {
  if (!member.locked_at) return "normal";
  return member.hidden_at ? "hidden" : "locked";
}

/** What Messages may know while locked: counts, and whether anything is unread. */
export type VaultOverview = { locked: number; hidden: number; unread: boolean; hasPin: boolean };

export const NO_VAULT: VaultOverview = { locked: 0, hidden: 0, unread: false, hasPin: false };

/** vault_overview() returns one row; a failed call is "nothing to show". */
export function toVaultOverview(data: unknown): VaultOverview {
  const row = (Array.isArray(data) ? data[0] : data) as
    | { locked?: number; hidden?: number; unread?: boolean; has_pin?: boolean }
    | null
    | undefined;
  if (!row) return NO_VAULT;
  return {
    locked: row.locked ?? 0,
    hidden: row.hidden ?? 0,
    unread: !!row.unread,
    hasPin: !!row.has_pin,
  };
}

/** A chat PIN chosen now is exactly this many digits (0117). The app lock's is its own. */
export const PIN_LENGTH = 4;
/** The longest a chat PIN chosen before then could be. */
export const OLD_PIN_MAX = 6;

/**
 * Could this search be the Vault PIN? Four digits, or up to six for a PIN
 * chosen before they became four. Anything else is only ever a search.
 */
export function looksLikePin(query: string): boolean {
  return /^[0-9]{4,6}$/.test(query.trim());
}

/**
 * How the pad should take a PIN, from what the server knows of its length
 * (chat_pin_places, 0118).
 *
 *   a number   that many places, sent on the last one
 *   null       an older PIN whose length was never recorded: six places and
 *              an Enter key, as the pad used to be, until it opens once
 */
export function padFor(places: number | null): { places: number; enter: boolean } {
  if (places === null) return { places: OLD_PIN_MAX, enter: true };
  return { places: Math.min(Math.max(places, PIN_LENGTH), OLD_PIN_MAX), enter: false };
}

/**
 * The "Locked chats" row shows itself when Messages opens, and goes away on
 * its own: at the first scroll or touch of the list, or after this long with
 * neither. It is a reminder that the door is there, not a fixture.
 */
export const LOCKED_ROW_LINGER_MS = 6500;

/**
 * Pull-and-hold. The pull has to be held at (nearly) its full stretch for
 * this long before the Vault opens; a pull that is let go sooner is an
 * ordinary refresh.
 */
export const VAULT_HOLD_MS = 600;

/**
 * Is this address inside Messages? Unlocked chats stay unlocked while you
 * are; leaving for any other part of the app locks them.
 */
export function inMessages(pathname: string | null | undefined): boolean {
  return !!pathname && (pathname === "/messages" || pathname.startsWith("/messages/"));
}

/**
 * What hiding a chat says the first time. The Vault has no button anywhere,
 * so without this the chat is simply gone: on 25 Dec 2026 its owner hid one,
 * went back to Messages and reported the Vault could not be reached.
 */
export const VAULT_HINT = {
  title: "Hidden in your Vault",
  intro: "Your Vault has no button. There are two ways to open it from Messages:",
  ways: [
    "Pull the list down and keep holding until the lock fills.",
    "Type your PIN into search, then press Enter or the search key.",
  ],
  again: "This is also written in Settings, under Privacy.",
  done: "Got it",
};

const HINT_KEY = "hypefy-vault-hint";
export type HintStore = { read(name: string): Promise<string | null>; write(name: string, text: string): Promise<unknown> };

/**
 * Is this the first chat hidden on this device? Says yes when it cannot
 * tell: hearing it twice costs a tap, never hearing it loses the chat.
 */
export async function firstHide(store: HintStore): Promise<boolean> {
  try {
    if ((await store.read(HINT_KEY)) !== null) return false;
    await store.write(HINT_KEY, "1");
  } catch {
    /* told again next time */
  }
  return true;
}
