"use client";

import { useId } from "react";

/**
 * Hypefy Verified Spark badge
 *
 * A ten-petalled blue flower with a four-point spark cut out of it. The
 * spark is a hole, not a white shape: whatever is behind the badge shows
 * through, the way other platforms knock their tick out of the colour.
 * Naitik picked this as option E from six drawn at real sizes on 1 Dec 2026.
 *
 * Why it is not the old seal: the badge was once an eight-pointed seal
 * around a five-pointed star, which is Instagram's silhouette, and at the
 * fourteen pixels it is drawn at the seal's points and the star's points
 * blurred into one another. This flower has ten shallow petals rather than
 * eight sharp ones, and a four-point spark has far fewer corners than a
 * star, so the two shapes stay apart when small.
 *
 * It is ONE path drawn even-odd: the flower, then the spark inside it. The
 * spark lies wholly inside the flower, so even-odd turns it into a hole.
 * One path rather than a mask because the same string has to draw in three
 * renderers (the browser, react-native-svg in the app, and the share-card
 * renderer), and even-odd is the one way of cutting a hole all three draw
 * alike. The spark's tips are rounded by arcs written into the path, since
 * a stroke would paint the hole back in.
 *
 * Geometry, so it can be regenerated: flower r = R(1 + 0.07 cos 10t) with
 * R = 11 / 1.07, petals starting at the top, sampled 40 times and joined
 * with Catmull-Rom curves; spark tips at r 6.4 and valleys at r 1.92,
 * grown outward by 0.45 with round tips.
 */

/**
 * Each badge gets its own gradient id (30 Dec 2026, from the Home audit).
 *
 * They used to share one — "the browser resolves each url(#…) to an
 * identical definition" — and that held only while the card carrying the
 * first definition was being drawn. The feed skips off-screen cards
 * (content-visibility: auto), so on a scrolled feed the shared definition
 * was in a card the browser had stopped drawing and every later badge
 * became a blank gap. A tester saw it on the second and third verified
 * posts and confirmed the cause by giving each badge its own id.
 *
 * useId is what makes that safe through hydration, and it is why this is a
 * client component. It is drawn inside client trees everywhere it is used;
 * the open-graph image draws its own copy of the path rather than importing
 * this, so nothing renders it where a hook cannot run.
 */
export function VerifiedStar({ className = "" }: { className?: string }) {
  const LIT = `hypefy-verified-lit-${useId()}`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-label="Verified Spark badge" role="img">
      <defs>
        {/* Light down the face of the badge: bright at the top, deep below. */}
        <linearGradient id={LIT} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6AA4FF" />
          <stop offset="1" stopColor="#1B48CC" />
        </linearGradient>
      </defs>

      <path
        d="M12 1C12.54 1 13.12 1.53 13.61 1.85C14.1 2.16 14.44 2.74 14.95 2.91C15.46 3.07 16.08 2.81 16.67 2.84C17.25 2.87 18.03 2.79 18.47 3.1C18.9 3.42 19.06 4.18 19.27 4.73C19.48 5.28 19.42 5.95 19.73 6.38C20.05 6.81 20.71 6.96 21.16 7.33C21.61 7.7 22.3 8.09 22.46 8.6C22.63 9.11 22.3 9.83 22.15 10.39C22 10.96 21.56 11.46 21.56 12C21.56 12.54 22 13.04 22.15 13.61C22.3 14.17 22.63 14.89 22.46 15.4C22.3 15.91 21.61 16.3 21.16 16.67C20.71 17.04 20.05 17.19 19.73 17.62C19.42 18.05 19.48 18.72 19.27 19.27C19.06 19.82 18.9 20.58 18.47 20.9C18.03 21.21 17.25 21.13 16.67 21.16C16.08 21.19 15.46 20.93 14.95 21.09C14.44 21.26 14.1 21.84 13.61 22.15C13.12 22.47 12.54 23 12 23C11.46 23 10.88 22.47 10.39 22.15C9.9 21.84 9.56 21.26 9.05 21.09C8.54 20.93 7.92 21.19 7.33 21.16C6.75 21.13 5.97 21.21 5.53 20.9C5.1 20.58 4.94 19.82 4.73 19.27C4.52 18.72 4.58 18.05 4.27 17.62C3.95 17.19 3.29 17.04 2.84 16.67C2.39 16.3 1.7 15.91 1.54 15.4C1.37 14.89 1.7 14.17 1.85 13.61C2 13.04 2.44 12.54 2.44 12C2.44 11.46 2 10.96 1.85 10.39C1.7 9.83 1.37 9.11 1.54 8.6C1.7 8.09 2.39 7.7 2.84 7.33C3.29 6.96 3.95 6.81 4.27 6.38C4.58 5.95 4.52 5.28 4.73 4.73C4.94 4.18 5.1 3.42 5.53 3.1C5.97 2.79 6.75 2.87 7.33 2.84C7.92 2.81 8.54 3.07 9.05 2.91C9.56 2.74 9.9 2.16 10.39 1.85C10.88 1.53 11.46 1 12 1Z M11.57 5.48A0.45 0.45 0 0 1 12.43 5.48L13.72 10.28L18.52 11.57A0.45 0.45 0 0 1 18.52 12.43L13.72 13.72L12.43 18.52A0.45 0.45 0 0 1 11.57 18.52L10.28 13.72L5.48 12.43A0.45 0.45 0 0 1 5.48 11.57L10.28 10.28Z"
        fill={`url(#${LIT})`}
        fillRule="evenodd"
      />
    </svg>
  );
}
