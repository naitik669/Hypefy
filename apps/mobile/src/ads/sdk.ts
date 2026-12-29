import { TurboModuleRegistry } from "react-native";
import type { NativeAd } from "react-native-google-mobile-ads";
import type { AdSdk } from "./ads";

/**
 * Google's ads library, loaded only where it exists: see the note in
 * src/billing/store.ts, which is the same rule for the same reason.
 *
 * What comes back carries the library's own views, because the card that
 * draws an ad cannot import them either.
 */
export type LoadedAd = {
  ad: NativeAd;
  kit: Pick<typeof import("react-native-google-mobile-ads"), "NativeAdView" | "NativeAsset" | "NativeAssetType" | "NativeMediaView">;
};

export async function adSdk(): Promise<AdSdk<LoadedAd> | null> {
  if (!TurboModuleRegistry.get("RNGoogleMobileAdsModule")) return null;
  const lib = await import("react-native-google-mobile-ads");
  const { NativeAdView, NativeAsset, NativeAssetType, NativeMediaView } = lib;
  const kit = { NativeAdView, NativeAsset, NativeAssetType, NativeMediaView };

  return {
    async start() {
      const consent = await lib.AdsConsent.gatherConsent();
      if (!consent.canRequestAds) return false;
      // Where Google says a person must be able to change their answer later,
      // the app needs a settings row for it. It has none, so no ads there.
      if (consent.privacyOptionsRequirementStatus === lib.AdsConsentPrivacyOptionsRequirementStatus.REQUIRED) return false;
      // Before starting, or the first ad could be one the rating excludes.
      await lib.default().setRequestConfiguration({ maxAdContentRating: lib.MaxAdContentRating.T });
      await lib.default().initialize();
      return true;
    },
    async load(unit) {
      const ad = await lib.NativeAd.createForAdRequest(unit, { requestNonPersonalizedAdsOnly: true, startVideoMuted: true });
      return { ad, kit };
    },
    discard({ ad }) {
      ad.destroy();
    },
  };
}
