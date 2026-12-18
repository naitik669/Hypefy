import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { guardApi } from "@/lib/api-guard";
import { readDrawing } from "@hypefy/core/draw-svg";
import { paintDrawing } from "@/lib/show-draw-sharp";

/**
 * POST /api/shows/draw — body: { photo: base64 JPEG, drawing: { strokes, frame } }.
 * Answers { image: base64 JPEG, width, height }: the photo with the drawing
 * painted into it.
 *
 * Only the phone calls this. The web paints a Show's drawing into the photo
 * in the browser (src/lib/draw.ts flattenDrawing); the phone has no canvas
 * and no native module that can draw one into a file in the 1.3.0 build, so
 * it hands the photo and the strokes here and posts what comes back. It
 * stores nothing: the bytes go back to the phone, which uploads them as any
 * photo Show is uploaded.
 *
 * Signed-in callers only (a session cookie or the phone's Bearer token), on
 * the "cutout" rate-limit budget — the other server-side image work, 40 an
 * hour — so no migration is needed for a new action name.
 */
export const runtime = "nodejs";
export const maxDuration = 30;

/** ~4.4 MB of JPEG as base64, under Vercel's 4.5 MB body limit with the strokes. */
export const MAX_PHOTO_BASE64 = 5_800_000;

export async function POST(req: NextRequest) {
  const blocked = await guardApi("cutout", req);
  if (blocked) return blocked;

  let body: { photo?: unknown; drawing?: unknown } | null = null;
  try {
    body = (await req.json()) as { photo?: unknown; drawing?: unknown };
  } catch {
    body = null;
  }
  const photo = typeof body?.photo === "string" ? body.photo : "";
  const drawing = readDrawing(body?.drawing);
  if (!photo || photo.length > MAX_PHOTO_BASE64 || !drawing) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  try {
    const painted = await paintDrawing(Buffer.from(photo, "base64"), drawing);
    return NextResponse.json({
      image: Buffer.from(painted.bytes).toString("base64"),
      width: painted.width,
      height: painted.height,
    });
  } catch (err) {
    console.error("[/api/shows/draw]", err);
    Sentry.captureException(err, { tags: { route: "shows-draw" } });
    return NextResponse.json({ error: "paint_failed" }, { status: 422 });
  }
}
