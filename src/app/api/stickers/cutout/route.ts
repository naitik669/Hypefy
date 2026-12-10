import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { guardApi } from "@/lib/api-guard";
import { falCutout, CUTOUT_MAX_BYTES } from "@/lib/cutout/fal-cutout";

/**
 * POST /api/stickers/cutout — body: the photo (image/jpeg, png or webp).
 * Answers with the subject's mask as a greyscale PNG.
 *
 * Signed-in only and rate-limited (migration 0222: 40 an hour), because each
 * call is paid for. FAL_KEY is server-only. When it is not set the route says
 * so with a 503, and the studio cuts on the device instead.
 */
export const maxDuration = 30;

/**
 * One line per cut in the runtime logs, so why a cut fell back to the phone
 * can be read afterwards. Never the key, never the photo.
 */
function logCutout(fields: Record<string, string | number | undefined>): void {
  const line = Object.entries(fields)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${typeof v === "string" ? JSON.stringify(v) : v}`)
    .join(" ");
  console.info(`sticker-cutout ${line}`);
}

export async function POST(req: NextRequest) {
  const blocked = await guardApi("cutout");
  if (blocked) return blocked;

  const key = process.env.FAL_KEY;
  if (!key) {
    logCutout({ outcome: "not_configured", status: 503 });
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const t0 = Date.now();

  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > CUTOUT_MAX_BYTES) {
    logCutout({ outcome: "too_big", status: 413, bytes: length });
    return NextResponse.json({ error: "too_big" }, { status: 413 });
  }

  const contentType = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  const photo = await req.arrayBuffer();

  try {
    const answer = await falCutout(photo, contentType, key, fetch);
    if (answer.ok) {
      logCutout({ outcome: "ok", status: 200, ms: Date.now() - t0, bytes: photo.byteLength, mask_bytes: answer.mask.byteLength });
      return new NextResponse(answer.mask, {
        status: 200,
        headers: { "content-type": "image/png", "cache-control": "no-store" },
      });
    }
    const status = answer.reason === "bad_input" ? 400 : answer.reason === "too_big" ? 413 : 502;
    logCutout({
      outcome: answer.reason,
      status,
      upstream: answer.status,
      ms: Date.now() - t0,
      bytes: photo.byteLength,
      type: contentType,
      detail: answer.detail,
    });
    if (status === 502) Sentry.captureMessage(`sticker cutout upstream: ${answer.reason} ${answer.status ?? ""}`);
    return NextResponse.json({ error: answer.reason }, { status });
  } catch (err) {
    logCutout({ outcome: "threw", status: 502, ms: Date.now() - t0, detail: String(err).slice(0, 300) });
    Sentry.captureException(err);
    return NextResponse.json({ error: "upstream" }, { status: 502 });
  }
}
