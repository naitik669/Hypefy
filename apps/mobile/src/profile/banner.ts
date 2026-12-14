import { isGifBanner } from "@hypefy/core/profile";

/**
 * The banner photo to draw, or null to draw the preset gradient.
 *
 * The web's ProfileBanner rule (src/components/profile/ProfileBanner.tsx):
 * an animated GIF banner is a Premium perk, so it shows only while its owner
 * has Premium, and a lapsed plan drops back to the gradient. A still photo
 * shows for everyone.
 */
export function bannerPhoto(url: string | null | undefined, isPremium: boolean | null | undefined): string | null {
  if (!url) return null;
  return !isGifBanner(url) || isPremium ? url : null;
}
