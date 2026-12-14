import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { guardApi } from "@/lib/api-guard";
import { giphyEndpoint, nextGiphyOffset, readGiphyKind, readGiphyOffset, shapeGiphy } from "@/lib/giphy";

/**
 * GET /api/gifs?q=query                 ← GIF search
 * GET /api/gifs                         ← trending GIFs
 * GET /api/gifs?type=stickers[&q=query][&offset=n] ← GIPHY stickers, for the drawer;
 *   the answer's `next` is the offset of the next page, or null
 *
 * Server-side proxy for Giphy so the API key is never exposed in the browser.
 * Uses GIPHY_API_KEY (no NEXT_PUBLIC_ prefix — server-only). The asking and
 * the shaping are in src/lib/giphy.ts.
 *
 * The phone asks it too, with its access token (guardApi reads the bearer
 * header), which is why the invite gate lists it as open.
 */
export async function GET(req: NextRequest) {
  const blocked = await guardApi("gifs", req);
  if (blocked) return blocked;

  const key = process.env.GIPHY_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "GIPHY_API_KEY not configured" }, { status: 503 });
  }

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  const kind = readGiphyKind(req.nextUrl.searchParams.get("type"));
  const offset = readGiphyOffset(req.nextUrl.searchParams.get("offset"), q);

  try {
    const res = await fetch(giphyEndpoint(kind, q, key, offset), { next: { revalidate: 60 } });
    if (!res.ok) {
      return NextResponse.json({ error: "Giphy error", status: res.status }, { status: 502 });
    }
    // Only what the picker needs. WebP thumbnails, and each result's sizes
    // so the grid and the sent bubble hold their space before they load.
    const json = await res.json();
    const gifs = shapeGiphy(json, kind);
    return NextResponse.json({ gifs, next: nextGiphyOffset(json, offset, q) });
  } catch (err) {
    console.error("[/api/gifs]", err);
    Sentry.captureException(err, { tags: { route: "gifs" } });
    return NextResponse.json({ error: "Fetch failed" }, { status: 500 });
  }
}
