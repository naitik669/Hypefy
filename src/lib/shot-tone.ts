"use client";

import { useEffect, useState } from "react";
import { NO_TONE, shotTone, type ShotTone } from "@hypefy/core/shot-look";

const known = new Map<string, ShotTone>();

/** The poster, drawn very small and read back. Any refusal is just "not known". */
function read(url: string): Promise<ShotTone> {
  return new Promise((done) => {
    const img = new Image();
    // Storage answers every origin, and without this the canvas cannot be read.
    img.crossOrigin = "anonymous";
    img.onerror = () => done(NO_TONE);
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 9;
        canvas.height = 16;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return done(NO_TONE);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, 9, 16);
        done(shotTone(ctx.getImageData(0, 0, 9, 16)));
      } catch {
        done(NO_TONE);
      }
    };
    img.src = url;
  });
}

/** A Shot's dark tone, and whether its buttons need a case. Read once per poster, when `near`. */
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
