"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/Avatar";
import { FollowButton } from "@/components/profile/FollowButton";
import { suggestedPeople } from "@/lib/people-excluded";
import { tolerate } from "@hypefy/core/query";
import { asideShownOn, asideShowsSearch } from "@/lib/desktop-aside";

type Trend = { tag: string; recent: number };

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
 * decision would stick to whatever page the visit started on. When it
 * renders nothing, `[data-desktop-aside]` leaves the page and the column's
 * fixed surfaces re-centre (globals.css, --col-shift).
 */
export function DesktopAside({ currentUserId }: { currentUserId: string }) {
  const pathname = usePathname() ?? "";
  const shown = asideShownOn(pathname);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [trends, setTrends] = useState<Trend[] | null>(null);

  useEffect(() => {
    // Asked for once per visit, and only once the aside has been shown, so a
    // session that never opens a reading page never pays for the RPCs.
    if (!shown || people !== null) return;
    let active = true;
    const supabase = createClient();
    // Both optional: the aside is extras, so a failed read leaves its card
    // out rather than breaking the page — but logged, never silent.
    void suggestedPeople<Person>(supabase as never, 5).then((res) => {
      if (!active) return;
      const data = tolerate(res as { data: Person[] | null; error: unknown }, "aside people");
      setPeople((data ?? []).filter((p) => p.id !== currentUserId).slice(0, 4));
    });
    // Tags on posts in the last 24 hours, rising against the three days
    // before (get_trending_tags). Empty on a quiet day, and then the card
    // is simply not drawn — never a box that says nothing is trending.
    void supabase.rpc("get_trending_tags", { p_limit: 5 }).then((res) => {
      if (!active) return;
      const data = tolerate(res as { data: Trend[] | null; error: unknown }, "aside trending");
      setTrends((data ?? []).filter((t) => t.tag));
    });
    return () => {
      active = false;
    };
  }, [shown, people, currentUserId]);

  if (!shown) return null;

  return (
    <aside
      aria-label="More"
      data-desktop-aside
      className="sticky top-0 hidden h-dvh shrink-0 flex-col gap-4 overflow-y-auto border-l border-border/60 px-5 py-4 xl:flex"
      style={{ width: "var(--aside-w)" }}
    >
      {asideShowsSearch(pathname) && (
        <Link
          href="/search"
          className="flex h-11 items-center gap-2.5 rounded-full border border-border bg-surface px-4 text-sm text-faint transition-colors hover:border-white/20 hover:text-muted"
        >
          <Search size={17} strokeWidth={2.2} aria-hidden />
          Search Hypefy
        </Link>
      )}

      {trends && trends.length > 0 && (
        <section aria-labelledby="aside-trending" className="rounded-[20px] border border-border/60 p-4">
          <h2 id="aside-trending" className="mb-3 text-base font-extrabold">
            Trending
          </h2>
          <ul className="flex flex-col gap-1">
            {trends.map((t) => (
              <li key={t.tag}>
                <Link
                  href={`/tag/${encodeURIComponent(t.tag)}`}
                  className="-mx-2 block rounded-xl px-2 py-1.5 hover:bg-elevated/60"
                >
                  <span className="block text-sm font-bold">#{t.tag}</span>
                  <span className="block text-xs text-faint">
                    {t.recent === 1 ? "1 post today" : `${t.recent} posts today`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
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
