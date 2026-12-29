import { AD_DEFAULTS, placeAds } from "@hypefy/core/feed-mix";

/**
 * Ads in the app's feed, apart from Google's part of it (./sdk.ts).
 *
 * Off until our server names an ad unit for this person. It does that only
 * for a confirmed adult, outside the countries that need a consent platform,
 * while the switch is on (src/lib/admob.ts).
 *
 * Two differences from the website, both on purpose:
 *  - No "From Hypefy" card when Google has nothing. The website reserves the
 *    space before it asks, so something must fill it. Here a card is added
 *    only once its ad has arrived, always below what is on screen, so nothing
 *    moves and nothing has to be filled.
 *  - Never personalised. The website asks about advertising cookies first and
 *    the app has no such question yet, so it does not assume the answer.
 */

/** The website's AD_SESSION_BUDGET (src/lib/ads.ts): ads per sitting. */
export const SESSION_BUDGET = 8;
/** Ask for an ad this many posts before the reader reaches its place. */
export const LEAD = 5;

export type AdSdk<Ad> = {
  /** Google's consent check, then start. False means no ads here. */
  start(): Promise<boolean>;
  load(unit: string): Promise<Ad>;
  discard(ad: Ad): void;
};

type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export async function askUnit(fetcher: Fetch, url: string, token: string | null): Promise<string | null> {
  if (!token) return null;
  const res = await fetcher(url, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const unit = ((await res.json()) as { unit?: unknown } | null)?.unit;
  return typeof unit === "string" && unit ? unit : null;
}

/**
 * The places an ad may go: the website's cadence, clear of every Shot. Each
 * is named by the post it sits above, so a post that goes away (a block, a
 * delete) takes its ad with it instead of sliding the ad somewhere new.
 */
export function adPlaces(postIds: readonly string[], shotSlots: readonly number[]): { slot: number; above: string }[] {
  // The website places two per page as pages arrive. The phone loads its feed
  // in one go, so it places the lot, up to what a sitting may show.
  return placeAds(postIds.length, shotSlots, { ...AD_DEFAULTS, max: SESSION_BUDGET }).map(({ slot }) => ({
    slot,
    above: postIds[slot],
  }));
}

/**
 * The next place to ask an ad for: near enough to be reached, and still below
 * everything on screen, so that adding it moves nothing the reader can see.
 */
export function nextPlace(
  places: readonly { slot: number; above: string }[],
  lowestSeen: number,
  tried: ReadonlySet<string>,
): string | null {
  const next = places.find((p) => !tried.has(p.above) && p.slot > lowestSeen + 1);
  return next && next.slot <= lowestSeen + 1 + LEAD ? next.above : null;
}

/** One sitting: starts Google once, and stops at the budget. */
export function createAds<Ad>(deps: { sdk: () => Promise<AdSdk<Ad> | null>; unit: () => Promise<string | null> }) {
  let ready: Promise<{ sdk: AdSdk<Ad>; unit: string } | null> | null = null;
  let spent = 0;

  const begin = async () => {
    // Our server before Google: somebody who may not see ads is never known
    // to Google at all.
    const unit = await deps.unit();
    if (!unit) return null;
    const sdk = await deps.sdk();
    return sdk && (await sdk.start()) ? { sdk, unit } : null;
  };

  return {
    /** An ad, or null for any reason at all. An ad is never worth an error. */
    async next(): Promise<Ad | null> {
      if (spent >= SESSION_BUDGET) return null;
      spent += 1;
      try {
        const go = await (ready ??= begin());
        if (go) return await go.sdk.load(go.unit);
      } catch {
        /* no ad */
      }
      spent -= 1;
      return null;
    },
    async discard(ad: Ad) {
      (await ready)?.sdk.discard(ad);
    },
  };
}
