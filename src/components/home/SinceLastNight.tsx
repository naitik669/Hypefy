"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  NIGHT_COVER,
  NIGHT_COVERS,
  NIGHT_LINE,
  nightLabel,
  nightPhase,
  nightScrollFix,
  type NightPhase,
} from "@hypefy/core/since-last-night";
import { Avatar } from "@/components/ui/Avatar";
import { ShowsRow, readSeenShows, type Show } from "@/components/home/ShowsRow";

/**
 * The Shows at the top of Home, which get out of the way (his note 6).
 *
 * They used to sit there whether or not you cared, taking the top of every
 * screenful. Now they are the row while you are at the top, fold into a slim
 * line as you read on, leave the screen if you keep reading down, and come
 * back the moment you scroll up. Closing it, or having nothing new, ends it
 * for the session.
 *
 * What state it is in is worked out in core (nightPhase), which also says
 * how far to move the feed so that taking the line away does not drag what
 * you are reading up under your eyes.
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
      const fix = nightScrollFix(now.current.phase, next);
      now.current.phase = next;
      setPhase(next);
      // Keep the feed still under the line that just left or arrived.
      if (fix !== 0) window.scrollBy({ top: fix, behavior: "instant" as ScrollBehavior });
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

  if (phase === "gone" || phase === "away") return null;

  if (phase === "open") {
    return (
      <div data-night="open">
        <ShowsRow {...props} />
      </div>
    );
  }

  return (
    <div
      data-night="folded"
      // The browser's own scroll anchoring fights the correction above.
      className="sticky top-0 z-30 flex items-center gap-3 bg-background/95 px-4 backdrop-blur-xl [overflow-anchor:none]"
      style={{ height: NIGHT_LINE }}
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
  );
}
