import { inboxTitle, type InboxRow } from "./load";

/**
 * What the Messages screen shows, given the rows: the web's rules from
 * src/components/messages/MessagesInbox.tsx, without React so they can be
 * driven by a test.
 *
 * Not ported: the web also matches a search against message WORDS
 * (a server search, contentMatches); the phone matches names and usernames
 * only. Read state the web keeps in sessionStorage is not needed here: the
 * phone reloads the inbox each time Messages comes back into view.
 */

export type InboxTab = "all" | "unread" | "requests";

export type RowFilter = "groups" | "pinned" | "muted";

/** The filter menu under the sliders button, in the web's order and words. */
export const ROW_FILTERS: Record<RowFilter, { label: string; keep: (r: InboxRow) => boolean }> = {
  groups: { label: "Groups only", keep: (r) => r.type === "group" },
  pinned: { label: "Pinned", keep: (r) => r.pinned },
  muted: { label: "Muted", keep: (r) => r.muted },
};

/** Muted chats never count as unread: no badge, no Unread tab. */
export function isUnreadRow(r: InboxRow): boolean {
  return r.unread > 0 && !r.muted;
}

export function tabCounts(rows: InboxRow[]): { unread: number; requests: number } {
  return {
    unread: rows.filter((r) => isUnreadRow(r) && !r.isRequest).length,
    requests: rows.filter((r) => r.isRequest).length,
  };
}

/**
 * The rows under a tab, in the web's order: on All, pinned chats under
 * their heading, then unread, then the rest; other tabs keep load order.
 */
export function inboxSections(
  rows: InboxRow[],
  tab: InboxTab,
  filters: ReadonlySet<RowFilter>,
  q: string,
): { pinned: InboxRow[]; rest: InboxRow[] } {
  let list =
    tab === "unread"
      ? rows.filter((r) => isUnreadRow(r) && !r.isRequest)
      : tab === "requests"
        ? rows.filter((r) => r.isRequest)
        : rows.filter((r) => !r.isRequest);
  for (const f of filters) list = list.filter(ROW_FILTERS[f].keep);
  const query = q.trim().toLowerCase();
  if (query) {
    list = list.filter(
      (r) =>
        inboxTitle(r).toLowerCase().includes(query) ||
        (r.other?.username ?? "").toLowerCase().includes(query),
    );
  }
  if (tab !== "all") return { pinned: [], rest: list };
  return {
    pinned: list.filter((r) => r.pinned),
    rest: [
      ...list.filter((r) => isUnreadRow(r) && !r.pinned),
      ...list.filter((r) => !isUnreadRow(r) && !r.pinned),
    ],
  };
}

/** The count pill on a row: "1"–"9", then "9+". */
export function unreadBadge(count: number): string {
  return count > 9 ? "9+" : String(count);
}
