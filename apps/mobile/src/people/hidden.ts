/**
 * Who you hid on the People page, remembered on this device — the web keeps
 * the same list in localStorage under "hypefy:people-hidden" (PeopleGrid).
 * Hiding someone is a preference, not a fact about them, so it stays on the
 * device on both clients.
 *
 * Forced difference: the phone has no localStorage. The list is a small
 * JSON file in the app's document folder; the file system is passed in so
 * the test drives it.
 */

export const HIDDEN_FILE = "people-hidden.json";

export type HiddenFs = {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
};

/** The stored text as ids: anything unreadable is nobody hidden (the web's parseHidden). */
export function parseHidden(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function readHidden(fs: HiddenFs): Promise<string[]> {
  try {
    return parseHidden(await fs.read(HIDDEN_FILE));
  } catch {
    return [];
  }
}

/** A failed write remembers nothing and breaks nothing, as on the web. */
export async function writeHidden(fs: HiddenFs, ids: string[]): Promise<void> {
  try {
    await fs.write(HIDDEN_FILE, JSON.stringify(ids));
  } catch {
    /* storage full or refused */
  }
}

export const PEOPLE_WORDS = {
  title: "Find your people to hype with!",
  sub: "Hypefy is better with your people.",
  emptyTitle: "You've seen everyone for now",
  emptyText: "New people show up here as they join and start hyping.",
  linkSub: "Swipe through people picked for you",
} as const;

/** "Show the one you hid" / "Show the 3 you hid". */
export function showHiddenLabel(n: number): string {
  return `Show the ${n === 1 ? "one" : n} you hid`;
}
