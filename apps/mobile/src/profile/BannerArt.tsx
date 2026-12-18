import { StyleSheet, View } from "react-native";
import { Image as Photo } from "expo-image";
import { bannerColors } from "@hypefy/core/banner-colors";
import { Gradient } from "@/onboarding/motion";
import { toHex, alphaOf } from "@/profile/css-color";
import { bannerPhoto } from "@/profile/banner";

/*
 * Moved from app/settings/profile.tsx so Your style draws the same banner
 * (18 Dec 2026); no change to what it draws.
 */

/** The web's ProfileBanner: aspect 3/1, the photo, else the preset's colours and top sheen. */
export function BannerArt({ bannerId, bannerUrl, isPremium }: { bannerId: string; bannerUrl: string | null; isPremium: boolean }) {
  const photo = bannerPhoto(bannerUrl, isPremium);
  return (
    <View style={[styles.bannerArt, { backgroundColor: bannerColors(bannerId).base }]}>
      {photo ? (
        <Photo source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
      ) : (
        <BannerFill bannerId={bannerId} />
      )}
    </View>
  );
}

/** A preset's gradient as the profile draws it: the tint, then the white/6 sheen. */
export function BannerFill({ bannerId }: { bannerId: string }) {
  const colors = bannerColors(bannerId);
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.base }]}>
      {colors.accent && (
        <Gradient
          x2={0.6}
          y2={1}
          stops={[
            { offset: 0, color: toHex(colors.accent), opacity: alphaOf(colors.accent) },
            { offset: 0.55, color: toHex(colors.base), opacity: 0 },
            { offset: 1, color: toHex(colors.base), opacity: 0 },
          ]}
        />
      )}
      <Gradient
        x2={0}
        y2={1}
        stops={[
          { offset: 0, color: "#ffffff", opacity: 0.06 },
          { offset: 1, color: "#ffffff", opacity: 0 },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bannerArt: { aspectRatio: 3, overflow: "hidden" },
});
