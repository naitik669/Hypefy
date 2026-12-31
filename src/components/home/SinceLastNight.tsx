"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  NIGHT_COVER,
  NIGHT_COVERS,
  NIGHT_LINE,
  nightLabel,
  nightPhase,
  type NightPhase,
} from "@hypefy/core/since-last-night";
import { Avatar } from "@/components/ui/Avatar";
import { ShowsRow, readSeenShows, type Show } from "@/components/home/ShowsRow";

/**
 * The Shows at the top of Home, which get out of the way (his note 6).
 *
 * The row is always there, at the top of the feed, and scrolls away with
 * it as any row does. What changes is the slim line: while there are prints
 * you have not seen, scrolling past the row leaves that line over the top of
 * the feed, reading on down takes it away, and the first scroll back up
 * brings it back. Closing it, or having nothing new, means no line at all.
 *
 * Which of those it is in is worked out in core (nightPhase). The line is
 * drawn over the feed, never in it, so nothing underneath it ever moves.
 */
export function SinceLastNight(props: React.ComponentProps<typeof ShowsRow>) {
  const { shows, viewerId } = props;
  const [closed, setClosed] = useState(false);
  const [phase, setPhase] = useState<NightPhase>("open");
  const [fresh, setFresh] = useState<Show[]>(() => shows.filter((s) => !s.seen));
  // Read by the scroll handler, which is built once and must not be.
  const now = useRef({ phase: "open" as NightPhase, closed: false, count: fresh.length });
  useEffect(() => {
    now.current = { phase, closed, count: fresh.length };
  });

  /*
   * What this device has already watched lives in localStorage, so it cannot
   * be read while rendering on the server without the page hydrating into a
   * different row. It is read on the frame after mount instead.
   */
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const seen = readSeenShows(viewerId);
      setFresh(shows.filter((s) => !s.seen && !seen.has(s.latestId)));
    });
    return () => cancelAnimationFrame(frame);
  }, [shows, viewerId]);

  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    let queued = false;
    const read = () => {
      queued = false;
      const y = window.scrollY;
      const down = y > last;
      last = y;
      const next = nightPhase({ y, down }, { closed: now.current.closed, newCount: now.current.count });
      if (next === now.current.phase) return;
      now.current.phase = next;
      setPhase(next);
    };
    const onScroll = () => {
      // The flag, not the frame id, is what says one is already booked: a
      // frame that runs before the id has been assigned would otherwise
      // leave the id behind it and no further scroll would be read.
      if (queued) return;
      queued = true;
      frame = requestAnimationFrame(read);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    read();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  /*
   * The row itself is part of Home and never goes: it carries your own ring
   * and everyone you follow, new prints or not. Only the "since last night"
   * line folds and leaves. Shipped the other way on 30 Dec, which took the
   * Shows off Home on any day with nothing new, which is most days. The
   * phone has always drawn the row unconditionally and switched the line
   * alone, so this is the web catching up to it.
   *
   * The line is drawn over the feed rather than in it, as the phone draws
   * it, so putting it there and taking it away moves nothing underneath and
   * no scroll correction is needed.
   */
  return (
    <>
      <div data-night={phase}>
        <ShowsRow {...props} />
      </div>
      {phase === "folded" && (
        <div
          data-night-line
          className="app-column fixed inset-x-0 z-30 mx-auto flex items-center gap-3 border-b border-border/50 bg-background/95 px-4 backdrop-blur-xl"
          style={{ top: 0, height: NIGHT_LINE }}
        >
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
            aria-label={`${nightLabel(fresh.length)}. Open them`}
          >
            <span className="flex shrink-0 -space-x-2">
              {fresh.slice(0, NIGHT_COVERS).map((show) => (
                <span
                  key={show.id}
                  className="overflow-hidden rounded-[10px] ring-2 ring-background"
                  style={{ width: NIGHT_COVER.width, height: NIGHT_COVER.height }}
                >
                  <Avatar
                    name={show.name}
                    hue={show.hue}
                    src={show.avatar_url ?? undefined}
                    size={NIGHT_COVER.height}
                    className="h-full w-full rounded-none"
                  />
                </span>
              ))}
            </span>
            <span className="truncate text-[13px] font-semibold">{nightLabel(fresh.length)}</span>
            <span className="shrink-0 rounded-full bg-surface px-3 py-1 text-xs font-bold">See</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setClosed(true);
              setPhase("gone");
            }}
            aria-label="Close"
            className="shrink-0 text-faint hover:text-muted"
          >
            <X size={16} strokeWidth={2.5} />
          </button>
        </div>
      )}
    </>
  );
}
