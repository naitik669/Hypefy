import { createAnonClient } from "@/lib/supabase/anon";
import { loadShowCard } from "@/lib/share/share-card";
import { SHARE_SIZE, shareImage } from "@/lib/share/share-image";

/**
 * The picture this link unfurls into in WhatsApp, iMessage, X and the rest:
 * design A, "Photo first" (src/lib/share/share-card.ts). Read signed out,
 * whoever asks, because the picture is cached and served to everyone.
 */
export const alt = "A Show on Hypefy";
export const size = SHARE_SIZE;
export const contentType = "image/png";
// Drawn once and kept for an hour, then redrawn on the next request.
export const revalidate = 3600;

export default async function Image({ params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  return shareImage(await loadShowCard(createAnonClient(), showId, Date.now()));
}
