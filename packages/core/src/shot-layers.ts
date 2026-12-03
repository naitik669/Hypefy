import { readLayers, type ShowLayer } from "@hypefy/core/show-layers";

/**
 * What a Shot may carry on top of its video: words and emoji, nothing else.
 *
 * Shots store their layers in the Show layer shape (0228), but every other
 * kind is tied to a Show — a poll's votes, an Add yours chain and a
 * question's answers are kept against shows rows — so a Shot keeps only the
 * two kinds that stand on their own. Read through readLayers first, which
 * never throws: an old row, a half-written one or one from a later version
 * all come back as fewer layers, never as an error over the video.
 */
export const SHOT_LAYER_TYPES = ["text", "sticker"] as const;

export function shotLayers(value: unknown): ShowLayer[] {
  return readLayers(value).filter((l) => (SHOT_LAYER_TYPES as readonly string[]).includes(l.type));
}

/**
 * The 9:16 box a Shot's layers are placed in: as large as fits the space,
 * centred by the caller. The editor and every player use this one box, so
 * a layer's position means the same thing on every screen shape.
 */
export function shotFrame(width: number, height: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const w = Math.min(width, (height * 9) / 16);
  return { width: w, height: (w * 16) / 9 };
}
