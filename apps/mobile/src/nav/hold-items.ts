import { accountName, type SavedAccount } from "@hypefy/core/account-list";
import type { HoldItem } from "./hold";

/**
 * What each tab's hold offers, from the web's BottomNav, ChatHoldMenu and
 * AccountSwitchPad. Each item carries where choosing it goes.
 */
export type Choice = HoldItem & { href?: string; account?: SavedAccount; chat?: string };

/**
 * Home's shortcuts (web HOME_SHORTCUTS), nearest the thumb first.
 *
 * Different from the web: no Marketplace. The phone app may not mention
 * buying (core feature registry: purchase is unmentionable on Android and
 * iOS), so its entry is left out and the rest keep their order.
 */
export const HOME_ITEMS: Choice[] = [
  { key: "search", label: "Search", icon: "search", href: "/search" },
  { key: "library", label: "Library", icon: "library", href: "/library" },
  { key: "settings", label: "Settings", icon: "settings", href: "/settings" },
];

/** The + button's fan (web CREATE_SHORTCUTS), left to right. */
export const CREATE_ITEMS: Choice[] = [
  { key: "post", label: "Post", icon: "post", href: "/create/post" },
  { key: "shot", label: "Shot", icon: "shot", href: "/create?mode=shot" },
  { key: "show", label: "Show", icon: "show", href: "/create?mode=show" },
  { key: "live", label: "Live", icon: "live", href: "/create?mode=live", tone: "danger" },
];

/** How many chats the Messages hold shows (web MAX_RECENTS). */
export const MAX_RECENTS = 5;

type Row = {
  id: string;
  title: string | null;
  type: string | null;
  isRequest: boolean;
  pinned: boolean;
  unread: number;
  muted: boolean;
  last_message_at: string | null;
  other: { display_name: string | null; username: string | null; avatar_hue: number | null; avatar_url: string | null } | null;
};

/**
 * Your last few chats (web ChatHoldMenu): pins first, then the newest; no
 * requests, since a request is not a chat you have taken up. Locked and
 * hidden chats are not among them: loadInbox leaves them out.
 */
export function recentChats(rows: Row[]): Choice[] {
  const usable = rows.filter((r) => !r.isRequest);
  const pinned = usable.filter((r) => r.pinned);
  const rest = usable
    .filter((r) => !r.pinned)
    .sort((a, b) => (b.last_message_at ?? "").localeCompare(a.last_message_at ?? ""));
  return [...pinned, ...rest].slice(0, MAX_RECENTS).map((r) => {
    const name = r.title?.trim() || r.other?.display_name || r.other?.username || "Conversation";
    return {
      key: r.id,
      label: name,
      chat: r.id,
      avatar: { name, hue: r.other?.avatar_hue ?? 200, src: r.type === "group" ? null : (r.other?.avatar_url ?? null) },
      unread: r.muted ? 0 : r.unread,
    };
  });
}

/** The other accounts on this phone, then "Add account" (web AccountSwitchPad's +). */
export function accountItems(others: SavedAccount[]): Choice[] {
  return [
    ...others.slice(0, MAX_RECENTS).map((a) => ({
      key: a.userId,
      label: accountName(a),
      account: a,
      avatar: { name: accountName(a), hue: a.avatarHue ?? 200, src: a.avatarUrl },
    })),
    { key: "add", label: "Add account", icon: "add" as const, href: "/signin?add=1" },
  ];
}
