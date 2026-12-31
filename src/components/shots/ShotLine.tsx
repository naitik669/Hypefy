"use client";

import Link from "next/link";
import { Music2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { soundTurn } from "@hypefy/core/shot-look";
import { soundHref } from "@/components/music/SoundPill";
import type { Track } from "@/lib/music";

/**
 * The one line under the name on a Shot: its caption, with the sound's name
 * taking the same place for a moment as the Shot arrives. The name used to
 * roll out of the disc over the caption; now nothing is ever drawn on top of
 * anything. It lies over the seek strip in a block that takes no presses, so
 * only what is showing asks for them back. The phone's is apps/mobile/src/shots/ShotLine.
 */
export function ShotLine({
  caption,
  track,
  active,
  open,
  onOpen,
}: {
  caption: string | null;
  track: Track;
  /** The Shot on screen: arriving is what introduces the sound. */
  active: boolean;
  /** The caption is opened in full. */
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const [turn, setTurn] = useState(false);
  const [long, setLong] = useState(false);
  const words = useRef<HTMLParagraphElement>(null);

  // The song's id, not the object: a re-render must not play it again.
  useEffect(() => {
    if (!active) return;
    const stop = soundTurn(setTurn);
    return () => {
      stop();
      setTurn(false);
    };
  }, [active, track.id]);

  useEffect(() => {
    const el = words.current;
    if (el && !open) setLong(el.scrollWidth - el.clientWidth > 2 || !!caption?.includes("\n"));
  }, [caption, open]);

  const sound = !caption || (turn && !open);
  const fade = "transition-opacity duration-200 motion-reduce:transition-none";
  return (
    <div className="grid min-h-5 text-sm leading-5 text-white">
      {caption && (
        <div
          data-shot-caption
          className={`col-start-1 row-start-1 min-w-0 ${open ? "" : "flex items-baseline gap-1.5"} ${fade} ${sound ? "opacity-0" : ""}`}
        >
          <p ref={words} className={`min-w-0 font-medium drop-shadow ${open ? "whitespace-pre-line break-words" : "truncate"}`}>
            {caption}
          </p>
          {(long || open) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(!open);
              }}
              className={`-my-3 shrink-0 py-3 pr-2 font-bold text-white/80 ${sound ? "" : "pointer-events-auto"}`}
            >
              {open ? "less" : "more"}
            </button>
          )}
        </div>
      )}
      <Link
        href={soundHref(track.id)}
        prefetch={false}
        data-shot-sound-line
        aria-hidden={!sound}
        tabIndex={sound ? undefined : -1}
        aria-label={`Sound: ${track.title}${track.artist ? ` by ${track.artist}` : ""}`}
        className={`col-start-1 row-start-1 -my-3 flex min-w-0 items-center gap-1.5 self-start py-3 ${fade} ${sound ? "pointer-events-auto" : "opacity-0"}`}
      >
        <Music2 size={15} strokeWidth={2.4} className="shrink-0" />
        <span className="truncate font-bold drop-shadow">
          {track.title}
          {track.artist && <span className="font-medium text-white/80"> · {track.artist}</span>}
        </span>
      </Link>
    </div>
  );
}
