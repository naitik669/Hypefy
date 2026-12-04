import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A Shot's "More settings", chosen when it is posted (0231).
 *
 * Hiding a count is a display choice: the count is still kept and the
 * author still sees it. Turning rehypes off is enforced by the rehype
 * insert policy in 0231, not by the button going away.
 */
export type ShotSettings = {
  hideHypeCount: boolean;
  hideShareCount: boolean;
  allowRehype: boolean;
};

export const DEFAULT_SHOT_SETTINGS: ShotSettings = {
  hideHypeCount: false,
  hideShareCount: false,
  allowRehype: true,
};

type SettingsRow = { hide_hype_count?: true; hide_share_count?: true; allow_rehype?: false };

/**
 * The settings for the Shot's row: only the ones changed from the default.
 *
 * Every column defaults to exactly what is left out, so the stored row is
 * the same either way. Leaving the defaults out is what keeps a Shot
 * posting before 0231 has run: naming a column that does not exist, or one
 * `authenticated` may not insert, refuses the whole row (see 0230).
 */
export function shotSettingsRow(s: Partial<ShotSettings> | null | undefined): SettingsRow {
  const row: SettingsRow = {};
  if (s?.hideHypeCount === true) row.hide_hype_count = true;
  if (s?.hideShareCount === true) row.hide_share_count = true;
  if (s?.allowRehype === false) row.allow_rehype = false;
  return row;
}

/** Whether any setting differs from the default. */
export function hasCustomSettings(s: Partial<ShotSettings> | null | undefined): boolean {
  return Object.keys(shotSettingsRow(s)).length > 0;
}

/**
 * Whether the database has the settings columns yet.
 *
 * 0231 is run by hand. Until it is, the switches are not shown, so nobody
 * can set something that would make their Shot fail to post. Any failure
 * hides them, a missing column or otherwise: hiding them only leaves the
 * Shot with the defaults it always had.
 */
export async function shotSettingsReady(
  supabase: Pick<SupabaseClient, "from">,
): Promise<boolean> {
  // A throw counts as a failure too. The caller fires this and forgets it,
  // so a rejection would surface as an unhandled one (CI caught exactly
  // that, from a test's stand-in client with no .limit).
  try {
    const { error } = await supabase
      .from("shots")
      .select("hide_hype_count, hide_share_count, allow_rehype")
      .limit(0);
    return !error;
  } catch {
    return false;
  }
}
