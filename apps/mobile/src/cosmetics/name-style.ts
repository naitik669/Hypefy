import { canShow, findGlow } from "@hypefy/core/cosmetic-tiers";

/**
 * A name's Premium face and glow on the phone, by the web's rule
 * (src/lib/cosmetics.ts nameStyle): anything its wearer can no longer wear
 * is dropped, so a lapsed plan drops back to plain.
 *
 * The ids are the web's NAME_FONTS ids, and a test holds the two lists
 * equal. What differs is forced by the platform, and each is noted here:
 *
 * - The faces are bundled TTFs registered under `family`, not CSS
 *   variables (see name-font-assets.ts).
 * - CSS `font-size-adjust: 0.52` matches every face's lowercase height to
 *   0.52 of the font size. React Native has no font-size-adjust, so each
 *   face carries `scale`: 0.52 over that face's own x-height, measured from
 *   the OS/2 sxHeight of the very file bundled here. Same result, computed
 *   once instead of by the browser.
 * - The web's glow is two text shadows (6px at 80% and 16px at 50%).
 *   React Native draws one, so this is one at the midpoint radius and the
 *   stronger alpha.
 * - `color-mix(in srgb, glow 30%, #fff)` is worked out here as a hex.
 */

export type NameFace = {
  id: string;
  family: string;
  scale: number;
};

export const NAME_FACES: readonly NameFace[] = [
  { id: "font-script", family: "Pacifico-Regular", scale: 1.13 },
  { id: "font-block", family: "Bungee-Regular", scale: 1.04 },
  { id: "font-retro", family: "Righteous-Regular", scale: 0.989 },
  { id: "font-marker", family: "PermanentMarker-Regular", scale: 0.852 },
  { id: "font-pixel", family: "Silkscreen-Bold", scale: 1.04 },
  { id: "font-classic", family: "PlayfairDisplay-ExtraBoldItalic", scale: 1.012 },
];

/** Every name face is Premium on the web (NAME_FONTS tier), and here. */
const FACE_TIER = "premium" as const;

export type NameStyle = {
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: "normal";
  fontStyle?: "normal";
  lineHeight?: number;
  color?: string;
  textShadowColor?: string;
  textShadowRadius?: number;
  textShadowOffset?: { width: number; height: number };
};

/** `a` mixed into `b` at `share` of `a`, in sRGB, as #rrggbb. */
export function mixHex(a: string, b: string, share: number): string {
  const parse = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [parse(a), parse(b)];
  return (
    "#" +
    x
      .map((v, i) => Math.round(v * share + y[i] * (1 - share)))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * The style for someone's name at `size`, or null for plain.
 *
 * `facesReady` is false until the name faces have loaded: the face is left
 * out until then (the web's `display: swap`), while the glow, which needs no
 * file, shows at once.
 */
export function nameStyleFor(
  p: { name_font?: string | null; name_glow?: string | null; is_premium?: boolean | null } | null | undefined,
  size: number,
  facesReady: boolean,
): NameStyle | null {
  if (!p) return null;
  const premium = !!p.is_premium;
  const style: NameStyle = {};
  const face = NAME_FACES.find((f) => f.id === p.name_font);
  if (face && facesReady && canShow(FACE_TIER, premium)) {
    style.fontFamily = face.family;
    style.fontSize = Math.round(size * face.scale * 10) / 10;
    // Each file is one weight and slant, registered as its own family, so
    // asking for bold or italic on top would make Android fake it.
    style.fontWeight = "normal";
    style.fontStyle = "normal";
    // Script's loops would otherwise stretch the row they sit on.
    style.lineHeight = Math.round(size * 1.25);
  }
  const glow = findGlow(p.name_glow);
  if (glow && canShow(glow.tier, premium)) {
    style.color = mixHex(glow.color, "#ffffff", 0.3);
    style.textShadowColor = `${glow.color}cc`;
    style.textShadowRadius = 11;
    style.textShadowOffset = { width: 0, height: 0 };
  }
  return Object.keys(style).length ? style : null;
}
