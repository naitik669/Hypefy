import { SIZE_MAX, SIZE_MIN, type Brush, type Stroke } from "@hypefy/core/draw-brushes";
import type { Drawing } from "@hypefy/core/draw-svg";

/**
 * Drawing on a Show, on the phone: the web's DrawTools (src/components/
 * shows/DrawPad.tsx) as arithmetic the screen feeds, and the one step the
 * phone cannot do itself — painting the strokes into the photo, which the
 * web does on a canvas. The phone has none, so the site's /api/shows/draw
 * does it (core draw-svg says how), and the phone posts what comes back.
 */

/** The size wedge's height, top to bottom (web: h-[260px]). */
export const WEDGE = 260;

/** The size under a finger at y down the wedge: thick at the top, thin at the bottom. */
export function sizeAt(y: number, height = WEDGE): number {
  const t = 1 - Math.min(Math.max(y / height, 0), 1);
  return Math.round(SIZE_MIN + t * (SIZE_MAX - SIZE_MIN));
}

/** The wedge's knob for a size: its diameter, and its centre's distance from the top. */
export function knob(size: number, height = WEDGE): { side: number; top: number } {
  const side = 10 + (size / SIZE_MAX) * 16;
  return { side, top: (1 - (size - SIZE_MIN) / (SIZE_MAX - SIZE_MIN)) * height };
}

/**
 * The stroke as it is drawn while the finger is down: the eraser shows
 * where it has been as a faint highlighter trail; what it takes out is
 * only seen once the stroke is kept (web onDown).
 */
export function liveLook(stroke: Stroke): Stroke {
  return stroke.brush === "eraser" ? { ...stroke, brush: "highlighter", color: "rgba(255,255,255,0.35)" } : stroke;
}

/** A stroke as it is kept when the finger lifts: an eraser's ink is black (web end()). */
export function keptStroke(brush: Brush, color: string, size: number, points: Stroke["points"]): Stroke {
  return { brush, color: brush === "eraser" ? "#000000" : color, size, points };
}

export type DrawFetch = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/**
 * The photo with the drawing painted in, as base64 JPEG, or null if it
 * could not be done — the caller then says so rather than posting the
 * photo without the drawing.
 */
export async function paintOnServer(args: {
  fetch: DrawFetch;
  origin: string;
  token: string | null;
  photo: string;
  drawing: Drawing;
}): Promise<{ image: string; width: number; height: number } | null> {
  if (!args.token || args.drawing.strokes.length === 0) return null;
  try {
    const res = await args.fetch(`${args.origin}/api/shows/draw`, {
      method: "POST",
      headers: { authorization: `Bearer ${args.token}`, "content-type": "application/json" },
      body: JSON.stringify({ photo: args.photo, drawing: args.drawing }),
    });
    if (!res.ok) return null;
    const got = (await res.json()) as { image?: unknown; width?: unknown; height?: unknown } | null;
    if (typeof got?.image !== "string" || !got.image || typeof got.width !== "number" || typeof got.height !== "number") return null;
    return { image: got.image, width: got.width, height: got.height };
  } catch {
    return null;
  }
}
