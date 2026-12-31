import { useEffect, useState } from "react";
import { loadAsync } from "expo-font";
import type { FontKey } from "@hypefy/core/dm-letter";
import { family } from "@/theme";

/** The family a letter's hand is drawn in, once its face is loaded. */
export const LETTER_FAMILY: Record<FontKey, string> = {
  hand: "Caveat-SemiBold",
  type: "SpecialElite-Regular",
  classic: "PlayfairDisplay-ExtraBoldItalic",
  clean: family.semibold,
};

let loaded = false;

/**
 * Loads the letter faces the first time a letter is drawn.
 *
 * Until they are here the words are drawn in the app's own face rather
 * than nothing: a letter that reads in the wrong hand for half a second
 * beats a letter that is not there.
 */
export function useLetterFonts(): boolean {
  const [ready, setReady] = useState(loaded);
  useEffect(() => {
    if (loaded) return;
    let alive = true;
    void (async () => {
      try {
        const { letterFontAssets } = await import("./font-assets");
        const { nameFontAssets } = await import("@/cosmetics/name-font-assets");
        await loadAsync({ ...letterFontAssets, "PlayfairDisplay-ExtraBoldItalic": nameFontAssets["PlayfairDisplay-ExtraBoldItalic"] });
        loaded = true;
      } catch {
        // Leave it false: the words are drawn in the app's face instead.
      }
      if (alive) setReady(loaded);
    })();
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}
