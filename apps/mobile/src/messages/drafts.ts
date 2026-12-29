import type { ChatLevel } from "@hypefy/core/chat-lock";

/**
 * What you had typed in a chat and not sent: the web's lib/chat-drafts,
 * per account and per chat, on this phone only.
 *
 * Forced difference: the web keeps each draft under its own localStorage
 * key. The phone has files, so they are one file, held in memory while the
 * app runs and written a moment after the typing stops. The file system is
 * passed in, so the tests drive it.
 *
 * Unlike the web, a locked or hidden chat has no draft here, and one it had
 * is deleted when it is locked: this file is not behind the PIN.
 */
export const DRAFTS_FILE = "chat-drafts.json";
/** The web's MAX_DRAFT, which is also the longest message the server takes. */
export const MAX_DRAFT = 4000;
export const SAVE_AFTER_MS = 400;

type Fs = { read(name: string): Promise<string | null>; write(name: string, text: string): Promise<void> };
type Kept = Record<string, Record<string, string>>;

function parse(raw: string | null): Kept {
  const out: Kept = {};
  try {
    const all: unknown = JSON.parse(raw ?? "{}");
    for (const [user, chats] of Object.entries((all ?? {}) as Record<string, unknown>)) {
      if (!chats || typeof chats !== "object") continue;
      out[user] = Object.fromEntries(Object.entries(chats).filter((e): e is [string, string] => typeof e[1] === "string"));
    }
  } catch {
    /* half written: no drafts, rather than a chat that cannot open */
  }
  return out;
}

export function createDrafts(fs: Fs) {
  let all: Kept = {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let saving: Promise<void> = Promise.resolve();
  /** Accounts signed out of, and chats that are locked: nothing more is kept for them. */
  const left = new Set<string>();
  const locked = new Set<string>();
  const at = (userId: string, chatId: string) => `${userId}:${chatId}`;

  // Every call waits for the file, in the order they were made.
  const ready = fs.read(DRAFTS_FILE).then(
    (raw) => void (all = parse(raw)),
    () => undefined,
  );

  function flush(): Promise<void> {
    return ready.then(() => {
      if (!timer) return saving;
      clearTimeout(timer);
      timer = null;
      const text = JSON.stringify(all);
      // One write at a time. A draft is a kindness, not a promise.
      saving = saving.then(() => fs.write(DRAFTS_FILE, text)).catch(() => undefined);
      return saving;
    });
  }

  function put(userId: string, chatId: string, text: string) {
    const kept = all[userId]?.[chatId] ?? "";
    // Nothing but spaces is nothing.
    const next = text.trim() ? text.slice(0, MAX_DRAFT) : "";
    if (next === kept) return;
    const mine = { ...all[userId] };
    if (next) mine[chatId] = next;
    else delete mine[chatId];
    all = { ...all, [userId]: mine };
    if (Object.keys(mine).length === 0) delete all[userId];
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void flush(), SAVE_AFTER_MS);
  }

  const mayKeep = (userId: string, chatId: string) => !left.has(userId) && !locked.has(at(userId, chatId));

  return {
    flush,
    read: (userId: string, chatId: string): Promise<string> => ready.then(() => all[userId]?.[chatId] ?? ""),
    /** Keep what is in the box; an empty box drops the draft. */
    write: (userId: string, chatId: string, text: string): Promise<void> =>
      ready.then(() => {
        if (mayKeep(userId, chatId)) put(userId, chatId, text);
      }),
    /** Keep `text` only where the draft is empty or still `was`: never over something newer. */
    swap: (userId: string, chatId: string, was: string, text: string): Promise<void> =>
      ready.then(() => {
        const kept = all[userId]?.[chatId] ?? "";
        if (mayKeep(userId, chatId) && (!kept || kept === was)) put(userId, chatId, text);
      }),
    signedIn: (userId: string): void => {
      left.delete(userId);
    },
    /** Signed out: this account's drafts go, at once. Other accounts on the phone keep theirs. */
    forgetAccount: (userId: string): Promise<void> => {
      left.add(userId);
      return ready.then(() => {
        for (const chatId of Object.keys(all[userId] ?? {})) put(userId, chatId, "");
        return flush();
      });
    },
    /** Which of this account's chats are locked, as the server says. */
    levels: (userId: string, levels: ReadonlyMap<string, ChatLevel>): Promise<void> => {
      const shut: string[] = [];
      for (const [chatId, level] of levels) {
        if (level === "normal") locked.delete(at(userId, chatId));
        else {
          locked.add(at(userId, chatId));
          shut.push(chatId);
        }
      }
      return ready.then(() => {
        for (const chatId of shut) put(userId, chatId, "");
        return flush();
      });
    },
  };
}

type Drafts = ReturnType<typeof createDrafts>;
type Auth = {
  onAuthStateChange(fn: (event: string, session: { user: { id: string } } | null) => void): {
    data: { subscription: { unsubscribe(): void } };
  };
};
type OnLevels = (fn: (news: { levels: ReadonlyMap<string, ChatLevel> }) => void) => () => void;

/**
 * Keeps the drafts to the rules above for as long as the app runs. Switching
 * account signs in to another without signing out of the first, so only a
 * real sign-out clears anything, and only for the account that left.
 */
export function keepDraftRules(auth: Auth, onLevels: OnLevels, drafts: Drafts): () => void {
  let user: string | null = null;
  const watch = auth.onAuthStateChange((event, session) => {
    if (session) {
      user = session.user.id;
      drafts.signedIn(user);
    } else if (event === "SIGNED_OUT" && user) {
      void drafts.forgetAccount(user);
      user = null;
    }
  });
  const stop = onLevels(({ levels }) => {
    if (user) void drafts.levels(user, levels);
  });
  return () => {
    watch.data.subscription.unsubscribe();
    stop();
  };
}
