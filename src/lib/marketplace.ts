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

export type SortId = "featured" | "price-low" | "price-high" | "premium";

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

/** The shelves the chips across the top stand for. */
export type Shelf = "all" | "free" | "premium" | "yours";

export const SHELVES: { id: Shelf; label: string }[] = [
  { id: "all", label: "All" },
  { id: "free", label: "Free" },
  { id: "premium", label: "Premium" },
  { id: "yours", label: "Owned" },
];

export function isShelf(v: unknown): v is Shelf {
  return typeof v === "string" && SHELVES.some((s) => s.id === v);
}

/**
 * Does this belong on that shelf?
 *
 * "Yours" is everything you may use, which is not the same as everything you
 * have paid for: free items are everyone's, and Premium unlocks a shelf full
 * of them at once.
 */
export function onShelf(item: MarketItem, shelf: Shelf, owned: string[], isPremium: boolean): boolean {
  switch (shelf) {
    case "free":
      return item.tier === "free";
    case "premium":
      return item.tier === "premium";
    case "yours":
      return isOwned(item, owned, isPremium);
    default:
      return true;
  }
}

/** Items whose name matches what was typed. Empty words match everything. */
export function searchItems(items: MarketItem[], q: string): MarketItem[] {
  const term = q.trim().toLowerCase();
  if (!term) return items;
  return items.filter((i) => i.label.toLowerCase().includes(term) || i.category.includes(term));
}

export function filterAndSort(items: MarketItem[], category: Category | "all", sort: SortId): MarketItem[] {
  const list = category === "all" ? [...items] : items.filter((i) => i.category === category);
  const price = (i: MarketItem) => i.pricePaise ?? null;
  switch (sort) {
    case "price-low":
    case "price-high": {
      const dir = sort === "price-low" ? 1 : -1;
      // Priced items in price order; Premium items after them, in curated order.
      return list.sort((a, b) => {
        const pa = price(a);
        const pb = price(b);
        if (pa !== null && pb !== null) return (pa - pb) * dir || a.rank - b.rank;
        if (pa !== null) return -1;
        if (pb !== null) return 1;
        return a.rank - b.rank;
      });
    }
    case "premium":
      return list.sort((a, b) => Number(b.tier === "premium") - Number(a.tier === "premium") || a.rank - b.rank);
    default:
      return list.sort((a, b) => a.rank - b.rank);
  }
}

/** One true line about where an item goes: under its picture in the preview. */
export const WHERE: Record<Category, string> = {
  frame: "On your photo everywhere: posts, comments and chats.",
  name: "On your name, wherever it is written.",
  bubble: "On every message you send.",
  nameplate: "Behind your row in people's messages.",
};

const KIND: Record<Category, string> = {
  frame: "Frame",
  name: "Name",
  bubble: "Chat bubble",
  nameplate: "Nameplate",
};

/**
 * The quiet line under a tile's name. How you come by it, where that is
 * settled (free, owned, with Premium); for something with a price, which is
 * on the button already, what kind of thing it is.
 */
export function tileNote(item: MarketItem, owned: boolean): string {
  if (item.tier === "free") return "Free";
  if (owned) return "Owned";
  return item.tier === "premium" ? "With Premium" : KIND[item.category];
}

/** Is it already yours? */
export function isOwned(item: MarketItem, owned: string[], isPremium: boolean): boolean {
  return unlocked(item.tier, item.id, owned, isPremium);
}

// Moved to @hypefy/core/cosmetic-tiers so the Expo app's Your style uses the
// same rule; re-exported so callers did not have to change.
export { unlocked } from "@hypefy/core/cosmetic-tiers";

/**
 * The Marketplace as places: a home with one card per category, and a page
 * for each. The slug is what the address says (/marketplace/frames).
 *
 * `showcase` is the item the home shows large for the category — one real
 * thing from it, since a card with an icon says less than the thing itself.
 * `columns` is how roomy its shelf is on the desktop front: small square
 * things (3) go six to a shelf, wide things (2) go four. On a phone every
 * kind is two across, so a name and its button fit on one line.
 */
export type CategoryPage = {
  slug: string;
  category: Category;
  label: string;
  showcase: string;
  columns: 2 | 3;
};

export const CATEGORY_PAGES: CategoryPage[] = [
  { slug: "frames", category: "frame", label: "Frames", showcase: "deco-crown", columns: 3 },
  { slug: "bubbles", category: "bubble", label: "Chat bubbles", showcase: "bubble-sunset", columns: 2 },
  { slug: "names", category: "name", label: "Names", showcase: "font-script", columns: 3 },
  { slug: "nameplates", category: "nameplate", label: "Nameplates", showcase: "plate-city", columns: 2 },
];

export const categoryPage = (slug: string): CategoryPage | undefined =>
  CATEGORY_PAGES.find((c) => c.slug === slug);

/** The item a category shows on the home: its showcase, or its first if that has gone. */
export function showcaseOf(page: CategoryPage, items: MarketItem[]): MarketItem | undefined {
  const mine = items.filter((i) => i.category === page.category);
  return mine.find((i) => i.id === page.showcase) ?? mine[0];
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
 * One function, so the tile's small button and the preview's large one can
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
 * Where an item can be seen once it is yours, for the preview's switch. Only
 * places it really appears: a nameplate lives in the messages list and
 * nowhere else, so it gets one place and no switch.
 */
export type Place = "profile" | "chat" | "feed" | "inbox";

export function placesFor(category: Category): Place[] {
  switch (category) {
    case "frame":
      return ["profile", "chat"];
    case "name":
      return ["profile", "feed"];
    case "nameplate":
      return ["inbox"];
    default:
      return ["chat"];
  }
}

export const PLACE_LABEL: Record<Place, string> = {
  profile: "Profile",
  chat: "In chat",
  feed: "In feed",
  inbox: "Messages",
};

/**
 * The items either side of this one, for the row under the preview: two
 * before, itself, two after, wrapping round, so there is always something to
 * flick to. Fewer than five in a category gives each of them once.
 */
export function neighbours<T>(list: T[], index: number, reach = 2): T[] {
  const n = list.length;
  if (n === 0) return [];
  if (n <= reach * 2 + 1) return list;
  const out: T[] = [];
  for (let o = -reach; o <= reach; o++) out.push(list[(((index + o) % n) + n) % n]);
  return out;
}
