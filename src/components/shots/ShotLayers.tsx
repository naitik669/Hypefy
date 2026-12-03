"use client";

import { useEffect, useRef, useState } from "react";
import { LayerStack } from "@/components/shows/LayerView";
import { shotFrame, shotLayers } from "@hypefy/core/shot-layers";

/**
 * The words and emoji on a Shot, drawn over its video.
 *
 * Laid out in a 9:16 box centred in whatever it is given, the same box the
 * editor arranges them in (ShowEditor with a clip), so a word put in the top
 * corner there is in the top corner here on any screen. Measured rather
 * than left to CSS because LayerStack scales everything from the box's
 * width in pixels.
 *
 * Never takes a tap: the video underneath owns tap to pause and double tap
 * to Hype, and nothing a Shot can carry is pressable.
 */
export function ShotLayers({
  layers,
  className = "absolute inset-0",
  style,
}: {
  /** The row's layers column, unread: shotLayers keeps only what a Shot can show. */
  layers: unknown;
  className?: string;
  style?: React.CSSProperties;
}) {
  const kept = shotLayers(layers);
  const outer = useRef<HTMLDivElement | null>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const some = kept.length > 0;

  useEffect(() => {
    const el = outer.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSpace((s) => (s.width === width && s.height === height ? s : { width, height }));
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [some]);

  if (!some) return null;
  const frame = shotFrame(space.width, space.height);
  return (
    <div ref={outer} className={`pointer-events-none flex items-center justify-center ${className}`} style={style} aria-hidden>
      <div className="relative shrink-0 overflow-hidden" style={{ width: frame.width, height: frame.height }}>
        <LayerStack layers={kept} frame={frame} />
      </div>
    </div>
  );
}
