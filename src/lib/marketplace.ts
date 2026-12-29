import { DECORATIONS, NAME_FONTS, NAME_GLOWS, type Tier } from "@/lib/cosmetics";
import { NAMEPLATES } from "@/lib/nameplates";
import { BUBBLE_STYLES } from "@/lib/bubble-styles";
import { FEATURES } from "@hypefy/core/feature-registry";
import { unlocked } from "@hypefy/core/cosmetic-tiers";

/**
 * Everything the Marketplace lists, in one shape, with the filter and sort
 * rules kept here as plain functions so they can be tested without a page.
 * Free chat themes aren't listed: there is nothing to get.
 */

export type Category = "frame" | "bubble" | "name" | "nameplate";

export type MarketItem = {
  id: string;
  label: string;
  category: Category;
  tier: Tier;
  /** Catalogue price in paise, for Shop items. */
  pricePaise?: number;
  /** Position in the curated order. */
  rank: number;
};

export function buildItems(
  prices: Record<string, number> = {},
  /** Frames that came from the uploader rather than from code. */
  uploaded: { id: string; label: string; tier: Tier }[] = [],
): MarketItem[] {
  let rank = 0;
  const item = (id: string, label: string, category: Category, tier: Tier): MarketItem => ({
    id,
    label,
    category,
    tier,
    ...(tier === "shop" && prices[id] ? { pricePaise: prices[id] } : {}),
    rank: rank++,
  });
  // Curated order for "Featured": the most visual things first.
  return [
    // Chat themes are not here. One belongs to a conversation rather than to
    // a person, so it is chosen in the chat it is for — the shop could sell
    // you one and then have nowhere to send you. See ChatThemePicker.
    ...DECORATIONS.map((d) => item(d.id, d.label, "frame", d.tier)),
    ...uploaded.map((d) => item(d.id, d.label, "frame", d.tier)),
    ...BUBBLE_STYLES.map((b) => item(b.id, b.label, "bubble", b.tier)),
    ...NAME_FONTS.map((f) => item(f.id, f.label, "name", f.tier)),
    ...NAME_GLOWS.map((g) => item(g.id, `${g.label} glow`, "name", g.tier)),
    ...NAMEPLATES.map((n) => item(n.id, n.label, "nameplate", n.tier)),
  ];
}

/** Items whose name matches what was typed. Empty words match everything. */
export function searchItems(items: MarketItem[], q: string): MarketItem[] {
  const term = q.trim().toLowerCase();
  if (!term) return items;
  return items.filter((i) => i.label.toLowerCase().includes(term) || i.category.includes(term));
}

const KIND: Record<WornColumn, string> = {
  avatar_decoration: "Frame",
  name_font: "Font",
  name_glow: "Glow",
  bubble_style: "Chat bubble",
  nameplate: "Nameplate",
};

/** Is it already yours? */
export function isOwned(item: MarketItem, owned: string[], isPremium: boolean): boolean {
  return unlocked(item.tier, item.id, owned, isPremium);
}

// Moved to @hypefy/core/cosmetic-tiers so the Expo app's Your style uses the
// same rule; re-exported so callers did not have to change.
export { unlocked } from "@hypefy/core/cosmetic-tiers";

/**
 * The Marketplace's tabs, one per thing you can wear, in the order drawn
 * (his pick "Try it on", 29 Dec). The slug is what the address says:
 * /marketplace/frames opens the same page with Frames already chosen.
 *
 * `showcase` is what the page puts on you when you open that tab's address
 * wearing nothing of the kind; without one, the first thing in it.
 */
export type MarketTab = { slug: string; column: WornColumn; label: string; showcase?: string };

export const MARKET_TABS: MarketTab[] = [
  { slug: "nameplates", column: "nameplate", label: "Nameplates", showcase: "plate-city" },
  { slug: "bubbles", column: "bubble_style", label: "Bubbles" },
  { slug: "names", column: "name_font", label: "Fonts" },
  { slug: "glows", column: "name_glow", label: "Glows" },
  { slug: "frames", column: "avatar_decoration", label: "Frames" },
];

export const marketTab = (slug: string): MarketTab | undefined => MARKET_TABS.find((t) => t.slug === slug);

export const inTab = (items: MarketItem[], tab: MarketTab): MarketItem[] =>
  items.filter((i) => wornColumn(i) === tab.column);

/** What is on you when a tab's page opens: what you wear, or the showcase. */
export function firstPick(items: MarketItem[], tab: MarketTab, worn: Worn): MarketItem | undefined {
  const mine = inTab(items, tab);
  return (
    mine.find((i) => i.id === worn[tab.column]) ?? mine.find((i) => i.id === tab.showcase) ?? mine[0]
  );
}

/**
 * The five things you can wear, as the columns on your profile that hold them.
 * One of each at a time: wearing a second frame replaces the first.
 */
export type WornColumn = "avatar_decoration" | "name_font" | "name_glow" | "bubble_style" | "nameplate";
export type Worn = Record<WornColumn, string | null>;

export const NOTHING_WORN: Worn = {
  avatar_decoration: null,
  name_font: null,
  name_glow: null,
  bubble_style: null,
  nameplate: null,
};

/** Where an item goes when worn. Null for a chat theme, which is not worn. */
export function wornColumn(item: MarketItem): WornColumn | null {
  switch (item.category) {
    case "frame":
      return "avatar_decoration";
    case "bubble":
      return "bubble_style";
    case "nameplate":
      return "nameplate";
    case "name":
      // A name has two parts worn separately: its face and its glow.
      return item.id.startsWith("glow-") ? "name_glow" : "name_font";
    default:
      return null;
  }
}

/** Is this item on right now? */
export function isWorn(item: MarketItem, worn: Worn): boolean {
  const column = wornColumn(item);
  return !!column && worn[column] === item.id;
}

/**
 * What the button on an item does, and says.
 *
 *   wear     it is yours and you are not wearing it: put it on, right here
 *   wearing  it is yours and it is on: take it off
 *   use      a chat theme you own: those are set from inside a chat
 *   premium  it comes with Premium, which you do not have: go and see Premium
 *   buy      it has a price and can be bought here
 *   blocked  it cannot be bought here: the app (the stores' rules), no price
 *            has been set yet, or this deployment cannot take payments
 *
 * One function, so the word on a tile and the button beside your preview can
 * never disagree about what happens when you tap.
 */
export type ItemAction =
  | { kind: "wear"; column: WornColumn }
  | { kind: "wearing"; column: WornColumn }
  | { kind: "use"; href: string }
  | { kind: "premium"; href: string }
  | { kind: "buy"; pricePaise: number }
  | { kind: "blocked"; why: "app" | "soon" };

export function itemAction(
  item: MarketItem,
  ctx: {
    owned: boolean;
    native: boolean;
    worn?: boolean;
    /** Can this deployment take a payment at all? Assumed so unless told. */
    configured?: boolean;
  },
): ItemAction {
  if (ctx.owned) {
    const column = wornColumn(item);
    // A chat theme belongs to one chat, not to you, so it has nowhere to be worn.
    if (!column) return { kind: "use", href: "/messages" };
    return { kind: ctx.worn ? "wearing" : "wear", column };
  }
  if (item.tier === "premium") return { kind: "premium", href: "/premium" };
  if (ctx.native) return { kind: "blocked", why: "app" };
  if (!item.pricePaise) return { kind: "blocked", why: "soon" };
  // No way to pay here yet. Said on the button, rather than offering a Buy
  // that answers "coming soon" after it is tapped.
  if (ctx.configured === false) return { kind: "blocked", why: "soon" };
  return { kind: "buy", pricePaise: item.pricePaise };
}

/**
 * Why an item cannot be bought here, in words.
 *
 * In the app this says only that, and nothing about where else it can be
 * bought: both stores refuse apps that point people at a purchase outside
 * their own billing, and the line used to send them to the website.
 */
export function blockedReason(why: "app" | "soon"): string {
  // The words for "app" are the registry's, not a second copy of them. The
  // line used to send people to the website and was changed because both
  // stores refuse that; a rule with store consequences should exist once.
  return why === "app" ? FEATURES.purchase.reason.androidNative : "Coming soon";
}

/**
 * How an item stands with you, in two lengths: the word on its tile, and the
 * line beside the one button. Both read the button's own action, so neither
 * can promise something the button does not do.
 */
export function standing(item: MarketItem, action: ItemAction, price: (paise: number) => string): { word: string; line: string } {
  const column = wornColumn(item);
  const kind = column ? KIND[column] : "Chat theme";
  switch (action.kind) {
    case "wearing":
      return { word: "Equipped", line: `${kind}, on you now` };
    case "wear":
    case "use":
      return item.tier === "free"
        ? { word: "Free", line: `${kind}, free for everyone` }
        : { word: "Owned", line: `${kind}, already yours` };
    case "premium":
      return { word: "Premium", line: "Comes with Premium" };
    case "buy":
      return { word: price(action.pricePaise), line: `${kind}, yours to keep` };
    default:
      return { word: item.pricePaise ? price(item.pricePaise) : "Soon", line: blockedReason(action.why) };
  }
}
