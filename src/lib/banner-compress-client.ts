import { webpPathFor } from "@/lib/banner-compress";

/**
 * Asks the server to swap a just-uploaded GIF banner for animated WebP.
 * Resolves to the WebP's URL and path, or null for any failure at all, in
 * which case the caller keeps the GIF. Never throws: a banner that stays a
 * GIF is heavier, not broken.
 */
export async function compressGifBanner(
  gifPath: string,
  post: typeof fetch = fetch,
): Promise<{ url: string; path: string } | null> {
  try {
    const res = await post("/api/banner/compress", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: gifPath }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { url?: unknown };
    return typeof body.url === "string" && body.url ? { url: body.url, path: webpPathFor(gifPath) } : null;
  } catch {
    return null;
  }
}
