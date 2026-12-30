import { readAudience, readLifetime, type ShowAudience, type ShowLifetime } from "@/lib/show-audience";
import { DEFAULT_SHOT_SETTINGS, type ShotSettings } from "@/lib/shot-settings";

/**
 * Everything chosen on the details page besides the words: who can watch,
 * whether it takes comments, when it goes up, and More settings.
 *
 * One value, so a step back to the editor and a draft keep all of it. Each
 * of these used to live only in the page, so leaving it put every one back
 * to its default, and the default for who can watch is everyone: a draft
 * made for Hype buddies was posted to the whole of Hypefy.
 */
export type ShotDetails = {
  audience: ShowAudience;
  closeComments: boolean;
  scheduleAt: string | null;
  settings: ShotSettings;
  /** Shows only: how long it stays up, and who it is kept from. */
  lifetime: ShowLifetime;
  hiddenFrom: string[];
};

export const DEFAULT_SHOT_DETAILS: ShotDetails = {
  audience: "everyone",
  closeComments: false,
  scheduleAt: null,
  settings: DEFAULT_SHOT_SETTINGS,
  lifetime: 24,
  hiddenFrom: [],
};

/**
 * The choices a draft was kept with, a missing one read as its default.
 * A draft kept before 30 Dec has none: the creator says so when it is opened.
 */
export function readShotDetails(kept: Partial<ShotDetails> | null | undefined): ShotDetails {
  if (!kept) return DEFAULT_SHOT_DETAILS;
  return {
    audience: readAudience(kept.audience),
    closeComments: kept.closeComments === true,
    scheduleAt: kept.scheduleAt ?? null,
    settings: { ...DEFAULT_SHOT_SETTINGS, ...kept.settings },
    lifetime: readLifetime(kept.lifetime),
    hiddenFrom: kept.hiddenFrom ?? [],
  };
}
