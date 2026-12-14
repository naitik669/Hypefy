import type { CSSProperties } from "react";

/**
 * How Premium and Shop items look on the web. The database holds who owns what
 * (public.products, owns_product) under the same ids; this file holds only
 * the drawing, so an id added here without a catalogue row can't be worn.
 *
 * The rule for showing an item mirrors ownership: a Premium item shows while
 * its wearer has Premium, so a lapsed plan quietly drops back to plain; a
 * Shop item was bought and shows for good.
 *
 * The name faces are loaded once in the root layout (see NAME_FONT_VARIABLES
 * there) and referenced here by CSS variable, which keeps this file plain
 * code that anything — tests included — can import.
 */

// Moved to @hypefy/core/cosmetic-tiers: the tiers, glows, decorations and the
// wearing rule, which the Expo app needs too. Re-exported so callers did not
// have to change; the module is the same code at a new address.
export * from "@hypefy/core/cosmetic-tiers";
import { canShow, findGlow, type Tier } from "@hypefy/core/cosmetic-tiers";

export type NameFont = { id: string; label: string; family: string; weight: number; italic?: boolean; tier: Tier };

export const NAME_FONTS: NameFont[] = [
  { id: "font-script", label: "Script", family: "var(--font-name-script), cursive", weight: 400, tier: "premium" },
  { id: "font-block", label: "Block", family: "var(--font-name-block), sans-serif", weight: 400, tier: "premium" },
  { id: "font-retro", label: "Retro", family: "var(--font-name-retro), sans-serif", weight: 400, tier: "premium" },
  { id: "font-marker", label: "Marker", family: "var(--font-name-marker), cursive", weight: 400, tier: "premium" },
  { id: "font-pixel", label: "Pixel", family: "var(--font-name-pixel), monospace", weight: 700, tier: "premium" },
  { id: "font-classic", label: "Classic", family: "var(--font-name-classic), serif", weight: 800, italic: true, tier: "premium" },
];

export const findFont = (id: string | null | undefined) => NAME_FONTS.find((f) => f.id === id);

/** Plus Jakarta Sans's x-height as a share of its size; every name face is matched to it. */
export const NAME_SIZE_ADJUST = "0.52";

/** The name's style for someone, with anything they can no longer wear dropped. */
export function nameStyle(
  p: { name_font?: string | null; name_glow?: string | null; is_premium?: boolean | null },
): CSSProperties | undefined {
  const premium = !!p.is_premium;
  const font = findFont(p.name_font);
  const glow = findGlow(p.name_glow);
  const style: CSSProperties = {};
  if (font && canShow(font.tier, premium)) {
    style.fontFamily = font.family;
    // Same size as the default font, whatever the face: font-size-adjust
    // matches every face's lowercase height to Plus Jakarta Sans's, so a
    // name never grows or shrinks when its font changes (or when the face
    // swaps in over its fallback as it loads).
    style.fontSizeAdjust = NAME_SIZE_ADJUST;
    // Tall faces (Script's loops) would otherwise stretch the line they sit on.
    style.lineHeight = "1";
    style.fontWeight = font.weight;
    if (font.italic) style.fontStyle = "italic";
    style.letterSpacing = "0.01em";
  }
  if (glow && canShow(glow.tier, premium)) {
    style.color = `color-mix(in srgb, ${glow.color} 30%, #ffffff)`;
    style.textShadow = `0 0 6px ${glow.color}cc, 0 0 16px ${glow.color}80`;
  }
  return Object.keys(style).length ? style : undefined;
}
