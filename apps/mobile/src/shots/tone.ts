import { useEffect, useState } from "react";
import { Image } from "expo-image";
import { blurhashPixels, NO_TONE, shotTone, type ShotTone } from "@hypefy/core/shot-look";

/**
 * A Shot's dark tone, and whether its buttons need a case: the web's
 * lib/shot-tone. Forced by the platform: React Native cannot read a
 * picture's pixels, so expo-image makes a blurhash of the poster and core
 * reads that back into the same small picture the web's canvas gives.
 */
const known = new Map<string, ShotTone>();

async function read(url: string): Promise<ShotTone> {
  try {
    const hash = await Image.generateBlurhashAsync(url, [4, 7]);
    const pixels = hash ? blurhashPixels(hash) : null;
    return pixels ? shotTone(pixels) : NO_TONE;
  } catch {
    return NO_TONE;
  }
}

export function useShotTone(poster: string | null, near: boolean): ShotTone {
  const [got, setGot] = useState<{ poster: string; tone: ShotTone } | null>(null);
  useEffect(() => {
    if (!poster || !near || known.has(poster)) return;
    let live = true;
    void read(poster).then((tone) => {
      known.set(poster, tone);
      if (live) setGot({ poster, tone });
    });
    return () => {
      live = false;
    };
  }, [poster, near]);
  if (!poster) return NO_TONE;
  return known.get(poster) ?? (got?.poster === poster ? got.tone : NO_TONE);
}
