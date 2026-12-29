import type { ChatLevel } from "@hypefy/core/chat-lock";

/**
 * Tells the rest of the app which chats are locked, whenever the server says.
 *
 * A name read while a chat was open stays on screen after it is locked: in
 * the list behind the chat, in the hold menu, in a saved draft. Those places
 * listen here, so they let go at once and not when their own next read works.
 */
export type LevelNews = {
  levels: ReadonlyMap<string, ChatLevel>;
  /** You just moved a chat. False when the levels were only read. */
  moved: boolean;
};

const listeners = new Set<(news: LevelNews) => void>();

export function tellLevels(levels: ReadonlyMap<string, ChatLevel>, moved: boolean): void {
  for (const fn of [...listeners]) fn({ levels, moved });
}

export function onLevels(fn: (news: LevelNews) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The items whose chat is not known to be locked or hidden. The same array when nothing goes. */
export function openOnly<T>(items: T[], idOf: (item: T) => string | undefined, levels: ReadonlyMap<string, ChatLevel>): T[] {
  const left = items.filter((i) => (levels.get(idOf(i) ?? "") ?? "normal") === "normal");
  return left.length === items.length ? items : left;
}
