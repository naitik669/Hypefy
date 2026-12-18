/**
 * Moved from src/components/diary/DiaryPage.tsx.
 */

/**
 * The colours you can give your Diary, a family to a line: neutrals, reds
 * and pinks, oranges and golds, greens, blues and teals, purples — eight
 * shades of each, running light to deep or round the family's hues so the
 * line reads as one sweep. You swipe the colour picker a line at a time, so
 * you look for "a blue" on the blue line, not among everything.
 *
 * "Ink", first of all, is the default page: the charcoal above, glowing
 * faintly in your own avatar hue. A colour with `hue2` is a blend, one ink
 * at the top running to the other at the foot; it sits on the line of the
 * colour it starts from. `lum` nudges a shade lighter or deeper.
 *
 * Every one is dark enough for white words — the page's lightness is set
 * below, not here. Keys are what the database stores (any lowercase word
 * will do there): changing a hue recolours every page in that colour, a
 * key removed falls back to Ink, and keys already in use must never be
 * renamed. Families can grow past eight into a second line of their own.
 */
const COLORS = [
  { key: "ink", label: "Ink", group: "neutral", hue: -1, sat: 0 },
  { key: "graphite", label: "Graphite", group: "neutral", hue: 220, sat: 8, lum: -3 },
  { key: "smoke", label: "Smoke", group: "neutral", hue: 250, sat: 12 },
  { key: "slate", label: "Slate", group: "neutral", hue: 215, sat: 22 },
  { key: "stone", label: "Stone", group: "neutral", hue: 40, sat: 10, lum: 2 },
  { key: "taupe", label: "Taupe", group: "neutral", hue: 20, sat: 16 },
  { key: "sand", label: "Sand", group: "neutral", hue: 36, sat: 30 },
  { key: "cocoa", label: "Cocoa", group: "neutral", hue: 22, sat: 30, lum: -4 },

  { key: "blush", label: "Blush", group: "red", hue: 344, sat: 42, lum: 4 },
  { key: "rose", label: "Rose", group: "red", hue: 338, sat: 52 },
  { key: "candy", label: "Candy", group: "red", hue: 330, sat: 54, hue2: 265 },
  { key: "magenta", label: "Magenta", group: "red", hue: 320, sat: 52 },
  { key: "berry", label: "Berry", group: "red", hue: 328, sat: 46, lum: -4 },
  { key: "wine", label: "Wine", group: "red", hue: 348, sat: 40 },
  { key: "ruby", label: "Ruby", group: "red", hue: 354, sat: 60, lum: -2 },
  { key: "crimson", label: "Crimson", group: "red", hue: 2, sat: 66 },

  { key: "sunset", label: "Sunset", group: "orange", hue: 14, sat: 62, hue2: 334 },
  { key: "ember", label: "Ember", group: "orange", hue: 16, sat: 62 },
  { key: "rust", label: "Rust", group: "orange", hue: 12, sat: 54, lum: -4 },
  { key: "clay", label: "Clay", group: "orange", hue: 18, sat: 32 },
  { key: "copper", label: "Copper", group: "orange", hue: 24, sat: 52 },
  { key: "flame", label: "Flame", group: "orange", hue: 42, sat: 66, hue2: 8 },
  { key: "amber", label: "Amber", group: "orange", hue: 36, sat: 64 },
  { key: "honey", label: "Honey", group: "orange", hue: 44, sat: 58, lum: 2 },

  { key: "zest", label: "Zest", group: "green", hue: 92, sat: 50, hue2: 168 },
  { key: "moss", label: "Moss", group: "green", hue: 82, sat: 48 },
  { key: "olive", label: "Olive", group: "green", hue: 64, sat: 26 },
  { key: "sage", label: "Sage", group: "green", hue: 150, sat: 20 },
  { key: "emerald", label: "Emerald", group: "green", hue: 145, sat: 56 },
  { key: "jade", label: "Jade", group: "green", hue: 162, sat: 48, lum: 2 },
  { key: "forest", label: "Forest", group: "green", hue: 152, sat: 42 },
  { key: "pine", label: "Pine", group: "green", hue: 166, sat: 40, lum: -5 },

  { key: "lagoon", label: "Lagoon", group: "blue", hue: 190, sat: 56, hue2: 150 },
  { key: "teal", label: "Teal", group: "blue", hue: 186, sat: 60 },
  { key: "petrol", label: "Petrol", group: "blue", hue: 198, sat: 50, lum: -4 },
  { key: "ocean", label: "Ocean", group: "blue", hue: 224, sat: 58, hue2: 186 },
  { key: "sky", label: "Sky", group: "blue", hue: 205, sat: 58, lum: 4 },
  { key: "denim", label: "Denim", group: "blue", hue: 214, sat: 36 },
  { key: "cobalt", label: "Cobalt", group: "blue", hue: 226, sat: 58 },
  { key: "navy", label: "Navy", group: "blue", hue: 230, sat: 50, lum: -6 },

  { key: "galaxy", label: "Galaxy", group: "purple", hue: 268, sat: 50, hue2: 222 },
  { key: "violet", label: "Violet", group: "purple", hue: 272, sat: 52 },
  { key: "lilac", label: "Lilac", group: "purple", hue: 262, sat: 30 },
  { key: "plum", label: "Plum", group: "purple", hue: 285, sat: 42 },
  { key: "grape", label: "Grape", group: "purple", hue: 290, sat: 46, lum: -4 },
  { key: "orchid", label: "Orchid", group: "purple", hue: 300, sat: 40, lum: 3 },
  { key: "mauve", label: "Mauve", group: "purple", hue: 318, sat: 24 },
  // Last, not first: it sets off teal, and at the front it read as a blue.
  { key: "aurora", label: "Aurora", group: "purple", hue: 172, sat: 54, hue2: 282 },
] as const;

export type DiaryColor = (typeof COLORS)[number]["key"];
export type ColorGroupKey = (typeof COLORS)[number]["group"];
export type ColorDef = {
  key: DiaryColor;
  label: string;
  group: ColorGroupKey;
  hue: number;
  sat: number;
  hue2?: number;
  lum?: number;
};

export const DIARY_COLORS: readonly ColorDef[] = COLORS;

/** The families, in order, each with its colours. */
export const COLOR_GROUPS: { key: ColorGroupKey; label: string; colors: ColorDef[] }[] = (
  [
    ["neutral", "Neutrals"],
    ["red", "Reds and pinks"],
    ["orange", "Oranges and golds"],
    ["green", "Greens"],
    ["blue", "Blues and teals"],
    ["purple", "Purples"],
  ] as const
).map(([key, label]) => ({ key, label, colors: DIARY_COLORS.filter((c) => c.group === key) }));
