import { BRUSHES, SIZE_MAX, SIZE_MIN, brushStyle, coverFit, type Brush, type Stroke } from "@hypefy/core/draw-brushes";

/**
 * A Show's drawing as SVG: the same strokes the web's canvas paints
 * (src/lib/draw.ts paintStroke), written as paths, so a client with no
 * canvas — the phone — can have its drawing painted into the photo on the
 * server (src/app/api/shows/draw), and draw the same lines on screen.
 *
 * Canvas to SVG, line by line:
 * - trace()'s midpoint curves are the same M / Q / L path.
 * - globalAlpha on one stroke is the path's opacity: one path never
 *   darkens where it crosses itself, on either.
 * - The neon glow is canvas shadowBlur; a Gaussian blur of half that
 *   (shadowBlur is twice the standard deviation) drawn under the stroke.
 * - The eraser's destination-out takes ink away from everything drawn
 *   before it and not after: a mask over what came before.
 *
 * Everything that goes into the markup is a number or a checked colour
 * (readDrawing), so nothing a caller sends can become SVG of its own.
 */

/** A drawing as the phone sends it: what was drawn, and the frame it was drawn on. */
export type Drawing = { strokes: Stroke[]; frame: { width: number; height: number } };

/** No more than this many strokes, nor points in one stroke, are painted. */
export const MAX_STROKES = 300;
export const MAX_POINTS = 4000;

const HEX = /^#[0-9a-fA-F]{6}$/;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A drawing read from the wire, or null if any part of it is not one. */
export function readDrawing(raw: unknown): Drawing | null {
  if (!raw || typeof raw !== "object") return null;
  const { strokes, frame } = raw as { strokes?: unknown; frame?: unknown };
  const f = frame as { width?: unknown; height?: unknown } | null;
  if (!f || !finite(f.width) || !finite(f.height) || f.width <= 0 || f.height <= 0) return null;
  if (!Array.isArray(strokes) || strokes.length > MAX_STROKES) return null;
  const out: Stroke[] = [];
  for (const s of strokes) {
    const st = s as { brush?: unknown; color?: unknown; size?: unknown; points?: unknown } | null;
    if (!st || !BRUSHES.includes(st.brush as Brush)) return null;
    if (typeof st.color !== "string" || !HEX.test(st.color)) return null;
    if (!finite(st.size) || st.size < SIZE_MIN || st.size > SIZE_MAX) return null;
    if (!Array.isArray(st.points) || st.points.length === 0 || st.points.length > MAX_POINTS) return null;
    const points: Stroke["points"] = [];
    for (const p of st.points) {
      const pt = p as { x?: unknown; y?: unknown } | null;
      if (!pt || !finite(pt.x) || !finite(pt.y)) return null;
      points.push({ x: pt.x, y: pt.y });
    }
    out.push({ brush: st.brush as Brush, color: st.color, size: st.size, points });
  }
  return { strokes: out, frame: { width: f.width, height: f.height } };
}

/** A number for markup: short, and never NaN or an exponent. */
function n(v: number): string {
  return String(Math.round(v * 100) / 100);
}

/** The web's trace(): midpoints joined by curves, so a fast stroke is not a polygon. */
export function strokePath(points: Stroke["points"]): string {
  const [first] = points;
  if (points.length === 1) return `M${n(first.x)} ${n(first.y)}L${n(first.x + 0.01)} ${n(first.y)}`;
  let d = `M${n(first.x)} ${n(first.y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i].x + points[i + 1].x) / 2;
    const my = (points[i].y + points[i + 1].y) / 2;
    d += `Q${n(points[i].x)} ${n(points[i].y)} ${n(mx)} ${n(my)}`;
  }
  const last = points[points.length - 1];
  return `${d}L${n(last.x)} ${n(last.y)}`;
}

/** An arrow: a straight line from the first point to the last, and a head there. */
export function arrowPath(s: Stroke): string {
  const a = s.points[0];
  const b = s.points[s.points.length - 1];
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const head = Math.max(14, s.size * 3.2);
  return (
    `M${n(a.x)} ${n(a.y)}L${n(b.x)} ${n(b.y)}` +
    `M${n(b.x - head * Math.cos(angle - 0.5))} ${n(b.y - head * Math.sin(angle - 0.5))}` +
    `L${n(b.x)} ${n(b.y)}` +
    `L${n(b.x - head * Math.cos(angle + 0.5))} ${n(b.y - head * Math.sin(angle + 0.5))}`
  );
}

/** One stroke's marks, in drawing order: what a renderer draws for it, eraser aside. */
export type Mark = { d: string; color: string; width: number; opacity: number; cap: "butt" | "round" | "square"; blur: number };

export function strokeMarks(s: Stroke): Mark[] {
  const st = brushStyle(s.brush, s.size);
  if (s.brush === "arrow") return [{ d: arrowPath(s), color: s.color, width: st.width, opacity: st.alpha, cap: st.cap, blur: 0 }];
  const d = strokePath(s.points);
  if (s.brush === "neon") {
    return [
      // The glow in the ink's colour, under the stroke itself...
      { d, color: s.color, width: st.width, opacity: 1, cap: st.cap, blur: st.glow / 2 },
      { d, color: s.color, width: st.width, opacity: 1, cap: st.cap, blur: 0 },
      // ...then a white core down the middle.
      { d, color: "#ffffff", width: Math.max(1.5, st.width * 0.38), opacity: 0.9, cap: st.cap, blur: 0 },
    ];
  }
  return [{ d, color: s.color, width: st.width, opacity: st.alpha, cap: st.cap, blur: 0 }];
}

function markSvg(m: Mark, blurId: (sigma: number) => string): string {
  const filter = m.blur > 0 ? ` filter="url(#${blurId(m.blur)})"` : "";
  return `<path d="${m.d}" fill="none" stroke="${m.color}" stroke-width="${n(m.width)}" stroke-linecap="${m.cap}" stroke-linejoin="round" opacity="${n(m.opacity)}"${filter}/>`;
}

/**
 * The drawing as an SVG the size of the photo, transparent where nothing
 * was drawn: laid over the photo, it is what the web's flattenDrawing
 * paints. The frame covers the photo, so points are moved by what the
 * cover cut off and divided by its scale — the web's setTransform.
 */
export function drawingSvg(drawing: Drawing, photo: { width: number; height: number }): string {
  const { width: fw, height: fh } = drawing.frame;
  const fit = coverFit(photo, drawing.frame);
  const defs: string[] = [];
  const blurs = new Map<string, string>();
  const region = `x="${n(-fw)}" y="${n(-fh)}" width="${n(fw * 3)}" height="${n(fh * 3)}"`;
  const blurId = (sigma: number) => {
    const key = n(sigma);
    let id = blurs.get(key);
    if (!id) {
      id = `b${blurs.size}`;
      blurs.set(key, id);
      defs.push(`<filter id="${id}" filterUnits="userSpaceOnUse" ${region}><feGaussianBlur stdDeviation="${key}"/></filter>`);
    }
    return id;
  };

  let ink = "";
  let masks = 0;
  for (const s of drawing.strokes) {
    if (s.points.length === 0) continue;
    if (s.brush === "eraser") {
      const st = brushStyle("eraser", s.size);
      const id = `m${masks++}`;
      defs.push(
        `<mask id="${id}" maskUnits="userSpaceOnUse" ${region}><rect ${region} fill="#ffffff"/>` +
          `<path d="${strokePath(s.points)}" fill="none" stroke="#000000" stroke-width="${n(st.width)}" stroke-linecap="${st.cap}" stroke-linejoin="round"/></mask>`,
      );
      ink = `<g mask="url(#${id})">${ink}</g>`;
      continue;
    }
    ink += strokeMarks(s)
      .map((m) => markSvg(m, blurId))
      .join("");
  }

  // Finer than n(): a rounded scale would shift a stroke far from the origin.
  const f6 = (v: number) => String(Math.round(v * 1e6) / 1e6);
  const t = `matrix(${f6(1 / fit.scale)} 0 0 ${f6(1 / fit.scale)} ${f6(fit.offsetX / fit.scale)} ${f6(fit.offsetY / fit.scale)})`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${photo.width}" height="${photo.height}" viewBox="0 0 ${photo.width} ${photo.height}">` +
    `<defs>${defs.join("")}</defs><g transform="${t}">${ink}</g></svg>`
  );
}
