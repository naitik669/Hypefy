import { Animated, StyleSheet } from "react-native";
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg";
import { useRehypeTurn } from "./motion/rehype-turn";
import { palette } from "./theme";

/**
 * Hypefy's own icons, the ones that are not Lucide or Phosphor.
 *
 * The web hand-draws these in `src/components/ui/`, so there is no package
 * to install — the geometry is the path data below, copied verbatim from
 * those components. `tests/mobile-glyphs.test.ts` asserts the web source
 * still contains each `d` string exactly, so a reshape on the site fails
 * the phone's test rather than quietly leaving two different stars.
 *
 * Copied by hand rather than generated, unlike the Phosphor set: there are
 * four path strings in total and they live in files this repo owns, where
 * the Phosphor data is 6 paths across a third-party package that gets
 * upgraded. A generator there is worth its weight; here it would be more
 * machinery than the job.
 *
 * All three are drawn on 24x24, like Lucide and unlike Phosphor's 256.
 */

const BOX = "0 0 24 24";

/**
 * The star. The web's default `fill` is "none" and `stroke` is
 * currentColor; the onboarding card uses it filled, as `fill-hype
 * text-hype`, which is both set to the same colour.
 */
export function HypeIcon({
  size = 24,
  color,
  fill = "none",
  strokeWidth = 2,
}: {
  size?: number;
  color: string;
  fill?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox={BOX}>
      <Path
        d="M12 2.4 L14.94 7.96 L21.13 9.03 L16.76 13.55 L17.64 19.77 L12 17 L6.36 19.77 L7.24 13.55 L2.87 9.03 L9.06 7.96 Z"
        fill={fill}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** The speech bubble. Stroked, never filled, in the web's usages. */
export function CommentIcon({
  size = 24,
  color,
  fill = "none",
  strokeWidth = 2,
}: {
  size?: number;
  color: string;
  fill?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox={BOX}>
      <Path
        d="M8.2 4 H15.8 A5.2 5.2 0 0 1 21 9.2 V12.3 A5.2 5.2 0 0 1 15.8 17.5 H11 L6.6 21 L7.6 17.5 H8.2 A5.2 5.2 0 0 1 3 12.3 V9.2 A5.2 5.2 0 0 1 8.2 4 Z"
        fill={fill}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/**
 * The share arrow.
 *
 * `ShareIcon.tsx` exports four glyphs that share one wrapper — Share, Send,
 * ShareNodes and Flip. This is the first, the two paths the wrapper draws
 * for `ShareIcon` itself. The web's stroke for the regular weight is 2.
 */
export function ShareIcon({
  size = 21,
  color,
  strokeWidth = 2,
}: {
  size?: number;
  color: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox={BOX} fill="none">
      <Path
        d="M13.5 3.5 21 10.5l-7.5 7"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M21 10.5H11c-4.5 0-8 3.6-8 8.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * The Verified Spark badge: a blue ten-petalled flower with a four-point
 * spark cut out of it, so what is behind the badge shows through the spark.
 *
 * Same single even-odd path as the web's VerifiedStar.tsx, copied verbatim
 * (tests/mobile-glyphs.test.ts holds the two together). The web file says
 * why it is one even-odd path rather than a mask: it is the one way of
 * cutting a hole that the browser, react-native-svg and the share-card
 * renderer all draw the same.
 *
 * The gradient id is fixed, as it is on the web — every badge draws the
 * same two stops, so sharing one definition is correct rather than a
 * shortcut.
 */
const VERIFIED_LIT = "hypefy-verified-lit";

export function VerifiedStar({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox={BOX} accessibilityLabel="Verified Spark badge">
      <Defs>
        {/* Light down the face of the badge: bright at the top, deep below. */}
        <LinearGradient id={VERIFIED_LIT} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#6AA4FF" />
          <Stop offset="1" stopColor="#1B48CC" />
        </LinearGradient>
      </Defs>

      <Path
        d="M12 1C12.54 1 13.12 1.53 13.61 1.85C14.1 2.16 14.44 2.74 14.95 2.91C15.46 3.07 16.08 2.81 16.67 2.84C17.25 2.87 18.03 2.79 18.47 3.1C18.9 3.42 19.06 4.18 19.27 4.73C19.48 5.28 19.42 5.95 19.73 6.38C20.05 6.81 20.71 6.96 21.16 7.33C21.61 7.7 22.3 8.09 22.46 8.6C22.63 9.11 22.3 9.83 22.15 10.39C22 10.96 21.56 11.46 21.56 12C21.56 12.54 22 13.04 22.15 13.61C22.3 14.17 22.63 14.89 22.46 15.4C22.3 15.91 21.61 16.3 21.16 16.67C20.71 17.04 20.05 17.19 19.73 17.62C19.42 18.05 19.48 18.72 19.27 19.27C19.06 19.82 18.9 20.58 18.47 20.9C18.03 21.21 17.25 21.13 16.67 21.16C16.08 21.19 15.46 20.93 14.95 21.09C14.44 21.26 14.1 21.84 13.61 22.15C13.12 22.47 12.54 23 12 23C11.46 23 10.88 22.47 10.39 22.15C9.9 21.84 9.56 21.26 9.05 21.09C8.54 20.93 7.92 21.19 7.33 21.16C6.75 21.13 5.97 21.21 5.53 20.9C5.1 20.58 4.94 19.82 4.73 19.27C4.52 18.72 4.58 18.05 4.27 17.62C3.95 17.19 3.29 17.04 2.84 16.67C2.39 16.3 1.7 15.91 1.54 15.4C1.37 14.89 1.7 14.17 1.85 13.61C2 13.04 2.44 12.54 2.44 12C2.44 11.46 2 10.96 1.85 10.39C1.7 9.83 1.37 9.11 1.54 8.6C1.7 8.09 2.39 7.7 2.84 7.33C3.29 6.96 3.95 6.81 4.27 6.38C4.58 5.95 4.52 5.28 4.73 4.73C4.94 4.18 5.1 3.42 5.53 3.1C5.97 2.79 6.75 2.87 7.33 2.84C7.92 2.81 8.54 3.07 9.05 2.91C9.56 2.74 9.9 2.16 10.39 1.85C10.88 1.53 11.46 1 12 1Z M11.57 5.48A0.45 0.45 0 0 1 12.43 5.48L13.72 10.28L18.52 11.57A0.45 0.45 0 0 1 18.52 12.43L13.72 13.72L12.43 18.52A0.45 0.45 0 0 1 11.57 18.52L10.28 13.72L5.48 12.43A0.45 0.45 0 0 1 5.48 11.57L10.28 10.28Z"
        fill={`url(#${VERIFIED_LIT})`}
        fillRule="evenodd"
      />
    </Svg>
  );
}

/**
 * The web's RehypeIcon (src/components/ui/RehypeIcon.tsx), path for path:
 * two arrows passing on. Stroke 2.2, 0.4 heavier when it is yours, and the
 * accent then.
 *
 * When it changes the arrows swap places, as on the web: each turns half way
 * round the loop, the second 40ms behind, and the whole mark swells; undone,
 * they turn a little back, dim and shrink. Each arrow is its own drawing so
 * it can turn on the native side, which a group inside one Svg cannot.
 */
export function RehypeIcon({ size = 22, active = false, color }: { size?: number; active?: boolean; color: string }) {
  const stroke = active ? palette.accent : color;
  const w = active ? 2.6 : 2.2;
  const { all, a, b } = useRehypeTurn(active);
  return (
    <Animated.View style={[{ width: size, height: size }, all]}>
      {[
        { turn: a, paths: ["M13 18H7a2 2 0 0 1-2-2V6", "m2 9 3-3 3 3"] },
        { turn: b, paths: ["M11 6h6a2 2 0 0 1 2 2v10", "m22 15-3 3-3-3"] },
      ].map(({ turn, paths }) => (
        <Animated.View key={paths[0]} style={[StyleSheet.absoluteFill, turn]}>
          <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
            {paths.map((d) => (
              <Path key={d} d={d} stroke={stroke} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
            ))}
          </Svg>
        </Animated.View>
      ))}
    </Animated.View>
  );
}

/**
 * Ghost Share's mark (web src/components/ui/GhostShareIcon.tsx): the share
 * arrow, its tail breaking into dashes and fading out. Drawn on 16x16, as
 * the web's.
 */
export function GhostShareIcon({ size = 20, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M2 13.2 L5.6 9.6" strokeDasharray="1.1 2.5" opacity={0.4} />
      <Path d="M7.2 8 L10 5.2" strokeDasharray="2 2.3" opacity={0.75} />
      <Path d="M9 2.8 H13.2 V7" />
      <Path d="M13.2 2.8 L11.4 4.6" />
    </Svg>
  );
}

/**
 * Spotlight's mark (web src/components/diary/SpotlightIcon.tsx): two pages
 * leaning on each other, the back one cut away where the front overlaps it,
 * the front one carrying a spark. One mask id per use is not needed here:
 * react-native-svg scopes ids to their own Svg.
 */
export function SpotlightIcon({ size = 24, strokeWidth = 2.3, color }: { size?: number; strokeWidth?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox={BOX} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Defs>
        <Mask id="spot" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <Rect width="24" height="24" fill="white" stroke="none" />
          <Rect x="9.4" y="3.4" width="11.2" height="15.2" rx="3.3" transform="rotate(9 15 11)" fill="black" stroke="black" strokeWidth={strokeWidth + 2.4} />
        </Mask>
      </Defs>
      <Rect x="3.3" y="5.6" width="10.6" height="14.4" rx="3.1" transform="rotate(-13 8.6 12.8)" mask="url(#spot)" />
      <Rect x="9.4" y="3.4" width="11.2" height="15.2" rx="3.3" transform="rotate(9 15 11)" />
      <G transform="rotate(9 15 11)">
        <Path d="M15 7.1 Q15.4 10.6 18.9 11 Q15.4 11.4 15 14.9 Q14.6 11.4 11.1 11 Q14.6 10.6 15 7.1 Z" fill={color} stroke={color} strokeWidth={0.8} />
      </G>
    </Svg>
  );
}
