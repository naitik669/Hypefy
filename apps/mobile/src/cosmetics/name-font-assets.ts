import pacifico from "../../assets/fonts/names/Pacifico-Regular.ttf";
import bungee from "../../assets/fonts/names/Bungee-Regular.ttf";
import righteous from "../../assets/fonts/names/Righteous-Regular.ttf";
import marker from "../../assets/fonts/names/PermanentMarker-Regular.ttf";
import silkscreen from "../../assets/fonts/names/Silkscreen-Bold.ttf";
import playfair from "../../assets/fonts/names/PlayfairDisplay-ExtraBoldItalic.ttf";

/**
 * The six name faces, keyed by the family name.ts registers them under.
 *
 * The same faces the web loads in src/app/layout.tsx (Pacifico, Bungee,
 * Righteous, Permanent Marker, Silkscreen 700, Playfair Display 800
 * italic), taken from the @expo-google-fonts packages, which repackage
 * Google Fonts' files. Each licence sits beside its file (OFL 1.1; Permanent
 * Marker is Apache 2.0).
 *
 * Loaded on first use, not at start-up, as the web's `preload: false`:
 * most screens show no styled name, and the splash screen should not wait
 * three-quarters of a megabyte for one.
 */
export const nameFontAssets = {
  "Pacifico-Regular": pacifico,
  "Bungee-Regular": bungee,
  "Righteous-Regular": righteous,
  "PermanentMarker-Regular": marker,
  "Silkscreen-Bold": silkscreen,
  "PlayfairDisplay-ExtraBoldItalic": playfair,
} as const;
