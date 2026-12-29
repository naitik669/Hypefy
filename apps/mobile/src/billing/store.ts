import { requireOptionalNativeModule } from "expo";
import type { Store, StorePurchase } from "./play";

/**
 * Google Play through expo-iap, loaded only where it exists.
 *
 * NEVER import expo-iap at the top of a file. This JavaScript is also sent to
 * phones whose installed app was built before Google Play was part of it, and
 * there the import itself throws and the app does not open. So the native
 * half is asked for by name first, and the library is loaded only if it
 * answers. tests/native-modules-lazy.test.ts holds that for the whole app.
 */
export async function playStore(): Promise<Store | null> {
  if (!requireOptionalNativeModule("ExpoIap")) return null;
  const iap = await import("expo-iap");

  const plain = (p: Awaited<ReturnType<typeof iap.getAvailablePurchases>>[number]): StorePurchase[] =>
    p.purchaseToken
      ? [
          {
            productId: p.productId,
            token: p.purchaseToken,
            // "unknown" is not proof of payment; the server is asked only
            // about what Google calls purchased.
            state: p.purchaseState === "purchased" ? "purchased" : "pending",
            acknowledged: "isAcknowledgedAndroid" in p && p.isAcknowledgedAndroid === true,
          },
        ]
      : [];

  return {
    async connect() {
      if (!(await iap.initConnection())) throw new Error("google play: no connection");
    },
    async products(ids) {
      const list = (await iap.fetchProducts({ skus: ids, type: "subs" })) ?? [];
      return list.flatMap((p) =>
        p.platform === "android" && p.type === "subs"
          ? [
              {
                id: p.id,
                offers: p.subscriptionOffers.flatMap((o) =>
                  o.offerTokenAndroid
                    ? [
                        {
                          // The library gives a base plan its own id as the offer id.
                          offerId: o.id && o.id !== o.basePlanIdAndroid ? o.id : null,
                          basePlanId: o.basePlanIdAndroid ?? null,
                          token: o.offerTokenAndroid,
                          phases: (o.pricingPhasesAndroid?.pricingPhaseList ?? []).map((f) => ({
                            price: f.formattedPrice,
                            micros: f.priceAmountMicros,
                            period: f.billingPeriod,
                          })),
                        },
                      ]
                    : [],
                ),
              },
            ]
          : [],
      );
    },
    async owned() {
      return (await iap.getAvailablePurchases({ includeSuspendedAndroid: false })).flatMap(plain);
    },
    async buy({ productId, offerToken, accountId, replaces }) {
      // finishTransaction is never called: the server tells Google the plan
      // was delivered, once it has been.
      const got = await iap.requestPurchase({
        type: "subs",
        request: {
          google: {
            skus: [productId],
            subscriptionOffers: [{ sku: productId, offerToken }],
            obfuscatedAccountId: accountId,
            ...(replaces
              ? {
                  purchaseToken: replaces.token,
                  subscriptionProductReplacementParams: {
                    oldProductId: replaces.productId,
                    replacementMode: "with-time-proration" as const,
                  },
                }
              : {}),
          },
        },
      });
      return (Array.isArray(got) ? got : got ? [got] : []).flatMap(plain);
    },
  };
}
