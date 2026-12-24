/**
 * The rules live in @hypefy/core/chat-lock, shared with the phone. What is
 * left here is the browser's own half: remembering, for this tab, that
 * something is unlocked.
 */
export * from "@hypefy/core/chat-lock";

/** Set while something is unlocked, so "lock on leaving" is one call, not one per page. */
const OPEN_FLAG = "hypefy.vault.open";

export function markVaultOpen() {
  try {
    sessionStorage.setItem(OPEN_FLAG, "1");
  } catch {
    /* private mode: the server's own expiry still locks it */
  }
}
export function vaultMarkedOpen(): boolean {
  try {
    return sessionStorage.getItem(OPEN_FLAG) === "1";
  } catch {
    return false;
  }
}
export function clearVaultOpen() {
  try {
    sessionStorage.removeItem(OPEN_FLAG);
  } catch {
    /* nothing to clear */
  }
}
