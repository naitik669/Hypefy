import { inMessages } from "@hypefy/core/chat-lock";

/**
 * Locks the chats again when you walk away from them: the web's
 * VaultAutoLock, without React, so the tests drive it with their own clock.
 *
 * Unlocked chats stay unlocked while you are in Messages. Going anywhere
 * else in the app locks them, so does going from the Vault back to the
 * inbox, and so does coming back after more than 20 seconds away. The lock
 * itself is on the server (0115), which also ends an unlock by itself after
 * fifteen minutes.
 *
 * Two things the web does not need:
 * - Screens under the one in front stay mounted here, so a lock is told to
 *   them (`subscribe`) and they shut at once, without waiting for the server.
 * - Swiping the app away does not tell anyone, and people expect it to lock.
 *   So "something is unlocked" is also kept in a file (`flag`), and the next
 *   start locks before any door is asked about.
 */

/** Out of sight this long means the PIN again (web AWAY_MS). Choosing a photo hides the app too, so not at once. */
export const AWAY_MS = 20_000;
/** While unlocked and still in Messages, the server's 15 minutes are renewed this often. */
export const KEEP_OPEN_MS = 5 * 60 * 1000;

const VAULT_PATH = "/messages/vault";

/** Inside Messages. A chat's info page is under it on the web; here its address is its own. */
export function inChats(pathname: string): boolean {
  return inMessages(pathname) || pathname.startsWith("/chat-info/");
}

export type VaultLockDeps = {
  /** lock_vault; true when the server did it. */
  lock: () => Promise<boolean>;
  /** touch_vault. */
  touch: () => Promise<unknown>;
  flag: { read: () => Promise<boolean>; write: (open: boolean) => Promise<unknown> };
  now: () => number;
};

export function createVaultLock({ lock, touch, flag, now }: VaultLockDeps) {
  let open = false;
  /** Locked here, and the server has not yet said it did the same. */
  let owed = false;
  let path = "";
  let hiddenAt: number | null = null;
  let last: Promise<void> | null = null;
  const watchers = new Set<() => void>();

  const tell = () => {
    last = (last ?? Promise.resolve())
      .then(async () => {
        if (!owed) return;
        if (!(await lock())) return;
        owed = false;
        await flag.write(false);
      })
      .catch(() => undefined);
    return last;
  };

  // What the last run of the app left open.
  const started = flag
    .read()
    .catch(() => false)
    .then((left) => {
      if (left && !open) {
        owed = true;
        return tell();
      }
    });

  function shut() {
    if (!open) return;
    open = false;
    owed = true;
    for (const fn of watchers) fn();
    void tell();
  }

  return {
    /** The PIN was right, or something locked is on screen because it already had been. */
    opened() {
      open = true;
      owed = false;
      void flag.write(true).catch(() => undefined);
      // The answer came after they had already left Messages.
      if (path && !inChats(path)) shut();
    },
    isOpen: () => open,
    /**
     * Before asking the server about a door: true when its answer can be
     * used. False when a lock it was told of never arrived, and then
     * everything locked is treated as shut whatever it says.
     */
    async settled(): Promise<boolean> {
      await started;
      if (owed) await tell();
      return !owed;
    },
    at(pathname: string) {
      const from = path;
      path = pathname;
      if (!inChats(pathname) || (from === VAULT_PATH && pathname === "/messages")) shut();
    },
    away() {
      hiddenAt ??= now();
    },
    back() {
      if (hiddenAt !== null && now() - hiddenAt > AWAY_MS) shut();
      hiddenAt = null;
    },
    keep() {
      if (open && inChats(path)) void touch().catch(() => undefined);
    },
    subscribe(fn: () => void): () => void {
      watchers.add(fn);
      return () => {
        watchers.delete(fn);
      };
    },
  };
}
