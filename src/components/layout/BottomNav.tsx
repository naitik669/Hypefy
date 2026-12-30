"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { activeTab, isTabRoot, tabOf, type Tab } from "@/lib/active-tab";
import {
  House,
  Chat,
  Lightning,
  Plus,
  ImageSquare,
  FilmSlate,
  Broadcast,
} from "@phosphor-icons/react";
import { Avatar } from "@/components/ui/Avatar";
import { AccountSwitchPad } from "@/components/layout/AccountSwitchPad";
import { createClient } from "@/lib/supabase/client";
import { useMembershipUpdate, useMessageInsert } from "@/components/messages/MessageStream";
import { haptics } from "@/lib/haptics";
import { NavHoldMenu, type HoldAction } from "@/components/layout/NavHoldMenu";
import { ChatHoldMenu } from "@/components/layout/ChatHoldMenu";
import { LibraryBig, Search, Settings, ShoppingBag } from "lucide-react";

/**
 * Shortcuts behind a hold on Home.
 *
 * Search first because it is the reason this exists: it had no icon
 * anywhere, then briefly had one wedged beside the wordmark, which read as
 * clutter. Ordered nearest-thumb-first: NavHoldMenu renders the stack in
 * reverse, so the first entry here is the one closest to the finger.
 */
/** How long the unread refetch waits, so a burst of messages is one query. */
const UNREAD_REFRESH_MS = 400;

const HOME_SHORTCUTS: HoldAction[] = [
  { icon: Search, label: "Search", href: "/search" },
  // Marketplace took Activity's place. Activity has the bell in the top bar,
  // with the unread count on it, so it was the entry here that already had a
  // permanent one — the same reason Discover came out. The Marketplace had no
  // route from the nav at all: you reached it through Settings, or from a
  // link inside Your style.
  { icon: ShoppingBag, label: "Marketplace", href: "/marketplace" },
  { icon: LibraryBig, label: "Library", href: "/library" },
  // Discover was here and came out: it has the compass in the top bar AND a
  // right-swipe from the feed, so it was the one entry with two other ways in.
  // Settings had none — it was buried behind the profile tab.
  { icon: Settings, label: "Settings", href: "/settings" },
];

/**
 * Solid glyphs, fixed at the weight the fan needs.
 *
 * Phosphor's, not lucide's: at 54px a hairline outline floats inside the
 * tile, and these four want the presence of a filled shape. Shot is the tab
 * bar's own Lightning — the fan and the tab it eventually lands on should not
 * disagree about what a Shot looks like — and Live is Broadcast, which draws
 * the signal leaving the device rather than a radio set.
 *
 * Post is one framed photo; Show is a clapperboard, the same film language the
 * Help glossary uses for it. A stack of cards was the first attempt and said
 * "a collection" rather than "a moment you record" — and it read too close to
 * the Post glyph beside it.
 */
const PostIcon = (p: { size?: number; className?: string }) => (
  <ImageSquare {...p} weight="fill" />
);
const ShotIcon = (p: { size?: number; className?: string }) => (
  <Lightning {...p} weight="fill" />
);
const ShowIcon = (p: { size?: number; className?: string }) => (
  <FilmSlate {...p} weight="fill" />
);
const LiveIcon = (p: { size?: number; className?: string }) => (
  <Broadcast {...p} weight="bold" />
);

/**
 * What (+) can make, fanned across the top of the button.
 *
 * Left to right, not nearest-thumb-first: an arc has no near end, and these
 * read in the order the create screen already lists them, so the two places
 * you choose a mode agree with each other.
 *
 * No colour at rest. Only the tile under your thumb takes the accent — the
 * same lime as the button you are still holding — and only Live goes red,
 * because it is the one option other people see the instant you let go.
 */
const CREATE_SHORTCUTS: HoldAction[] = [
  { icon: PostIcon, label: "Post", href: "/create/post" },
  { icon: ShotIcon, label: "Shot", href: "/create?mode=shot" },
  { icon: ShowIcon, label: "Show", href: "/create?mode=show" },
  { icon: LiveIcon, label: "Live", href: "/create?mode=live", tone: "danger" },
];

export function BottomNav({
  avatarUrl,
  avatarHue,
  displayName,
  currentUserId,
  initialUnreadMsgs = 0,
  lockedUnread = false,
}: {
  avatarUrl: string | null | undefined;
  avatarHue: number;
  displayName: string;
  currentUserId: string;
  initialUnreadMsgs?: number;
  /** Something unread in a locked or hidden chat: a dot, never a number. */
  lockedUnread?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [unreadMsgs, setUnreadMsgs] = useState(initialUnreadMsgs);
  /**
   * The last tab actually stood on, so a page opened from one keeps it lit.
   *
   * Adjusted during render rather than in an effect: the bar has to be
   * right on the first paint after a navigation, and an effect would light
   * the wrong tab for a frame. This is React's own pattern for state that
   * follows a prop — the extra render is immediate and nothing between
   * sees the stale value.
   *
   * A hard load starts from the path, which is right: a shared link has
   * nowhere to have come from.
   */
  const [seen, setSeen] = useState<{ path: string; tab: Tab | null }>(() => ({
    path: pathname,
    tab: tabOf(pathname),
  }));
  let from = seen.tab;
  if (seen.path !== pathname) {
    from = isTabRoot(pathname) ? tabOf(pathname) : seen.tab;
    setSeen({ path: pathname, tab: from });
  }
  const here = activeTab(pathname, from);

  const profileActive = here === "profile";
  const messagesActive = here === "messages";

  // Read inside the realtime handlers below, which are built once. The effect
  // deliberately does not depend on the pathname — rebuilding the channel on
  // every navigation would mean a resubscribe per page — so the handlers have
  // to read the current value rather than the one captured at subscribe time.
  const messagesActiveRef = useRef(messagesActive);
  useEffect(() => {
    messagesActiveRef.current = messagesActive;
  }, [messagesActive]);

  /**
   * Standing on /messages clears the badge.
   *
   * Adjusted during render, not in an effect — the same pattern `seen`
   * above uses, and for the same reason. As an effect this was a setState
   * called synchronously from one, which react-hooks flags: the bar renders
   * once with the old count, commits, then immediately renders again with
   * zero. On the tab you just opened, that is a badge that flashes the
   * number you came to clear.
   *
   * Guarded on the current value so it is not an unconditional setState in
   * render, which would loop. And genuinely state rather than a derived
   * `messagesActive ? 0 : unreadMsgs` — leaving the tab must not bring the
   * old number back, and refresh() deliberately skips while you are on it.
   */
  if (messagesActive && unreadMsgs !== 0) setUnreadMsgs(0);

  /**
   * Realtime: refetch the count when anything could have changed it.
   *
   * This used to do arithmetic — +1 per inserted message, -1 per last_read_at
   * update — and the two could not agree with the number on screen. The badge
   * counts CONVERSATIONS with something unread, skipping muted ones and ones
   * where you spoke last (unread_dm_count, 0046). So five messages in one
   * chat added five; a message in a muted chat added one; opening a thread
   * with five unread subtracted one. The errors accumulated for as long as the
   * app stayed open, in both directions, and only a reload cleared them.
   *
   * Asking the function is one cheap indexed call, and it is always right.
   */
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = useCallback(() => {
    // Coalesced: a burst of inserts in one chat is one query, not ten.
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      if (messagesActiveRef.current) return;
      void createClient()
        .rpc("unread_dm_count")
        .then(({ data, error }) => {
          if (error) return;
          setUnreadMsgs((data as number | null) ?? 0);
        });
    }, UNREAD_REFRESH_MS);
  }, []);

  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );

  // Rows come from the shell's one channel (MessageStream) rather than from a
  // second unfiltered subscription of this component's own.
  useMessageInsert((row) => {
    if (row.sender_id !== currentUserId && !messagesActiveRef.current) refresh();
  });
  // Opening, muting or archiving a thread all land here, and all three change
  // the answer.
  useMembershipUpdate(() => refresh());

  return (
    <>
      {/* lg:hidden — the side rail replaces this bar at desktop. Not
          cosmetic: --nav-space, the room every scroll container leaves below
          itself for this bar, is overridden to 0 at the same breakpoint. The
          two have to agree, or the bar sits over content that reserved
          nothing for it. See tests/responsive-shell.test.ts. */}
      <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto flex h-[var(--nav-h)] w-full app-column items-center justify-around border-t border-border/60 chrome-bar px-2 pb-[var(--sab)] lg:hidden">
        {/* Tap goes home; holding raises the shortcuts. Search lives here
            rather than as a second icon in the top bar, where it crowded the
            wordmark and looked bolted on. */}
        <NavHoldMenu actions={HOME_SHORTCUTS} label="Home shortcuts">
          <NavItem
            href="/home"
            label="Home"
            Icon={House}
            active={here === "home"}
            atRoot={pathname === "/home"}
          />
        </NavHoldMenu>

        {/* Messages with live unread badge. Holding raises the last few
            conversations — the third tab to use the gesture, so the whole nav
            bar now answers a hold with "where do you actually want to go". */}
        <ChatHoldMenu currentUserId={currentUserId}>
          <Link
            href="/messages"
            aria-label="Messages"
            onClick={() => haptics.tap()}
            className={`relative flex h-12 w-12 flex-col items-center justify-center gap-1 transition-[color,scale] duration-200 active:scale-90 ${
              messagesActive ? "text-foreground" : "text-faint hover:text-muted"
            }`}
          >
            {/* A speech bubble, not a paper plane: the plane reads as "send",
              which is one action inside a thread rather than the inbox itself.
              Plain Chat rather than a dotted variant — dots inside the bubble
              compete with the count sitting on its corner.

              The badge is positioned against this span, not the whole tab, so
              it lands on the bubble's corner instead of floating in the
              padding above it. */}
            <span className="relative flex items-center justify-center">
              <Chat
                size={26}
                weight={messagesActive ? "fill" : "regular"}
                className={`transition-transform duration-300 ${
                  messagesActive ? "-translate-y-0.5 scale-105" : ""
                }`}
              />
              {unreadMsgs > 0 && !messagesActive && (
                // Red, not accent: a count you have not read is an alert, and
                // the accent green is the same colour as the active-tab dot
                // right below it. The background-coloured ring cuts the bubble's
                // stroke away behind the badge so the two shapes stay readable
                // where they overlap.
                <span
                  // The locked dot below carries a label and this did not,
                  // so the count was announced as a bare "3" with nothing
                  // saying what of. An aria-label replaces the content for a
                  // screen reader, so the digits are not read twice.
                  //
                  // "conversations", not messages: the number is
                  // unread_dm_count(), which counts CONVERSATIONS with
                  // something unread — skipping muted ones and ones you
                  // spoke in last. Five messages in one chat is 1.
                  aria-label={`${unreadMsgs} unread ${unreadMsgs === 1 ? "conversation" : "conversations"}`}
                  data-unread-badge=""
                  className="absolute -right-2 -top-1.5 flex h-[18px] min-w-[18px] animate-react-pop items-center justify-center rounded-full bg-danger px-1 text-[10px] font-black leading-none text-white ring-[3px] ring-background"
                >
                  {unreadMsgs > 9 ? "9+" : unreadMsgs}
                </span>
              )}
              {/* Locked chats are left out of the number, which would point
                  at something the list does not show. A plain dot says only
                  that something, somewhere behind the PIN, is waiting. */}
              {lockedUnread && unreadMsgs === 0 && !messagesActive && (
                <span
                  data-locked-dot
                  aria-label="Unread in locked chats"
                  className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-accent ring-[3px] ring-background"
                />
              )}
            </span>
            <NavDot active={messagesActive} />
          </Link>
        </ChatHoldMenu>

        {/* center create. Tap opens the camera on Shot as it always has;
            holding fans out the four things it can make, so choosing Live or
            a text Post no longer means loading the camera first and switching
            away from it. */}
        <NavHoldMenu
          actions={CREATE_SHORTCUTS}
          label="What to create"
          layout="arc"
        >
          <button
            type="button"
            aria-label="Create"
           
            onClick={() => {
              haptics.tap();
              router.push("/create");
            }}
            className="flex h-11 w-[68px] -translate-y-1.5 items-center justify-center rounded-[20px] bg-accent text-accent-ink shadow-md transition-transform duration-200 will-change-transform hover:brightness-105 active:scale-90"
          >
            <span className="flex items-center justify-center">
              <Plus size={26} weight="bold" aria-hidden />
            </span>
          </button>
        </NavHoldMenu>

        <NavItem
          href="/shots"
          atRoot={pathname === "/shots"}
          label="Shots"
          Icon={Lightning}
          active={here === "shots"}
        />

        {/* Tap goes to the profile as always; holding raises the account
            switcher and the thumb picks from it without lifting. */}
        <AccountSwitchPad currentUserId={currentUserId}>
          <Link
            href="/profile"
            aria-label="Profile"
            onClick={() => haptics.tap()}
            className="flex h-12 w-12 flex-col items-center justify-center gap-1 transition-transform duration-200 active:scale-90"
          >
            <Avatar
              name={displayName}
              hue={avatarHue}
              src={avatarUrl ?? undefined}
              size={28}
              className={`rounded-[9px] transition-all duration-300 ${
                profileActive
                  ? "-translate-y-0.5 scale-105 opacity-100 brightness-100 ring-2 ring-accent/70"
                  : "opacity-80 brightness-90"
              }`}
            />
            <NavDot active={profileActive} />
          </Link>
        </AccountSwitchPad>
      </nav>
    </>
  );
}

type PhosphorIcon = typeof House;

function NavItem({
  href,
  label,
  Icon,
  active,
  atRoot = false,
}: {
  href: string;
  label: string;
  Icon: PhosphorIcon;
  active: boolean;
  /** Whether this tab's own page is what is on screen, not a page under it. */
  atRoot?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      data-nav-top={active && atRoot ? "" : undefined}
      onClick={(e) => {
        haptics.tap();
        // Home tapped while on Home did nothing at all, which the audit found
        // first: the app's own phone build goes to the top, and so does every
        // other app's. A page under the tab still navigates up to it.
        if (active && atRoot) {
          e.preventDefault();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }}
      className={`flex h-12 w-12 flex-col items-center justify-center gap-1 transition-[color,scale] duration-200 active:scale-90 ${
        active ? "text-foreground" : "text-faint hover:text-muted"
      }`}
    >
      <Icon
        size={26}
        weight={active ? "fill" : "regular"}
        className={`transition-transform duration-300 ${
          active ? "-translate-y-0.5 scale-105" : ""
        }`}
      />
      <NavDot active={active} />
    </Link>
  );
}

/** Active indicator — a tiny dot that grows into a short accent pill. */
function NavDot({ active }: { active: boolean }) {
  return (
    <span
      className={`h-1 rounded-full transition-all duration-300 ${
        active ? "w-4 bg-accent" : "w-1 bg-transparent"
      }`}
    />
  );
}
