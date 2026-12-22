// No "use client" here on purpose. The code is also drawn on the server,
// for the picture a shared card link unfurls into, and the directive made
// every export of this module unreachable from there. Nothing here runs at
// import time; the canvas functions only touch a canvas when called, and
// only client components call them.

import QRCode from "qrcode";
import { MARK_DOT, MARK_H, MARK_LETTER } from "@/lib/hypefy-mark";
import {
  FILL,
  FINDER,
  QR_PALETTE,
  QUIET,
  ROUND,
  badgeSpan,
  isFinderModule,
  isUnderBadge,
  type QrPalette,
} from "@hypefy/core/qr-code";

/**
 * The geometry and the SVG drawing moved to @hypefy/core/qr-code, so the
 * phone draws the same code from the same rules. What stays here needs a
 * canvas, which only the browser has.
 */
export * from "@hypefy/core/qr-code";

/* ── Drawing ─────────────────────────────────────────────────────────────── */

/** roundRect is everywhere we ship, but a square module is a fine degradation. */
function box(path: Path2D, x: number, y: number, w: number, h: number, r: number) {
  if (typeof path.roundRect === "function") path.roundRect(x, y, w, h, r);
  else path.rect(x, y, w, h);
}
/**
 * Paint a Hypefy QR onto a canvas context, filling a px × px square whose
 * top-left corner is at (0, 0) of the current transform.
 *
 * Separated from the data-URL helper so the card exporter can draw the code
 * straight into the card it is already painting, at whatever size and
 * position it has room for, rather than round-tripping through an image.
 */
export function paintHypefyQr(
  ctx: CanvasRenderingContext2D,
  url: string,
  px: number,
  palette: QrPalette = QR_PALETTE,
): void {
  const qr = QRCode.create(url, { errorCorrectionLevel: "H" });
  const size = qr.modules.size;
  const data = qr.modules.data;
  // The quiet zone is part of the code, not padding round it: scanners need
  // the light border to find the edges at all.
  const m = px / (size + QUIET * 2);
  const o = QUIET * m;

  ctx.save();
  ctx.fillStyle = palette.field;
  const field = new Path2D();
  box(field, 0, 0, px, px, px * 0.07);
  ctx.fill(field);

  ctx.fillStyle = palette.module;
  const inset = ((1 - FILL) / 2) * m;
  const modules = new Path2D();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!data[y * size + x]) continue;
      if (isFinderModule(x, y, size)) continue;
      if (isUnderBadge(x, y, size)) continue;
      box(modules, o + x * m + inset, o + y * m + inset, m * FILL, m * FILL, m * ROUND);
    }
  }
  ctx.fill(modules);

  // The three eyes, drawn as rings rather than module by module. A finder
  // pattern is a fixed shape in every code, so it can be a shape.
  const eyes = new Path2D();
  for (const [cx, cy] of [
    [0, 0],
    [size - FINDER, 0],
    [0, size - FINDER],
  ]) {
    const x = o + cx * m;
    const y = o + cy * m;
    const s = FINDER * m;
    box(eyes, x, y, s, s, m * 1.9);
    // Cut the middle back out with the even-odd rule, then fill the pupil.
    box(eyes, x + m, y + m, s - m * 2, s - m * 2, m * 1.3);
    box(eyes, x + m * 2, y + m * 2, s - m * 4, s - m * 4, m * 0.85);
  }
  ctx.fill(eyes, "evenodd");

  paintBadge(ctx, o, m, size, palette);
  ctx.restore();
}

/** The badge and the mark inside it, where the modules were cleared. */
function paintBadge(
  ctx: CanvasRenderingContext2D,
  o: number,
  m: number,
  size: number,
  palette: QrPalette,
): void {
  const { from, to } = badgeSpan(size);
  const x = o + from * m;
  const y = o + from * m;
  const side = (to - from + 1) * m;

  const badge = new Path2D();
  box(badge, x, y, side, side, side * 0.26);
  ctx.fillStyle = palette.badge;
  ctx.fill(badge);

  /*
   * The mark, centred on the H.
   *
   * Not on the lockup: the full stop pulls the lockup's box three units
   * right, so centring that puts the letter visibly left of middle. The eye
   * reads the H as the object and the dot as punctuation hanging off it.
   * The H is centred and the dot sits in the right-hand margin, which is
   * why the margins here are not equal.
   */
  const hWidth = side * 0.52;
  const k = hWidth / MARK_H.w;
  ctx.save();
  ctx.translate(x + (side - hWidth) / 2, y + (side - MARK_H.h * k) / 2 - MARK_H.y * k);
  ctx.scale(k, k);
  ctx.fillStyle = palette.badgeInk;
  for (const r of MARK_LETTER) ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillRect(MARK_DOT.x, MARK_DOT.y, MARK_DOT.w, MARK_DOT.h);
  ctx.restore();
}

/** The same code as a PNG data URL, for an `<img>`. */
export function hypefyQrDataUrl(url: string, px = 640): string | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    paintHypefyQr(ctx, url, px);
    return canvas.toDataURL("image/png");
  } catch {
    // A code that cannot be drawn is not an error worth surfacing: the
    // address is printed beside it and says the same thing.
    return null;
  }
}
