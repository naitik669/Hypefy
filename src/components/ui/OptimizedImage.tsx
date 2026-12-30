"use client";

import { useCallback, useState } from "react";
import Image from "next/image";
import { ImageOff } from "lucide-react";
import { canOptimize } from "@/lib/image-hosts";


/**
 * Fill-mode image that optimises allowlisted hosts (resized srcset + WebP/AVIF)
 * and falls back to a plain lazy <img> for any other URL — so unexpected user
 * media never crashes the render. The parent must be `position: relative` with
 * a defined size (e.g. `relative aspect-square w-full`). Media blur-up: a
 * surface-colored placeholder sits behind, and the pixels settle in with a
 * short blur→sharp fade — no layout shift, no white flash.
 */
export function OptimizedImage({
  src,
  alt,
  sizes,
  className = "object-cover",
  draggable,
  priority,
}: {
  src: string;
  alt: string;
  sizes: string;
  className?: string;
  draggable?: boolean;
  priority?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  /*
   * A picture can be here before React is: the server's HTML starts it
   * loading, and a cached or quick one has fired its load event by the time
   * anything listens. That left Home's photos blank on some first loads.
   */
  const already = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth > 0) setLoaded(true);
  }, []);
  const loadCls = loaded ? "animate-img-in" : "opacity-0";

  /*
   * A failure has to show. The <img> waits at opacity 0 for onLoad, and on
   * an error onLoad never comes — so before this, a 404 or the optimiser's
   * 402 (1 Dec 2026) left an invisible picture over a grey placeholder with
   * nothing logged. Now the tile says it failed and the console says which
   * URL. tests/failed-image-visible.test.ts fires a real error event at it.
   */
  function fail() {
    console.warn(`[OptimizedImage] failed to load ${src}`);
    setFailed(true);
  }

  if (failed) {
    return (
      <span
        role="img"
        aria-label={`${alt} (couldn't load)`}
        data-image-state="failed"
        className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-surface text-xs text-muted"
      >
        <ImageOff aria-hidden className="h-5 w-5" />
        <span aria-hidden>Couldn&apos;t load</span>
      </span>
    );
  }

  return (
    <>
      {/* Placeholder behind the image — vanishes once pixels arrive */}
      {!loaded && <span aria-hidden className="absolute inset-0 bg-surface" />}
      {canOptimize(src) ? (
        <Image
          ref={already}
          src={src}
          alt={alt}
          fill
          sizes={sizes}
          className={`${className} ${loadCls}`}
          draggable={draggable}
          priority={priority}
          onLoad={() => setLoaded(true)}
          onError={fail}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={already}
          src={src}
          alt={alt}
          className={`absolute inset-0 h-full w-full ${className} ${loadCls}`}
          draggable={draggable}
          // The fallback has to honour priority too, or an LCP image on a
          // host next/image cannot optimise is lazy-loaded — the one case
          // where it matters most.
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={fail}
        />
      )}
    </>
  );
}
