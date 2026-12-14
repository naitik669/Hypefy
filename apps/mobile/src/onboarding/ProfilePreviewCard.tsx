import { StyleSheet, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Avatar } from "@/avatar";
import { PROFILE_URL_PREFIX } from "@/onboarding/setup";
import { palette, type, family } from "@/theme";

/**
 * The web's ProfilePreviewCard (src/components/onboarding), the live
 * preview under every setup step: a banner tinted from the chosen colour,
 * the squircle avatar over its lower-left, the zero stats, name, handle,
 * bio, tags and the link. Every field has a placeholder so the card does
 * not jump when someone starts typing. Measurements are the web's.
 *
 * The avatar is always the colour and initial: the phone cannot pick a
 * photo until the image picker is in a native build (see setup-profile).
 */
export function ProfilePreviewCard({
  displayName,
  username,
  bio,
  tags,
  avatarHue,
  compact = false,
}: {
  displayName: string;
  username: string;
  bio: string;
  tags: string[];
  avatarHue: number;
  compact?: boolean;
}) {
  const name = displayName.trim();
  const handle = username.trim();
  const bioText = bio.trim();
  const bannerH = compact ? 56 : 80;
  const avatar = compact ? 56 : 72;
  const id = `pv${avatarHue}`;

  return (
    <View style={styles.card}>
      {/* linear-gradient(120deg, hsl(h 70% 45% / .35), hsl(h+50 65% 30% / .10) 62%), #111 */}
      <Svg width="100%" height={bannerH} style={{ backgroundColor: "#111111" }}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0.6">
            <Stop offset="0" stopColor={`hsl(${avatarHue}, 70%, 45%)`} stopOpacity={0.35} />
            <Stop
              offset="0.62"
              stopColor={`hsl(${(avatarHue + 50) % 360}, 65%, 30%)`}
              stopOpacity={0.1}
            />
            <Stop offset="1" stopColor="#111111" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={bannerH} fill={`url(#${id})`} />
      </Svg>

      <View style={styles.body}>
        <View style={styles.top}>
          <View style={[styles.avatarRing, { marginTop: compact ? -28 : -36 }]}>
            <Avatar name={name || "?"} hue={avatarHue} size={avatar} />
          </View>
          <View style={styles.stats}>
            {["Posts", "Hypers", "Hyping"].map((label) => (
              <View key={label} style={styles.stat}>
                <Text style={styles.statN}>0</Text>
                <Text style={styles.statL}>{label.toUpperCase()}</Text>
              </View>
            ))}
          </View>
        </View>

        <Text style={[styles.name, !name && styles.faint]} numberOfLines={1}>
          {name || "Your name"}
        </Text>
        <Text style={[styles.handle, !handle && styles.faint]}>@{handle || "username"}</Text>
        <Text style={[styles.bio, !bioText && styles.bioEmpty]}>{bioText || "Your bio goes here"}</Text>

        <View style={styles.tags}>
          {tags.length > 0 ? (
            tags.map((t) => (
              <Text key={t} style={styles.tag}>
                {t}
              </Text>
            ))
          ) : (
            <Text style={[styles.tag, styles.tagEmpty]}>Your tags</Text>
          )}
        </View>

        <Text style={styles.link} numberOfLines={1}>
          {PROFILE_URL_PREFIX}
          {handle || "username"}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: "hidden",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  body: { paddingHorizontal: 16, paddingBottom: 16 },
  top: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  avatarRing: {
    borderRadius: 22,
    borderWidth: 4,
    borderColor: palette.surface,
    overflow: "hidden",
  },
  stats: { flexDirection: "row", gap: 16, paddingBottom: 4 },
  stat: { alignItems: "center" },
  statN: { color: "rgba(255,255,255,0.7)", fontFamily: family.bold, fontSize: type.sm },
  statL: { color: palette.faint, fontFamily: family.normal, fontSize: 10, letterSpacing: 0.8 },
  name: {
    marginTop: 8,
    color: palette.foreground,
    fontFamily: family.bold,
    fontSize: type.base,
    letterSpacing: -0.3,
  },
  handle: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  faint: { color: palette.faint },
  bio: {
    marginTop: 6,
    color: "rgba(255,255,255,0.9)",
    fontFamily: family.normal,
    fontSize: type.sm,
    lineHeight: 19,
  },
  bioEmpty: { color: palette.faint, fontStyle: "italic" },
  tags: { marginTop: 10, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: {
    overflow: "hidden",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    paddingHorizontal: 10,
    paddingVertical: 4,
    color: palette.foreground,
    fontFamily: family.medium,
    fontSize: type.xs,
  },
  tagEmpty: { borderStyle: "dashed", backgroundColor: "transparent", color: palette.faint },
  link: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    color: palette.faint,
    fontFamily: family.normal,
    fontSize: 11,
  },
});
