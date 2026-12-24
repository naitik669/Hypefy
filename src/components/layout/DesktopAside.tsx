"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/Avatar";
import { FollowButton } from "@/components/profile/FollowButton";
import { isExcludedPerson, suggestedPeople } from "@/lib/people-excluded";
import { FeedTabs } from "@/components/layout/FeedTabDropdown";
import { tolerate } from "@hypefy/core/query";
import { asideShownOn, asideShowsSearch, asideSpaceKeptOn, peopleNotFollowed, popularTags } from "@/lib/desktop-aside";

type Trend = { tag: string; recent: number };
/**
 * Three tags at first ("keep 3 tags at max and add see more option", 10 Dec),
 * and See more opens the card in place to ten at most ("see more ... should
 * expand and show 6-10 tags at max", 10 Dec). Show less folds it back.
 */
export const ASIDE_TAGS = 3;
export const ASIDE_TAGS_OPEN = 10;

/** "today" from get_trending_tags; "popular" from recent posts on a quiet day. */
type Trends = { kind: "today" | "popular"; items: { tag: string; count: number }[] };

type Person = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

/**
 * The right-hand column on a wide desktop, beside the feed.
 *
 * Web only, and a platform-forced difference from the Expo app: a phone has
 * no room beside its one column, so there is nothing to match. Everything in
 * it is reachable on the phone too — Search behind a hold on Home, people to
 * follow on Discover — it is only shown outright where the space exists.
 *
 * Rendered by the client from the pathname, not decided in the server
 * layout: the layout does not re-render on a client navigation, so a server
 * decision would stick to whatever page the visit started on. On pages with
 * nothing for it, it keeps an empty column of the same width, so nothing
 * moves between pages; only on the admin desk does `[data-desktop-aside]`
 * leave the page and the fixed surfaces re-centre (globals.css, --col-shift).
 */
export function DesktopAside({ currentUserId }: { currentUserId: string }) {
  const pathname = usePathname() ?? "";
  const shown = asideShownOn(pathname);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [trends, setTrends] = useState<Trends | null>(null);
  const [tagsOpen, setTagsOpen] = useState(false);

  useEffect(() => {
    // Asked for once per visit, and only once the aside has been shown, so a
    // session that never opens a reading page never pays for the reads.
    if (!shown || people !== null) return;
    let active = true;
    const supabase = createClient();
    // All optional: the aside is extras, so a failed read leaves its card
    // out rather than breaking the page — but logged, never silent.
    void (async () => {
      const res = await suggestedPeople<Person>(supabase as never, 5);
      let list = (tolerate(res as { data: Person[] | null; error: unknown }, "aside people") ?? []).filter(
        (p) => p.id !== currentUserId,
      );
      if (list.length === 0) {
        // Nobody from the RPC (it only offers friends of friends, followers
        // and shared interests): the newest profiles not followed yet.
        const [profiles, follows] = await Promise.all([
          supabase
            .from("profiles")
            .select("id, display_name, username, avatar_hue, avatar_url")
            .eq("profile_completed", true)
            .order("created_at", { ascending: false })
            .limit(40),
          supabase.from("follows").select("following_id").eq("follower_id", currentUserId).limit(1000),
        ]);
        const rows = tolerate(profiles as { data: Person[] | null; error: unknown }, "aside people fallback") ?? [];
        const followed = tolerate(follows as { data: { following_id: string }[] | null; error: unknown }, "aside follows") ?? [];
        list = peopleNotFollowed(rows, followed.map((f) => f.following_id), currentUserId, isExcludedPerson, 4);
      }
      if (active) setPeople(list.slice(0, 4));
    })();
    return () => {
      active = false;
    };
  }, [shown, people, currentUserId]);

  // Its own effect: beside the people read, whichever answered first
  // cancelled the other, and Trending went missing for the visit.
  useEffect(() => {
    if (!shown || trends !== null) return;
    let active = true;
    const supabase = createClient();
    // Tags on posts in the last 24 hours, rising against the three days
    // before (get_trending_tags). On a quiet day, the tags most used on recent
    // posts instead, titled as what they are, so the card is never empty
    // while anything has ever been tagged.
    void (async () => {
      const res = await supabase.rpc("get_trending_tags", { p_limit: ASIDE_TAGS_OPEN });
      const today = (tolerate(res as { data: Trend[] | null; error: unknown }, "aside trending") ?? []).filter((t) => t.tag);
      if (today.length > 0) {
        if (active) setTrends({ kind: "today", items: today.map((t) => ({ tag: t.tag, count: t.recent })) });
        return;
      }
      const posts = await supabase
        .from("posts")
        .select("hashtags")
        .is("removed_at", null)
        .order("created_at", { ascending: false })
        .limit(300);
      const rows = tolerate(posts as { data: { hashtags: string[] | null }[] | null; error: unknown }, "aside popular tags") ?? [];
      if (active) setTrends({ kind: "popular", items: popularTags(rows, ASIDE_TAGS_OPEN) });
    })();
    return () => {
      active = false;
    };
  }, [shown, trends, currentUserId]);

  if (!asideSpaceKeptOn(pathname)) return null;

  // An empty column on the pages with nothing for it, so the layout does not
  // move between pages (asideSpaceKeptOn). Still the marker --col-shift keys
  // on; no border, since there is nothing beside the column to divide off.
  // Clicks go through it: Settings pins its page under this column
  // (globals.css), and an invisible box over its switches ate them.
  if (!shown) {
    return (
      <div
        aria-hidden
        data-desktop-aside="empty"
        className="pointer-events-none sticky top-0 hidden h-dvh shrink-0 xl:block"
        style={{ width: "var(--aside-w)" }}
      />
    );
  }

  // No line down its left edge: space alone parts it from the feed (his
  // pick K2, 10 Dec).
  return (
    <aside
      aria-label="More"
      data-desktop-aside
      // No visible scrollbar (asked for on 3 Dec); it still scrolls by wheel,
      // trackpad and keyboard when the cards are taller than the window.
      className="sticky top-0 hidden h-dvh shrink-0 flex-col gap-4 overflow-y-auto px-5 py-4 [scrollbar-width:none] xl:flex [&::-webkit-scrollbar]:hidden"
      style={{ width: "var(--aside-w)" }}
    >
      {/* The feed switch, on Home only, at the top of this column (3a). Its
          own Suspense: it reads the URL's ?feed=, and a search-params read
          must not hold up the rest of the shell. */}
      {pathname === "/home" && (
        <Suspense fallback={null}>
          <FeedTabs variant="pill" />
        </Suspense>
      )}

      {asideShowsSearch(pathname) && (
        <Link
          href="/search"
          className="flex h-11 items-center gap-2.5 rounded-full border border-border bg-surface px-4 text-sm text-faint transition-colors hover:border-white/20 hover:text-muted"
        >
          <Search size={17} strokeWidth={2.2} aria-hidden />
          Search Hypefy
        </Link>
      )}

      {trends && trends.items.length > 0 && (
        <section aria-labelledby="aside-trending" className="rounded-[20px] border border-border/60 p-4">
          <h2 id="aside-trending" className="mb-3 text-base font-extrabold">
            {trends.kind === "today" ? "Trending" : "Popular tags"}
          </h2>
          <ul className="flex flex-col gap-1">
            {trends.items.slice(0, tagsOpen ? ASIDE_TAGS_OPEN : ASIDE_TAGS).map((t) => (
              <li key={t.tag}>
                <Link
                  href={`/tag/${encodeURIComponent(t.tag)}`}
                  className="-mx-2 block rounded-xl px-2 py-1.5 hover:bg-elevated/60"
                >
                  <span className="block text-sm font-bold">#{t.tag}</span>
                  <span className="block text-xs text-faint">
                    {t.count === 1 ? "1 post" : `${t.count} posts`}
                    {trends.kind === "today" ? " today" : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {/* Only when there is more to show; opens in place, no page change. */}
          {trends.items.length > ASIDE_TAGS && (
            <button
              type="button"
              aria-expanded={tagsOpen}
              onClick={() => setTagsOpen((o) => !o)}
              className="mt-3 block text-sm font-bold text-muted hover:text-foreground"
            >
              {tagsOpen ? "Show less" : "See more"}
            </button>
          )}
        </section>
      )}

      {people && people.length > 0 && (
        <section aria-labelledby="aside-people" className="rounded-[20px] border border-border/60 p-4">
          <h2 id="aside-people" className="mb-3 text-base font-extrabold">
            People to follow
          </h2>
          <ul className="flex flex-col gap-3">
            {people.map((p) => {
              const name = p.display_name || p.username || "Someone";
              return (
                <li key={p.id} className="flex items-center gap-3">
                  <Link
                    href={p.username ? `/u/${p.username}` : "/discover"}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-xl hover:opacity-80"
                  >
                    <Avatar name={name} hue={p.avatar_hue ?? 200} src={p.avatar_url ?? undefined} size={38} />
                    <span className="min-w-0 text-sm leading-tight">
                      <span className="block truncate font-bold">{name}</span>
                      {p.username && <span className="block truncate text-muted">@{p.username}</span>}
                    </span>
                  </Link>
                  <FollowButton targetUserId={p.id} initialFollowing={false} variant="mini" />
                </li>
              );
            })}
          </ul>
          <Link href="/discover" className="mt-3 block text-sm font-bold text-muted hover:text-foreground">
            See more on Discover
          </Link>
        </section>
      )}

      <nav aria-label="About" className="mt-auto flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs text-faint">
        <Link href="/help" className="hover:text-muted">Help</Link>
        <Link href="/terms" className="hover:text-muted">Terms</Link>
        <Link href="/privacy" className="hover:text-muted">Privacy</Link>
        <Link href="/guidelines" className="hover:text-muted">Guidelines</Link>
        <Link href="/grievance" className="hover:text-muted">Grievance</Link>
      </nav>
    </aside>
  );
}
