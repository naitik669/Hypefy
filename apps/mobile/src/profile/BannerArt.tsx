import { StyleSheet, View } from "react-native";
import { Image as Photo } from "expo-image";
import { EMPTY_BANNER } from "@hypefy/core/profile";
import { bannerPhoto } from "@/profile/banner";

/*
 * Moved from app/settings/profile.tsx so Your style draws the same banner
 * (18 Dec 2026).
 */

/** The web's ProfileBanner: aspect 3/1, the photo, else plain dark grey. */
export function BannerArt({ bannerUrl, isPremium }: { bannerUrl: string | null; isPremium: boolean }) {
  const photo = bannerPhoto(bannerUrl, isPremium);
  return (
    <View style={styles.bannerArt}>
      {photo && (
        <Photo source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bannerArt: { aspectRatio: 3, overflow: "hidden", backgroundColor: EMPTY_BANNER },
});
