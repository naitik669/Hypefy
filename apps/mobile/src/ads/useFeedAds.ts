import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import { featureHere } from "@/features";
import { siteOrigin } from "@/site";
import { supabase } from "@/supabase";
import { must } from "@/query";
import { adPlaces, askUnit, createAds, nextPlace } from "./ads";
import { adSdk, type LoadedAd } from "./sdk";
import type { Session } from "@supabase/supabase-js";

/** One per sitting and per person, so the budget outlives a refresh. */
let sitting: { who: string; ads: ReturnType<typeof createAds<LoadedAd>> } | null = null;

function adsFor(who: string) {
  if (sitting?.who !== who) {
    sitting = {
      who,
      ads: createAds<LoadedAd>({
        sdk: adSdk,
        unit: async () => {
          const { session } = must<{ session: Session | null }>(await supabase.auth.getSession(), "who is signed in");
          return askUnit(fetch, `${siteOrigin()}/api/ads/context`, session?.access_token ?? null);
        },
      }),
    };
  }
  return sitting.ads;
}

type Held = { load: unknown; byPost: Record<string, LoadedAd> };
export type FeedAd = { id: string; slot: number; loaded: LoadedAd };

/**
 * The ads to draw in a feed that is on screen.
 *
 * `load` is the feed's own list as it was loaded: a new one is a new page, so
 * its ads are let go and new ones asked for as the reader gets near them.
 *
 * Asking happens as posts come into view, and nothing is drawn again until an
 * ad has arrived, so scrolling costs the feed nothing.
 */
export function useFeedAds(viewerId: string | null, load: unknown, postIds: readonly string[], shotSlots: readonly number[]) {
  const [held, setHeld] = useState<Held>({ load, byPost: {} });
  const places = useMemo(() => adPlaces(postIds, shotSlots), [postIds, shotSlots]);

  /** What the list's handler reads, which must itself never change. */
  const now = useRef({ viewerId, load, postIds, places, lowest: -1, tried: new Set<string>() });
  useEffect(() => {
    const was = now.current;
    const same = was.load === load;
    now.current = { viewerId, load, postIds, places, lowest: same ? was.lowest : -1, tried: same ? was.tried : new Set() };
  }, [viewerId, load, postIds, places]);

  const onSeen = useCallback((ids: readonly string[]) => {
    const at = now.current;
    if (!at.viewerId || !allowedHere()) return;
    at.lowest = Math.max(-1, ...ids.map((id) => at.postIds.indexOf(id)));
    if (at.lowest < 0) return;
    const above = nextPlace(at.places, at.lowest, at.tried);
    if (!above) return;
    at.tried.add(above);
    const ads = adsFor(at.viewerId);
    void ads.next().then((loaded) => {
      if (!loaded) return;
      const then = now.current;
      // Too late: the feed was refreshed, or the reader got there first and
      // adding a card above them would move what they are looking at.
      const slot = then.places.find((p) => p.above === above)?.slot ?? -1;
      if (then.load !== at.load || slot <= then.lowest + 1) return ads.discard(loaded);
      setHeld((was) => ({ load: at.load, byPost: { ...(was.load === at.load ? was.byPost : {}), [above]: loaded } }));
    });
  }, []);

  // Ads of a feed that is gone are given back to Google.
  useEffect(() => {
    const mine = Object.values(held.byPost);
    return () => {
      if (now.current.load !== held.load) for (const { ad } of mine) ad.destroy();
    };
  }, [held]);

  const ads = useMemo<FeedAd[]>(
    () =>
      held.load === load
        ? places.flatMap(({ above, slot }) => (held.byPost[above] ? [{ id: above, slot, loaded: held.byPost[above] }] : []))
        : [],
    [held, load, places],
  );
  return { ads, onSeen };
}

function allowedHere(): boolean {
  if (Platform.OS !== "android" && Platform.OS !== "ios") return false;
  return featureHere("ads.app", Platform.OS, { flags: { admob: true } }).state !== "unavailable";
}
