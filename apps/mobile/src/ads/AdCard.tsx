import { Linking, StyleSheet, Text, View } from "react-native";
import { Megaphone } from "lucide-react-native";
import { family, palette, type } from "@/theme";
import { siteOrigin } from "@/site";
import type { LoadedAd } from "./sdk";

/**
 * An ad in the feed: the website's AdFeedCard, with Google's app ads inside.
 *
 * Same card, same header (Hypefy's megaphone, never the advertiser's face
 * where an author goes), same AD chip, same line under it, and no Hype or
 * Comment row, because it is not a post you can talk to.
 *
 * What the platform forces to differ: on the website Google draws the whole
 * ad in its own frame. In an app it hands over the pieces and the app draws
 * them, so the picture, headline and button here are ours to lay out, each
 * wrapped so Google knows which is which. Taps belong to Google: nothing
 * inside may be a Pressable, or the tap would be ours and not counted. Google
 * adds its own AdChoices mark in the top corner.
 */
export function AdCard({ loaded: { ad, kit } }: { loaded: LoadedAd }) {
  const { NativeAdView, NativeAsset, NativeAssetType, NativeMediaView } = kit;
  return (
    <View style={styles.card}>
      <NativeAdView nativeAd={ad}>
        <View style={styles.head}>
          <View style={styles.mark}>
            <Megaphone size={18} color={palette.muted} />
          </View>
          <Text style={styles.sponsored}>Sponsored</Text>
          <View style={styles.chip}>
            <Megaphone size={9} color={palette.muted} />
            <Text style={styles.chipText}>AD</Text>
          </View>
        </View>
        <View style={styles.box}>
          <NativeMediaView style={styles.media} resizeMode="cover" />
          <View style={styles.words}>
            <NativeAsset assetType={NativeAssetType.HEADLINE}>
              <Text style={styles.headline} numberOfLines={2}>
                {ad.headline}
              </Text>
            </NativeAsset>
            {ad.advertiser ? (
              <NativeAsset assetType={NativeAssetType.ADVERTISER}>
                <Text style={styles.advertiser} numberOfLines={1}>
                  {ad.advertiser}
                </Text>
              </NativeAsset>
            ) : null}
            {ad.body ? (
              <NativeAsset assetType={NativeAssetType.BODY}>
                <Text style={styles.body} numberOfLines={2}>
                  {ad.body}
                </Text>
              </NativeAsset>
            ) : null}
            {ad.callToAction ? (
              <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
                <Text style={styles.action} numberOfLines={1}>
                  {ad.callToAction}
                </Text>
              </NativeAsset>
            ) : null}
          </View>
        </View>
      </NativeAdView>
      <Text style={styles.why}>
        Ads keep Hypefy free.{" "}
        <Text accessibilityRole="link" style={styles.link} onPress={() => void Linking.openURL(`${siteOrigin()}/privacy#ads`)}>
          Why am I seeing this?
        </Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // border-b border-border/50 pb-3, as FeedCard
  card: { paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "rgba(42, 42, 42, 0.5)" },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  // h-10 w-10 rounded-[30%] bg-surface
  mark: { height: 40, width: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: palette.surface },
  sponsored: { flex: 1, color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  // rounded-pill bg-surface px-2 py-0.5 text-[10px] font-black
  chip: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, backgroundColor: palette.surface, paddingHorizontal: 8, paddingVertical: 2 },
  chipText: { color: palette.muted, fontFamily: family.black, fontSize: 10, letterSpacing: 0.25 },
  // mx-4 rounded-2xl bg-elevated
  box: { marginHorizontal: 16, borderRadius: 16, overflow: "hidden", backgroundColor: palette.elevated },
  // One shape whatever the ad's own, as the website's box never changes height.
  media: { width: "100%", aspectRatio: 1.91 },
  words: { gap: 4, padding: 12 },
  headline: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  advertiser: { color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  body: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  action: {
    marginTop: 8,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: palette.surface,
    color: palette.foreground,
    fontFamily: family.bold,
    fontSize: type.sm,
    textAlign: "center",
    paddingVertical: 12,
  },
  why: { paddingHorizontal: 16, paddingTop: 8, color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  link: { textDecorationLine: "underline" },
});
