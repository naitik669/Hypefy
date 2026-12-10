"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { OptimizedImage } from "@/components/ui/OptimizedImage";
import { ItemDetailSheet } from "@/components/creator/ItemDetailSheet";
import { GridSkeleton } from "@/components/profile/ProfileGrids";
import { EmptyScene, ctaClass } from "@/components/empty/EmptyScene";
import { FrameArt } from "@/components/empty/scenes";
import { formatCount } from "@/lib/format";
import { haptics } from "@/lib/haptics";
import { num, type ItemRow } from "@hypefy/core/creator-content";
import { postThumbUrl } from "@hypefy/core/post-thumbs";
import {
  STUDIO_SORTS,
  sortStudio,
  studioFigures,
  tileCover,
  type StudioSort,
} from "@hypefy/core/studio";

/**
 * Studio: your own grid with how each thing did, on your own profile.
 *
 * Design D of the 8 Dec 2026 creator-insights canvas, picked by Naitik.
 * Tapping a tile opens the same "How it did" sheet as /creator's Content
 * list, so the two never disagree about a number.
 *
 * Every number here comes from creator_item_stats and creator_totals, which
 * filter on auth.uid() inside the database. This tab only ever appears on
 * your own profile, but that is presentation: the functions would return
 * nothing of anyone else's even if it were shown somewhere else.
 *
 * Not behind creator mode. Nobody had turned creator mode on when this was
 * built, so gating it would have shipped a tab no one sees.
 *
 * Web only for now: the Expo app is on hold ("make the webapp good first",
 * 26 Nov 2026), so it has no Studio tab yet. That is a deferral, not a
 * platform difference — parity is owed when the app resumes.
 */
export function StudioTab({ userId }: { userId: string }) {
  const supabase = createClient();
  const [items, setItems] = useState<ItemRow[] | null>(null);
  const [totals, setTotals] = useState<Record<string, unknown> | null>(null);
  const [followers, setFollowers] = useState<number | null>(null);
  const [by, setBy] = useState<StudioSort>("people");
  const [open, setOpen] = useState<ItemRow | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const [itemsRes, totalsRes, followersRes] = await Promise.all([
        supabase.rpc("creator_item_stats", { p_limit: 200 }),
        supabase.rpc("creator_totals"),
        supabase
          .from("follows")
          .select("id", { count: "exact", head: true })
          .eq("following_id", userId),
      ]);
      if (!live) return;
      setItems((itemsRes.data ?? []) as ItemRow[]);
      setTotals((totalsRes.data ?? null) as Record<string, unknown> | null);
      setFollowers(followersRes.count ?? null);
    })();
    return () => {
      live = false;
    };
  }, [supabase, userId]);

  const rows = useMemo(() => (items ? sortStudio(items, by) : null), [items, by]);
  const figures = studioFigures(totals, followers);

  if (rows === null) return <GridSkeleton />;

  if (rows.length === 0) {
    return (
      <EmptyScene
        art={<FrameArt />}
        title="Nothing to measure yet"
        text="Post something and how it does shows up here."
        cta={
          <Link href="/create/post" className={ctaClass}>
            Create a post
          </Link>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="mx-3 flex items-center gap-4 rounded-2xl border border-border bg-surface px-3.5 py-3">
        {figures.map((f) => (
          <div key={f.key} data-studio-figure={f.key}>
            <p className="text-xl font-extrabold tabular-nums leading-tight">{formatCount(f.value)}</p>
            <p className="text-[11px] font-semibold text-muted">{f.label}</p>
          </div>
        ))}
        <span className="flex-1" />
        <span className="self-center text-[11px] text-muted">All time</span>
      </div>

      <div className="mx-3 flex gap-1.5">
        {STUDIO_SORTS.map((s) => {
          const on = s.key === by;
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={on}
              data-studio-sort={s.key}
              onClick={() => {
                haptics.select();
                setBy(s.key);
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                on ? "bg-foreground text-background" : "bg-elevated text-foreground hover:bg-elevated/70"
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <ul className="grid grid-cols-3 gap-1.5 px-1.5 pb-10">
        {rows.map((row) => {
          const cover = tileCover(row, postThumbUrl);
          return (
            <li key={`${row.kind}-${row.id}`}>
              <button
                type="button"
                onClick={() => {
                  haptics.select();
                  setOpen(row);
                }}
                aria-label={`${row.kind === "shot" ? "Shot" : "Post"}: ${num(row.reach)} people, ${num(row.hypes)} hypes. Open how it did`}
                className="relative block aspect-[3/4] w-full overflow-hidden rounded-xl bg-surface"
              >
                {cover && <OptimizedImage src={cover} alt="" sizes="(max-width: 480px) 33vw, 160px" draggable={false} />}
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/60 to-transparent" />
                <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-xs font-extrabold text-white tabular-nums">
                  <UserRound size={13} strokeWidth={2.4} aria-hidden />
                  {formatCount(num(row.reach))}
                </span>
                <span className="absolute bottom-1.5 right-1.5 text-[11px] font-bold text-white/90 tabular-nums">
                  {formatCount(num(row.hypes))} hypes
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <ItemDetailSheet item={open} onClose={() => setOpen(null)} />
    </div>
  );
}
