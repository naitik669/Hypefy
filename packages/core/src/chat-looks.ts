import { canShow, type Tier } from "./cosmetic-tiers";

/*
 * Chat themes and bubble styles, moved from the web's src/lib/chat-themes
 * and src/lib/bubble-styles so the phone draws the same looks. How a look
 * is painted stays with each client: the web turns these strings into CSS
 * (bubbleCss), the phone into react-native-svg.
 */

/**
 * Chat themes: how a conversation's background and text bubbles look.
 * The database sells them under the same ids (public.products, kind
 * chat_theme) and stores the choice on the conversation, so everyone in the
 * chat sees it.
 *
 * Only text bubbles are themed. Photos, videos, voice notes and shared posts
 * keep their own look — a pink tint over someone's photo is not a theme.
 */

export type BubbleStyle = {
  background: string;
  color: string;
  /** Time and ticks inside the bubble. */
  meta: string;
  border?: string;
  boxShadow?: string;
  fontFamily?: string;
  /** A moving background (globals.css), switched off under reduced motion. */
  motion?: "drift" | "shimmer";
};

export type ChatTheme = {
  id: string;
  label: string;
  tier: Tier;
  pricePaise?: number;
  /** The chat's scrolling background. */
  background: string;
  mine: BubbleStyle;
  theirs: BubbleStyle;
  /** Drawn on the last bubble of each run (see ChatThemeDecor). */
  decor?: "pond" | "sakura" | "galaxy" | "sunset" | "arcade" | "candy";
  /** A slow effect over the chat background. */
  ambient?: "stars" | "rain";
};

export const CHAT_THEMES: ChatTheme[] = [
  {
    id: "theme-midnight",
    label: "Midnight",
    tier: "free",
    background: "linear-gradient(180deg, #0b0d1f 0%, #0a0a12 100%)",
    mine: { background: "#5b5bd6", color: "#ffffff", meta: "rgba(255,255,255,0.6)" },
    theirs: { background: "#1c1e36", color: "#e6e7ff", meta: "rgba(230,231,255,0.45)" },
  },
  {
    id: "theme-lime",
    label: "Lime",
    tier: "free",
    background: "radial-gradient(120% 60% at 50% 0%, rgba(163,230,53,0.10), transparent 70%), #0a0a0a",
    mine: { background: "#a3e635", color: "#10170a", meta: "rgba(16,23,10,0.5)" },
    theirs: { background: "#1a2310", color: "#eaffcf", meta: "rgba(234,255,207,0.45)" },
  },
  {
    id: "theme-ocean",
    label: "Ocean",
    tier: "free",
    background: "linear-gradient(180deg, #04202b 0%, #061318 100%)",
    mine: { background: "#0f766e", color: "#ffffff", meta: "rgba(255,255,255,0.65)" },
    theirs: { background: "#0e3340", color: "#d6f7ff", meta: "rgba(214,247,255,0.45)" },
  },
  {
    id: "theme-pond",
    label: "Pond",
    tier: "premium",
    background:
      "radial-gradient(90% 50% at 50% 100%, rgba(125,211,252,0.18), transparent 70%), linear-gradient(180deg, #071a2a 0%, #0a2238 100%)",
    mine: { background: "#b9e6fb", color: "#0b2233", meta: "rgba(11,34,51,0.5)", border: "2px solid #7cc8ec" },
    theirs: { background: "#e6f6fe", color: "#0b2233", meta: "rgba(11,34,51,0.45)", border: "2px solid #a7dbf3" },
    decor: "pond",
  },
  {
    id: "theme-sakura",
    label: "Sakura",
    tier: "premium",
    background: "linear-gradient(180deg, #1f0d17 0%, #140a10 100%)",
    mine: { background: "#ffb7d5", color: "#3a0e24", meta: "rgba(58,14,36,0.5)" },
    theirs: { background: "#fff0f6", color: "#3a0e24", meta: "rgba(58,14,36,0.45)" },
    decor: "sakura",
  },
  {
    id: "theme-galaxy",
    label: "Galaxy",
    tier: "premium",
    background:
      "radial-gradient(1.5px 1.5px at 20% 30%, #fff8, transparent), radial-gradient(1px 1px at 70% 60%, #fff6, transparent), radial-gradient(1.5px 1.5px at 40% 80%, #fff5, transparent), radial-gradient(80% 60% at 80% 0%, rgba(168,85,247,0.3), transparent 70%), #07051a",
    mine: { background: "linear-gradient(135deg, #7c3aed, #db2777)", color: "#ffffff", meta: "rgba(255,255,255,0.65)" },
    theirs: { background: "#1d1640", color: "#efe9ff", meta: "rgba(239,233,255,0.5)" },
    decor: "galaxy",
  },
  {
    id: "theme-sunset",
    label: "Sunset",
    tier: "premium",
    background: "linear-gradient(180deg, #2a1024 0%, #1a0b12 60%, #120808 100%)",
    mine: { background: "linear-gradient(135deg, #c2410c, #be123c)", color: "#ffffff", meta: "rgba(255,255,255,0.7)" },
    theirs: { background: "#3a1a22", color: "#ffe4d6", meta: "rgba(255,228,214,0.5)" },
    decor: "sunset",
  },
  {
    id: "theme-arcade",
    label: "Arcade",
    tier: "shop",
    pricePaise: 7900,
    background:
      "repeating-linear-gradient(0deg, transparent 0 23px, rgba(34,211,238,0.07) 23px 24px), repeating-linear-gradient(90deg, transparent 0 23px, rgba(34,211,238,0.07) 23px 24px), #05060a",
    mine: { background: "#0b1a10", color: "#86efac", meta: "rgba(134,239,172,0.55)", border: "2px solid #22c55e" },
    theirs: { background: "#0a1420", color: "#a5f3fc", meta: "rgba(165,243,252,0.5)", border: "2px solid #22d3ee" },
    decor: "arcade",
  },
  {
    id: "theme-candy",
    label: "Candy",
    tier: "shop",
    pricePaise: 7900,
    background: "linear-gradient(180deg, #1c0f24 0%, #120a18 100%)",
    mine: { background: "repeating-linear-gradient(135deg, #ff9ad5 0 10px, #ffb8e0 10px 20px)", color: "#3b0a2a", meta: "rgba(59,10,42,0.55)" },
    theirs: { background: "repeating-linear-gradient(135deg, #b8f2e6 0 10px, #d3f8f0 10px 20px)", color: "#073b33", meta: "rgba(7,59,51,0.5)" },
    decor: "candy",
  },
  {
    id: "theme-citynight",
    label: "City night",
    tier: "premium",
    background: "linear-gradient(180deg, #0f172a 0%, #1e1b4b 100%)",
    mine: { background: "#4f46e5", color: "#ffffff", meta: "rgba(255,255,255,0.65)" },
    theirs: { background: "#312e81", color: "#e0e7ff", meta: "rgba(224,231,255,0.5)" },
    ambient: "stars",
  },
  {
    id: "theme-sunday",
    label: "Sunday",
    tier: "free",
    background: "#1c1917",
    mine: { background: "#fbbf24", color: "#422006", meta: "rgba(66,32,6,0.55)" },
    theirs: { background: "#44403c", color: "#fafaf9", meta: "rgba(250,250,249,0.5)" },
  },
  {
    id: "theme-matcha",
    label: "Matcha",
    tier: "premium",
    background: "linear-gradient(180deg, #0f2e1b 0%, #0a1f12 100%)",
    mine: { background: "#86efac", color: "#052e16", meta: "rgba(5,46,22,0.55)" },
    theirs: { background: "#dcfce7", color: "#14532d", meta: "rgba(20,83,45,0.5)" },
  },
  {
    id: "theme-monsoon",
    label: "Monsoon",
    tier: "shop",
    pricePaise: 7900,
    background: "linear-gradient(180deg, #0b1320 0%, #0f1e33 100%)",
    mine: { background: "#38bdf8", color: "#082f49", meta: "rgba(8,47,73,0.55)" },
    theirs: { background: "#1e3a5f", color: "#e0f2fe", meta: "rgba(224,242,254,0.5)" },
    ambient: "rain",
  },
  {
    id: "theme-void",
    label: "Void",
    tier: "free",
    background: "#000000",
    mine: { background: "#fafafa", color: "#0a0a0a", meta: "rgba(10,10,10,0.5)" },
    theirs: { background: "#171717", color: "#d4d4d4", meta: "rgba(212,212,212,0.45)" },
  },
  {
    id: "theme-lofi",
    label: "Lo-fi",
    tier: "premium",
    background: "linear-gradient(180deg, #2e1065 0%, #1e0b45 100%)",
    mine: { background: "#f0abfc", color: "#4a044e", meta: "rgba(74,4,78,0.55)" },
    theirs: { background: "#4c1d95", color: "#ede9fe", meta: "rgba(237,233,254,0.5)" },
  },
];

export function findChatTheme(id: string | null | undefined): ChatTheme | null {
  return CHAT_THEMES.find((t) => t.id === id) ?? null;
}

/**
 * Bubble styles: how one person's messages look, in every chat they're in.
 *
 * A chat theme belongs to the conversation; a bubble style belongs to the
 * sender. Where both apply, the sender's bubble wins for their own messages
 * and the theme keeps the background and everyone else's bubbles — so you
 * keep your look even in a friend's Pond chat.
 *
 * Sold by the database under the same ids (public.products, kind
 * bubble_style). Premium styles show while the sender has Premium.
 */

export type BubbleStyleDef = {
  id: string;
  label: string;
  tier: Tier;
  pricePaise?: number;
  bubble: BubbleStyle;
  decor?: ChatTheme["decor"];
};

export const BUBBLE_STYLES: BubbleStyleDef[] = [
  {
    id: "bubble-glass",
    label: "Glass",
    tier: "premium",
    bubble: { background: "#2b3140", color: "#f5f7ff", meta: "rgba(245,247,255,0.55)", border: "1px solid rgba(255,255,255,0.28)" },
  },
  {
    id: "bubble-neon",
    label: "Neon",
    tier: "premium",
    bubble: { background: "#0c1406", color: "#d9ff9e", meta: "rgba(217,255,158,0.55)", border: "2px solid #a3e635" },
  },
  {
    id: "bubble-sunset",
    label: "Sunset",
    tier: "premium",
    bubble: { background: "linear-gradient(135deg, #c2410c, #be123c)", color: "#ffffff", meta: "rgba(255,255,255,0.7)" },
    decor: "sunset",
  },
  {
    id: "bubble-pond",
    label: "Pond",
    tier: "premium",
    bubble: { background: "#b9e6fb", color: "#0b2233", meta: "rgba(11,34,51,0.5)", border: "2px solid #7cc8ec" },
    decor: "pond",
  },
  {
    id: "bubble-ink",
    label: "Ink",
    tier: "premium",
    bubble: { background: "#f4f1ea", color: "#1a1a1a", meta: "rgba(26,26,26,0.5)", border: "2px solid #1a1a1a" },
  },
  {
    id: "bubble-berry",
    label: "Berry",
    tier: "premium",
    bubble: { background: "linear-gradient(135deg, #7c3aed, #be185d)", color: "#ffffff", meta: "rgba(255,255,255,0.65)" },
    decor: "galaxy",
  },
  {
    id: "bubble-kawaii",
    label: "Kawaii",
    tier: "shop",
    pricePaise: 5900,
    bubble: { background: "repeating-linear-gradient(135deg, #ff9ad5 0 10px, #ffb8e0 10px 20px)", color: "#3b0a2a", meta: "rgba(59,10,42,0.55)" },
    decor: "candy",
  },
  {
    id: "bubble-pixel",
    label: "Pixel",
    tier: "shop",
    pricePaise: 5900,
    bubble: { background: "#0b1a10", color: "#86efac", meta: "rgba(134,239,172,0.55)", border: "2px solid #22c55e" },
    decor: "arcade",
  },
  {
    id: "bubble-gold",
    label: "Gold",
    tier: "shop",
    pricePaise: 5900,
    bubble: { background: "linear-gradient(135deg, #f5cf63, #c8911c)", color: "#2a1c03", meta: "rgba(42,28,3,0.55)", border: "1px solid #fff1a8" },
  },
  {
    id: "bubble-paper",
    label: "Paper",
    tier: "premium",
    bubble: { background: "#fafaf9", color: "#0a0a0a", meta: "rgba(10,10,10,0.45)" },
  },
  {
    id: "bubble-outline",
    label: "Outline",
    tier: "premium",
    bubble: { background: "#0a0a0a", color: "#f5f5f4", meta: "rgba(245,245,244,0.5)", border: "1.5px solid #f5f5f4" },
  },
  {
    id: "bubble-aurora",
    label: "Aurora",
    tier: "shop",
    pricePaise: 5900,
    bubble: {
      background: "linear-gradient(90deg, #0e7490, #7e22ce, #be123c, #0e7490)",
      color: "#ffffff",
      meta: "rgba(255,255,255,0.7)",
      motion: "drift",
    },
  },
  {
    id: "bubble-sticker",
    label: "Sticker",
    tier: "shop",
    pricePaise: 5900,
    bubble: { background: "#ffd000", color: "#2a2000", meta: "rgba(42,32,0,0.55)", border: "2.5px solid #2a2000", boxShadow: "3px 3px 0 #2a2000" },
  },
  {
    id: "bubble-terminal",
    label: "Terminal",
    tier: "premium",
    bubble: { background: "#052e16", color: "#86efac", meta: "rgba(134,239,172,0.5)", fontFamily: "ui-monospace, Menlo, Consolas, monospace" },
  },
  {
    id: "bubble-limepop",
    label: "Lime pop",
    tier: "premium",
    bubble: { background: "#a3e635", color: "#0a0a0a", meta: "rgba(10,10,10,0.5)" },
  },
  {
    id: "bubble-chrome",
    label: "Chrome",
    tier: "shop",
    pricePaise: 7900,
    bubble: {
      background: "linear-gradient(90deg, #1f1f1f 30%, #4b4b4b 50%, #1f1f1f 70%)",
      color: "#fafafa",
      meta: "rgba(250,250,250,0.55)",
      motion: "shimmer",
    },
  },
  {
    id: "bubble-stitch",
    label: "Stitch",
    tier: "shop",
    pricePaise: 5900,
    bubble: { background: "#ffe4ef", color: "#6b1840", meta: "rgba(107,24,64,0.5)", border: "2px dashed #ff7ab8" },
  },
];

export function findBubbleStyle(id: string | null | undefined): BubbleStyleDef | null {
  return BUBBLE_STYLES.find((b) => b.id === id) ?? null;
}

/** The bubble style someone may show right now, if any. */
export function visibleBubbleStyle(p: { bubble_style?: string | null; is_premium?: boolean | null }): string | null {
  const b = findBubbleStyle(p.bubble_style);
  return b && canShow(b.tier, !!p.is_premium) ? b.id : null;
}

/**
 * How one message's bubble looks: the sender's own style, else the chat
 * theme's side, else null for the app default.
 */
export function resolveBubble(opts: {
  mine: boolean;
  senderStyleId: string | null | undefined;
  theme: ChatTheme | null;
}): { bubble: BubbleStyle; decor?: ChatTheme["decor"] } | null {
  const own = findBubbleStyle(opts.senderStyleId);
  if (own) return { bubble: own.bubble, decor: own.decor };
  if (opts.theme) return { bubble: opts.mine ? opts.theme.mine : opts.theme.theirs, decor: opts.theme.decor };
  return null;
}
