"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Television, Plus } from "@phosphor-icons/react";
import { createClient } from "@/lib/supabase/client";
import { BLANK_POSTER } from "@/lib/blank-poster";
import { boardCover, type BoardItem } from "@/lib/showcase-cover";
import { colorHex, withStyleFallback } from "@/lib/showcase-style";
import { tolerate } from "@hypefy/core/query";

type Board = {
  id: string;
  title: string;
  cover: string | null;
  /** True when the cover is a video frame rather than an image. */
  coverIsVideo: boolean;
  count: number;
  /** The board's colour as a ring round the cover, when it has one. */
  ring: string | null;
  emoji: string | null;
};

/**
 * Showcase boards on a profile.
 *
 * This replaces a flat rail of everything pinned — every Shot with
 * in_showcase and every Show with is_showcase, in one undifferentiated row
 * you could neither name nor split. Boards are named groups, as many as you
 * like, and tapping one plays it through like a Show rather than opening a
 * single item and stopping.
 *
 * Squircles rather than the circles this pattern usually gets: circles are
 * for people in this app — every avatar is one — and a board is a place, not
 * a person.
 */
export function ShowcaseRail({
  userId,
  isOwn,
}: {
  userId: string;
  isOwn: boolean;
}) {
  const [boards, setBoards] = useState<Board[] | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let active = true;
    (async () => {
      // Colour and emoji come with 0229, run by hand; until then the read
      // is asked again without them and every cover draws as before.
      const res = await withStyleFallback((withStyle) =>
        supabase
          .from("showcases")
          .select(
            `id, title, cover_url, position, created_at,${withStyle ? " color, emoji," : ""} showcase_items(media_url, poster_url, position, created_at, shows(media_url), shots(media_url, poster_url))`,
          )
          .eq("user_id", userId)
          .order("position")
          .order("created_at"),
      );
      const data = tolerate(res, "showcase rail");

      if (!active) return;

      setBoards(
        ((data ?? []) as unknown as Record<string, unknown>[]).map((b) => {
          const items = (b.showcase_items ?? []) as BoardItem[];
          const { cover, coverIsVideo } = boardCover(b.cover_url as string | null, items);
          return {
            id: b.id as string,
            title: b.title as string,
            cover,
            coverIsVideo,
            count: items.length,
            ring: colorHex(b.color as string | null),
            emoji: (b.emoji as string | null) ?? null,
          };
        }),
      );
    })();
    return () => {
      active = false;
    };
  }, [userId]);

  if (!boards) return null;
  // Someone else's empty profile should not carry an empty heading; your own
  // should, because the heading is where you go to make the first one.
  if (boards.length === 0 && !isOwn) return null;

  return (
    <div className="mt-3 px-4" data-ph-row="showcase">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-faint">
        <Television size={14} weight="fill" />
        Showcase
      </p>

      <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
        {isOwn && (
          <Link
            href="/showcase/new"
            className="flex w-[56px] shrink-0 flex-col items-center gap-1.5"
          >
            <span className="flex h-[56px] w-[56px] items-center justify-center rounded-[18px] border-2 border-dashed border-border text-faint transition-colors active:border-accent active:text-accent">
              <Plus size={20} weight="bold" />
            </span>
            <span className="w-full truncate text-center text-[11px] font-semibold text-muted">
              New
            </span>
          </Link>
        )}

        {/* 56px: smaller than the 84px profile picture above it, so the
            boards sit under the person rather than competing with them
            (Naitik, 3 Dec 2026). Five fit across a 360px phone. */}
        {boards.map((b) => (
          <Link
            key={b.id}
            href={`/showcase/${b.id}`}
            className="flex w-[56px] shrink-0 flex-col items-center gap-1.5"
          >
            <span className="relative h-[56px] w-[56px] shrink-0">
            <span
              className="relative block h-full w-full overflow-hidden rounded-[18px] border border-border bg-surface"
              style={
                b.ring
                  ? { boxShadow: `0 0 0 2px var(--color-background), 0 0 0 3.5px ${b.ring}`, borderColor: "transparent" }
                  : undefined
              }
            >
              {b.cover ? (
                b.coverIsVideo ? (
                  // #t=0.1 forces a decoded frame; preload="metadata" alone is
                  // not obliged to produce one and Safari does not.
                  <video poster={BLANK_POSTER}
                    src={`${b.cover}#t=0.1`}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={b.cover}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                )
              ) : (
                // An empty board is a real state — you make one before you
                // fill it — so it gets the Showcase glyph rather than a blank
                // square that reads as a broken image.
                <span className="flex h-full w-full items-center justify-center text-faint">
                  <Television size={20} weight="fill" />
                </span>
              )}
            </span>
            {b.emoji && (
              <span
                aria-hidden
                className="absolute -bottom-1 -right-1 flex h-[22px] w-[22px] items-center justify-center rounded-[8px] border-2 border-background bg-elevated text-[11px] leading-none"
              >
                {b.emoji}
              </span>
            )}
            </span>
            <span className="w-full truncate text-center text-[11px] font-semibold text-foreground">
              {b.title}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
