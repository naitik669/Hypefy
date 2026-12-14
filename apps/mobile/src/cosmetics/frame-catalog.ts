import {
  buildFrameCatalog,
  FRAME_COLUMNS,
  type FrameCatalog,
  type FrameRow,
} from "@hypefy/core/frames";

/**
 * Every frame anyone may be wearing, read once per app session from the
 * same `products` rows the web's loader reads (src/lib/frames-load.ts),
 * through the same builder. Public by design: `products` grants SELECT to
 * anon.
 *
 * A failed read resolves to an empty catalogue and is NOT kept, so the next
 * screen that asks tries again. Frames are decoration: a failure draws
 * plain avatars, never an error, but it must not stick for the session.
 */

type ProductsClient = {
  from(table: "products"): {
    select(columns: string): {
      eq(column: string, value: unknown): {
        eq(column: string, value: unknown): {
          order(
            column: string,
            opts: { ascending: boolean },
          ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
        };
      };
    };
  };
};

let pending: Promise<FrameCatalog> | null = null;

export function loadFrameCatalog(client: ProductsClient, supabaseUrl: string): Promise<FrameCatalog> {
  if (pending) return pending;
  const attempt = (async () => {
    const res = await client
      .from("products")
      .select(FRAME_COLUMNS)
      .eq("kind", "avatar_decoration")
      .eq("active", true)
      .order("sort", { ascending: true });
    if (res.error || !Array.isArray(res.data)) throw new Error(res.error?.message ?? "no rows");
    return buildFrameCatalog(res.data as FrameRow[], supabaseUrl);
  })();
  pending = attempt;
  return attempt.catch(() => {
    if (pending === attempt) pending = null;
    return {};
  });
}

/** For tests: forget the cached catalogue. */
export function resetFrameCatalog(): void {
  pending = null;
}
