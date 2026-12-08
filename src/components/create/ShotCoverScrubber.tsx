"use client";

import { useEffect, useState } from "react";
import { extractStrip, type Frame } from "@/lib/video-frames";
import { clampCoverTime } from "@/lib/cover-time";

/**
 * Choose a Shot's cover by scrubbing the whole clip (asked for 8 Dec).
 *
 * This replaces, in the Shot editor, a strip of six frames to tap
 * (ShotCoverPicker). Six evenly spaced frames often missed the one moment
 * someone wanted. Now any
 * frame of the clip can be the cover: drag along the strip, and the big
 * player above holds on the frame under your finger (the editor seeks it
 * to `value`), so you see the cover at full size while choosing.
 *
 * The strip of thumbnails is only a map of the clip. The slider over it is
 * what is moved, in steps of a twentieth of a second, from the first frame
 * to the last, so the whole clip is reachable, not only the trimmed part.
 *
 * A native range input, so the keyboard and screen readers work, and the
 * same control on a phone and on desktop.
 */

/** Thumbnails in the strip behind the slider. A map, not the choices. */
const STRIP_FRAMES = 8;

export function ShotCoverScrubber({
  src,
  duration,
  value,
  onChange,
}: {
  /** Object URL of the clip. */
  src: string;
  /** The clip's full length in seconds. */
  duration: number;
  /** The chosen cover time in seconds, or null for not chosen yet. */
  value: number | null;
  onChange: (time: number) => void;
}) {
  const [frames, setFrames] = useState<Frame[]>([]);

  // A new clip remounts this (the editor keys it by src), so frames start empty.
  useEffect(() => {
    const signal = { cancelled: false };
    void extractStrip(
      src,
      STRIP_FRAMES,
      (f) => {
        if (!signal.cancelled) setFrames((prev) => [...prev, f].sort((a, b) => a.time - b.time));
      },
      signal,
    );
    return () => {
      signal.cancelled = true;
    };
  }, [src]);

  const at = clampCoverTime(value ?? 0, duration);
  const pct = duration > 0 ? (at / duration) * 100 : 0;

  return (
    <div className="mt-1" data-cover-scrubber>
      <p className="mb-2 text-[11px] text-white/55">Drag to pick any frame as your cover.</p>
      <div className="relative h-16 w-full overflow-hidden rounded-xl bg-white/[0.06]">
        <div className="absolute inset-0 flex" aria-hidden>
          {Array.from({ length: STRIP_FRAMES }).map((_, i) => {
            const f = frames[i];
            return f ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={f.time} src={f.url} alt="" className="h-full min-w-0 flex-1 object-cover opacity-70" draggable={false} />
            ) : (
              <div key={`ph-${i}`} className="skeleton h-full min-w-0 flex-1" />
            );
          })}
        </div>
        {/* Where the cover is: a white frame over the strip. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-9 -translate-x-1/2 rounded-lg border-[3px] border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
          style={{ left: `clamp(18px, ${pct}%, calc(100% - 18px))` }}
        />
        <input
          type="range"
          min={0}
          max={Math.max(duration, 0.05)}
          step={0.05}
          value={at}
          onChange={(e) => onChange(clampCoverTime(Number(e.target.value), duration))}
          aria-label="Cover frame"
          aria-valuetext={`${at.toFixed(1)} seconds`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
      <p className="mt-1.5 text-right text-[11px] tabular-nums text-white/55">
        {at.toFixed(1)}s of {duration.toFixed(1)}s
      </p>
    </div>
  );
}
