/**
 * Who may wear which Premium and Shop item, shared by the website and the
 * Expo app. The database holds who owns what (public.products,
 * owns_product) under the same ids; this file holds the catalogue ids and
 * the wearing rule. How an item is DRAWN stays with each client: the web's
 * name faces are CSS variables (src/lib/cosmetics.ts), the phone's are
 * bundled fonts.
 *
 * The rule for showing an item mirrors ownership: a Premium item shows while
 * its wearer has Premium, so a lapsed plan quietly drops back to plain; a
 * Shop item was bought and shows for good.
 */

export type Tier = "free" | "premium" | "shop";

export type NameGlow = { id: string; label: string; color: string; tier: Tier };

export const NAME_GLOWS: NameGlow[] = [
  { id: "glow-lime", label: "Lime", color: "#a3e635", tier: "premium" },
  { id: "glow-blue", label: "Blue", color: "#3897f0", tier: "premium" },
  { id: "glow-pink", label: "Pink", color: "#ff4fa3", tier: "premium" },
  { id: "glow-gold", label: "Gold", color: "#ffd000", tier: "premium" },
  { id: "glow-violet", label: "Violet", color: "#a855f7", tier: "premium" },
  { id: "glow-ice", label: "Ice", color: "#7dd3fc", tier: "premium" },
];

export type Decoration = { id: string; label: string; tier: Tier; pricePaise?: number };

/**
 * The frames still drawn by hand, which is now one.
 *
 * The other ten were retired when frames became something an admin can
 * upload: a catalogue only a developer could add to was the problem the
 * uploader exists to solve, and two ways of doing one thing is worse than
 * either. Their rows live on in `products` as inactive, so an id anyone
 * once wore still resolves to something.
 *
 * Uploaded frames are not listed here at all. They come from the database
 * through loadFrames(), and the two meet in one catalogue — see lib/frames.
 */
export const DECORATIONS: Decoration[] = [{ id: "deco-bolt", label: "Bolt", tier: "premium" }];

/** Whoever wears it: may this item be drawn? */
export function canShow(tier: Tier | undefined, isPremium: boolean): boolean {
  if (!tier) return false;
  return tier === "premium" ? isPremium : true;
}

export const findGlow = (id: string | null | undefined) => NAME_GLOWS.find((g) => g.id === id);
export const findDecoration = (id: string | null | undefined) => DECORATIONS.find((d) => d.id === id);


/**
 * The code-drawn decoration someone may wear right now, if any.
 *
 * Knows nothing about uploaded frames, which is why avatars no longer go
 * through it: AvatarFrame resolves the whole catalogue itself, from a
 * context the layout fills. Kept for the places that only deal in the
 * hand-drawn set, such as the style picker's own preview.
 */
export function visibleDecoration(
  p: { avatar_decoration?: string | null; is_premium?: boolean | null },
): string | null {
  const d = findDecoration(p.avatar_decoration);
  return d && canShow(d.tier, !!p.is_premium) ? d.id : null;
}

/** Columns every select that draws a name or avatar needs. */
export const COSMETIC_COLUMNS = "is_premium, name_font, name_glow, avatar_decoration";

/**
 * Whether someone may use an item. Mirrors owns_product (0090): free is
 * everyone's; Premium unlocks Premium items AND the Shop; a Shop item bought
 * outright stays yours without Premium.
 */
export function unlocked(tier: "free" | "premium" | "shop", id: string, owned: string[], isPremium: boolean): boolean {
  if (tier === "free") return true;
  if (tier === "premium") return isPremium;
  return isPremium || owned.includes(id);
}
