/**
 * Drawing on a Show: strokes kept as points while you draw, so a stroke
 * can be taken back, and painted into the photo itself when it is posted.
 * The shapes and each brush's character; moved from the web's lib/draw so
 * the phone draws with the same brushes. Painting stays with each client.
 */

/** A canvas lineCap, named without the DOM so the core stays platform-free. */
export type LineCap = "butt" | "round" | "square";

export const BRUSHES = ["pen", "marker", "highlighter", "neon", "arrow", "eraser"] as const;
export type Brush = (typeof BRUSHES)[number];

export type Stroke = { brush: Brush; color: string; size: number; points: { x: number; y: number }[] };

export const INKS = ["#ffffff", "#0a0a0a", "#a3e635", "#fde047", "#f472b6", "#38bdf8", "#ef4444", "#a855f7"];

export const SIZE_MIN = 2;
export const SIZE_MAX = 40;

/** Each brush's own character, from the one size the slider sets. */
export function brushStyle(brush: Brush, size: number) {
  switch (brush) {
    case "marker":
      return { width: size * 1.8, alpha: 0.92, cap: "square" as LineCap, glow: 0 };
    case "highlighter":
      return { width: size * 3, alpha: 0.4, cap: "butt" as LineCap, glow: 0 };
    case "neon":
      return { width: size, alpha: 1, cap: "round" as LineCap, glow: size * 2.2 };
    case "eraser":
      return { width: size * 2.5, alpha: 1, cap: "round" as LineCap, glow: 0 };
    default:
      return { width: size, alpha: 1, cap: "round" as LineCap, glow: 0 };
  }
}

/**
 * Where the frame sits over the photo, which fills it by covering: the
 * scale from photo pixels to frame pixels, and how much of the photo is
 * cut off on each axis.
 */
export function coverFit(photo: { width: number; height: number }, frame: { width: number; height: number }) {
  const scale = Math.max(frame.width / photo.width, frame.height / photo.height);
  return {
    scale,
    offsetX: (photo.width * scale - frame.width) / 2,
    offsetY: (photo.height * scale - frame.height) / 2,
  };
}
