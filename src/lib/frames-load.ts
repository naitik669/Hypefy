import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { buildFrameCatalog, FRAME_COLUMNS, type FrameCatalog, type FrameRow } from "@hypefy/core/frames";

/**
 * Every frame anyone may be wearing, code-drawn and uploaded alike.
 *
 * Server-side, once per page, from the layout. Read with the caller's own
 * client because the catalogue is public — `products` grants SELECT to
 * anon, so a signed-out visitor looking at a shared profile sees frames
 * too.
 *
 * Retired items are left out, which is what makes retiring one take effect
 * everywhere at once: the id stops resolving and the frame stops drawing,
 * without touching a single profile row.
 */
export const loadFrames = cache(async (): Promise<FrameCatalog> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("products")
    .select(FRAME_COLUMNS)
    .eq("kind", "avatar_decoration")
    .eq("active", true)
    .order("sort", { ascending: true });

  return buildFrameCatalog((data ?? []) as FrameRow[], process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
});
