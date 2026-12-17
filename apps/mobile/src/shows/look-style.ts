import type { LookStyle } from "@hypefy/core/show-looks";

/**
 * A Show layer's look (core show-looks, the web's CSS) as React Native
 * styles. Pure, so the tests run every look through it.
 *
 * Translated one CSS property at a time, and only the subset the looks
 * use. Forced by the platform, and so drawn differently on the phone:
 * - backdropFilter (the frosted plate behind Night and Glass) is left
 *   out; the plate's own translucent colour is drawn, without the blur.
 * - WebkitTextStroke (the Outline text look) has no React Native
 *   equivalent; the words are drawn in the stroke's colour instead.
 * - text-shadow and box-shadow keep their first shadow only; a second,
 *   wider glow has nowhere to go on a single native shadow.
 * - a gradient background is returned as `gradient` for the caller to
 *   paint with react-native-svg; the angle is the looks' one, 135deg.
 */

export type Gradient = { from: string; to: string };

export type NativeBox = {
  style: Record<string, string | number | object>;
  gradient: Gradient | null;
  /** A corner given as a share of the box ("30%"), sized once the box is. */
  radiusShare: number | null;
};

export type NativeText = Record<string, string | number | object>;

const PX = /(-?\d*\.?\d+)px/g;

function px(v: string): number[] {
  return [...v.matchAll(PX)].map((m) => Number(m[1]));
}

/** "linear-gradient(135deg, #a, #b)" -> its two colours. */
export function gradientOf(background: string): Gradient | null {
  const m = background.match(/^linear-gradient\(\s*[^,]+,\s*([^,]+?)\s*,\s*([^,]+?)\s*\)$/);
  return m ? { from: m[1], to: m[2] } : null;
}

/** CSS padding shorthand (a number, or 1 to 4 px values) as RN padding. */
export function paddingOf(p: number | string): Record<string, number> {
  if (typeof p === "number") return { padding: p };
  const v = p.trim().split(/\s+/).map((s) => Number(s.replace("px", "")));
  const [t, r = t, b = t, l = r] = v;
  return { paddingTop: t, paddingRight: r, paddingBottom: b, paddingLeft: l };
}

/** "1px solid rgba(...)" -> width and colour. */
export function borderOf(border: string): { borderWidth: number; borderColor: string } | null {
  const m = border.match(/^(\d*\.?\d+)px\s+solid\s+(.+)$/);
  return m ? { borderWidth: Number(m[1]), borderColor: m[2].trim() } : null;
}

/** The first shadow of a CSS shadow list: "x y blur colour". */
export function shadowOf(shadow: string): { x: number; y: number; blur: number; color: string } | null {
  const first = shadow.split(/,(?![^(]*\))/)[0]?.trim();
  if (!first) return null;
  const color = first.match(/(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8})/)?.[1];
  const nums = px(first.replace(/(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8})/, ""));
  // "0 2px 14px": a bare 0 has no unit.
  const bare = first.replace(/(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8})/, "").trim().split(/\s+/).map((s) => Number(s.replace("px", "")));
  const [x, y, blur] = bare.length >= 3 ? bare : [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
  if (!color || [x, y, blur].some((n) => !Number.isFinite(n))) return null;
  return { x, y, blur, color };
}

/** A look's box (its `box`) as a native style, a gradient, and a share-sized corner. */
export function boxStyle(css: LookStyle): NativeBox {
  const style: NativeBox["style"] = {};
  let gradient: Gradient | null = null;
  let radiusShare: number | null = null;
  if (css.background) {
    gradient = gradientOf(css.background);
    if (!gradient) style.backgroundColor = css.background;
  }
  if (css.border) Object.assign(style, borderOf(css.border) ?? {});
  if (typeof css.borderRadius === "number") style.borderRadius = css.borderRadius;
  else if (typeof css.borderRadius === "string" && css.borderRadius.endsWith("%")) {
    radiusShare = Number(css.borderRadius.slice(0, -1)) / 100;
  }
  if (css.padding !== undefined) Object.assign(style, paddingOf(css.padding));
  if (css.width !== undefined) style.width = css.width;
  if (css.overflow) style.overflow = css.overflow;
  const shade = css.boxShadow ? shadowOf(css.boxShadow) : css.filter ? shadowOf(css.filter.replace(/^drop-shadow\((.*)\)$/, "$1")) : null;
  if (shade) {
    style.shadowColor = shade.color;
    style.shadowOffset = { width: shade.x, height: shade.y };
    style.shadowRadius = shade.blur / 2;
    style.shadowOpacity = 1;
  }
  return { style, gradient, radiusShare };
}

/** A look's words (its `title` or `sub`) as a native text style. */
export function textStyle(css: LookStyle): NativeText {
  const style: NativeText = {};
  if (css.color && css.color !== "transparent") style.color = css.color;
  // Outline: no stroke on native text, so the stroke's colour is the ink.
  if (css.WebkitTextStroke) {
    const colour = css.WebkitTextStroke.replace(/^\s*\d*\.?\d+px\s+/, "").trim();
    if (colour) style.color = colour;
  }
  if (css.textShadow) {
    const s = shadowOf(css.textShadow);
    if (s) {
      style.textShadowColor = s.color;
      style.textShadowOffset = { width: s.x, height: s.y };
      style.textShadowRadius = s.blur;
    }
  }
  if (css.background) {
    const g = gradientOf(css.background);
    style.backgroundColor = g ? g.from : css.background;
  }
  return style;
}

/**
 * A hex ink with an alpha byte, as the web writes `${look.ink}55`. A
 * colour that is not six-digit hex is returned as it is, rather than
 * turned into something that is not a colour.
 */
export function inkAlpha(hex: string, alpha: string): string {
  return /^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${alpha}` : hex;
}
