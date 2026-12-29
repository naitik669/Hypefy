import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { useFocusEffect } from "expo-router";
import type { Session } from "@supabase/supabase-js";
import type { PlanId } from "@hypefy/core/billing/plans";
import { must } from "@/query";
import { featureHere } from "@/features";
import { siteOrigin } from "@/site";
import { supabase } from "@/supabase";
import { COULD_NOT_BUY, COULD_NOT_RESTORE, createBilling, type BuyResult, type Loaded, type Plans } from "./play";
import { askConfirm, askSelling } from "./server";
import { playStore } from "./store";

export type PlansState = "off" | "loading" | "ready" | "failed";

/**
 * The two plans on this phone, with Google's prices, and the ways to buy and
 * restore them.
 *
 * "off" means show nothing at all: no wall, no button that opens one, and no
 * mention that plans are sold somewhere else. It is what every phone sees
 * until the server's switch is on and the installed app has Google Play in it.
 */
export function usePlans() {
  const [loaded, setLoaded] = useState<Loaded | { state: "loading" }>({ state: "loading" });
  const [busy, setBusy] = useState<PlanId | "restore" | null>(null);
  const alive = useRef(true);
  const working = useRef(false);

  const load = useCallback(async () => {
    const next = await here().then(
      (billing): Loaded | Promise<Loaded> => billing?.load() ?? { state: "off" },
      (): Loaded => ({ state: "failed" }),
    );
    if (alive.current) setLoaded(next);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Each time the screen comes to the front, not once: a plan bought on the
  // wall must have changed the screens underneath by the time you are back.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  /** One thing at a time: a second tap must not open a second sheet. */
  const run = useCallback(async <T,>(what: PlanId | "restore", refused: T, job: () => Promise<T>): Promise<T> => {
    if (working.current) return refused;
    working.current = true;
    setBusy(what);
    try {
      return await job();
    } finally {
      working.current = false;
      if (alive.current) setBusy(null);
    }
  }, []);

  const buy = useCallback(
    (plan: PlanId) =>
      run<BuyResult>(plan, { ok: false, reason: "cancelled" }, async () => {
        const offer = loaded.state === "ready" ? loaded.offers[plan] : null;
        const billing = await here().catch(() => null);
        if (!offer || !billing) return { ok: false, reason: "failed", message: COULD_NOT_BUY };
        const result = await billing.buy(plan, offer);
        // Also after "already" and "pending": both mean what is on screen is
        // out of date.
        if (result.ok || result.reason === "already" || result.reason === "pending") await load();
        return result;
      }),
    [loaded, load, run],
  );

  const restore = useCallback(
    () =>
      run<{ ok: boolean; message?: string }>("restore", { ok: false }, async () => {
        const billing = await here().catch(() => null);
        if (!billing) return { ok: false, message: COULD_NOT_RESTORE };
        const result = await billing.restore();
        if (result.ok) await load();
        return result;
      }),
    [load, run],
  );

  const retry = useCallback(() => {
    setLoaded({ state: "loading" });
    void load();
  }, [load]);

  const ready = loaded.state === "ready" ? loaded : null;
  const none: Plans = { verified: null, premium: null };
  return {
    state: loaded.state as PlansState,
    plans: ready?.plans ?? none,
    live: ready?.live ?? [],
    busy,
    buy,
    restore,
    retry,
  };
}

/** Everything the decisions need, for whoever is signed in now. */
async function here() {
  if (Platform.OS !== "android" && Platform.OS !== "ios") return null;
  // The store's own rule first, whatever the server says.
  if (featureHere("purchase.play", Platform.OS, { flags: { playBilling: true } }).state === "unavailable") return null;
  const userId = must<{ session: Session | null }>(await supabase.auth.getSession(), "who is signed in").session?.user.id;
  if (!userId) return null;
  return createBilling({
    userId,
    store: playStore,
    selling: () => askSelling(fetch, `${siteOrigin()}/api/billing/google`),
    subscriptions: async () =>
      must(await supabase.from("subscriptions").select("plan, status, provider").eq("user_id", userId), "your plans") ?? [],
    trialEligible: async () => (must(await supabase.rpc("trial_eligible", { p_uid: userId }), "free trial") as unknown) === true,
    confirm: async (purchaseToken) => {
      // Read now, not when the screen opened: Google's sheet can be up for
      // longer than a token lasts.
      const token = (await supabase.auth.getSession()).data.session?.access_token ?? null;
      return askConfirm(fetch, `${siteOrigin()}/api/billing/google/confirm`, token, purchaseToken);
    },
  });
}
