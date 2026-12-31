import caveat from "../../assets/fonts/letters/Caveat-SemiBold.ttf";
import elite from "../../assets/fonts/letters/SpecialElite-Regular.ttf";

/**
 * The two faces a letter is written in, keyed by the family they register as.
 *
 * The same faces the website loads in src/app/layout.tsx — Caveat 600 for
 * the hand and Special Elite for the typewriter — so a letter reads the
 * same on both clients. "Classic" uses PlayfairDisplay-ExtraBoldItalic,
 * which the name faces already bundle, and "clean" is the app's own Plus
 * Jakarta Sans.
 *
 * Loaded on first use, like the name faces and for the same reason: most
 * screens never show a letter, and the splash should not wait 400 KB for
 * one. Both are OFL 1.1; each licence sits beside its file.
 */
export const letterFontAssets = {
  "Caveat-SemiBold": caveat,
  "SpecialElite-Regular": elite,
} as const;
