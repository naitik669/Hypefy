/**
 * A Showcase's free styling: a colour and an emoji (Naitik, 3 Dec 2026).
 * Pure: no I/O.
 *
 * The colour is stored as a palette KEY, never a hex value (0229 checks
 * the shape), so the palette can be retuned here without touching rows and
 * nobody can store an arbitrary colour. A key this file does not know draws
 * as no colour at all.
 *
 * No lime: lime is kept for ticks, Add buttons and new-item dots.
 */
export const SHOWCASE_COLORS = [
  { key: "orange", hex: "#f97316" },
  { key: "rose", hex: "#fb7185" },
  { key: "violet", hex: "#c084fc" },
  { key: "sky", hex: "#38bdf8" },
  { key: "green", hex: "#34d399" },
  { key: "yellow", hex: "#facc15" },
  { key: "white", hex: "#e5e5e5" },
] as const;

export type ShowcaseColor = (typeof SHOWCASE_COLORS)[number]["key"];

/** The hex for a stored key, or null for none or one this build does not know. */
export function colorHex(key: string | null | undefined): string | null {
  return SHOWCASE_COLORS.find((c) => c.key === key)?.hex ?? null;
}

/** The emoji offered in the Edit cover sheet. */
export const SHOWCASE_EMOJI = ["🔥", "✨", "🌊", "🎧", "📸", "🎬", "💫", "🌙", "🏝️", "🎮", "💜", "🍜"] as const;

/** An emoji as stored: trimmed, 1 to 32 bytes (0229's check), else null. */
export function cleanEmoji(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  return new TextEncoder().encode(t).length <= 32 ? t : null;
}

/**
 * Whether a PostgREST error says a column does not exist.
 *
 * The colour and emoji columns arrive with 0229, which is run by hand. Until
 * it is, a select naming them is refused with 42703, and the app has to keep
 * working exactly as before: the readers ask once with the columns, and on
 * this error alone ask again without them and hide the pickers. Any other
 * error is a real failure and is not treated as "no styling".
 */
export function isMissingColumn(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; message?: unknown };
  if (e.code === "42703") return true;
  return e.code === "PGRST204" || (typeof e.message === "string" && /column .* does not exist/i.test(e.message));
}

/**
 * Run a read with the style columns, and once more without them only if the
 * database says they do not exist yet. `styling` says which one answered, so
 * the page shows the pickers only when they can be saved.
 */
export async function withStyleFallback<T>(
  query: (withStyle: boolean) => PromiseLike<{ data: T; error: unknown }>,
): Promise<{ data: T; error: unknown; styling: boolean }> {
  const first = await query(true);
  if (!isMissingColumn(first.error)) return { ...first, styling: true };
  const second = await query(false);
  return { ...second, styling: false };
}
