/**
 * What the two payment walls say, and which styles the Premium one lets you
 * try. Shared, so the website and the phone app cannot drift apart.
 *
 * Picked by Naitik on 29 Dec 2026: "Try it on" for Premium (your own profile,
 * restyled as you tap) and "See through it" for the badge (one giant spark).
 *
 * The price and the trial are arguments, not constants. The website charges
 * what PLANS says; in the app Google Play sets the price, and its rules want
 * the words on the wall to match its own payment sheet.
 */

/** The styles offered on the Premium wall. Every one comes with Premium. */
export const WALL_STYLES = {
  font: ["font-script", "font-block", "font-retro", "font-marker", "font-pixel", "font-classic"],
  glow: ["glow-lime", "glow-blue", "glow-pink", "glow-gold", "glow-violet", "glow-ice"],
  plate: ["plate-lime", "plate-petals", "plate-starfall", "plate-aurora"],
  bubble: ["bubble-neon", "bubble-pond", "bubble-berry", "bubble-sunset", "bubble-paper", "bubble-limepop"],
} as const;

export type WallTab = keyof typeof WALL_STYLES;
export type WallLook = Record<WallTab, string>;

export const WALL_TABS: { id: WallTab; label: string }[] = [
  { id: "font", label: "Font" },
  { id: "glow", label: "Glow" },
  { id: "plate", label: "Nameplate" },
  { id: "bubble", label: "Bubble" },
];

/** What you are wearing when the wall opens. */
export const WALL_START: WallLook = {
  font: "font-script",
  glow: "glow-pink",
  plate: "plate-starfall",
  bubble: "bubble-berry",
};

/** The frame on the photo throughout: there is only one drawn in code. */
export const WALL_FRAME = "deco-bolt";

/** What Premium adds beyond the four things you can try. */
export const PREMIUM_ALSO = "the Verified Spark badge, avatar frames, chat themes, a GIF banner and the whole Shop";

export const BADGE_PITCH = "A blue spark beside your name, everywhere on Hypefy.";
/** /terms says this too. A paid mark that read as an identity check would mislead. */
export const BADGE_HONESTY = "It shows you have a paid plan. It is not an identity check.";

const WHERE = "in Settings, under Subscription";

export type WallTerms = { lead: string; rest: string };

/**
 * The line above the buy button: what it costs, that it renews, and how to
 * stop it. `trialDays` is null for someone who has no trial to use.
 */
export function wallTerms(price: string, trialDays: number | null): WallTerms {
  if (!trialDays) {
    return {
      lead: `${price} a month.`,
      rest: `Renews on its own until you cancel, any time ${WHERE}.`,
    };
  }
  return {
    lead: `${trialDays} days free, then ${price} a month.`,
    rest: `Renews on its own until you cancel. Cancel before the ${trialDays} days end ${WHERE}, and you won’t be charged.`,
  };
}

export function premiumCta(trialDays: number | null): string {
  return trialDays ? `Start ${trialDays}-day free trial` : "Get Premium";
}
