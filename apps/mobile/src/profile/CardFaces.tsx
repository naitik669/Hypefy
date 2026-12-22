import { useState, type ReactNode } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop, SvgXml } from "react-native-svg";
import { Image } from "expo-image";
import { LayoutGrid, Users } from "lucide-react-native";
import { prettyUrl, safeHref, type ProfileLink } from "@hypefy/core/profile-card";
import { hypefyQrSvg } from "@hypefy/core/qr-code";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { DisplayName } from "@/cosmetics/DisplayName";
import { VerifiedStar } from "@/glyphs";
import { hslToHex } from "@/profile/css-color";
import { family, palette } from "@/theme";
import { handleLine, idRows, photoFallback, type CardData } from "./card";

/**
 * The two faces of the profile card: the web's CardPlate, ProfileCardFaces
 * and HypefyIdFace, drawn with the same measurements.
 *
 * Platform differences, and why:
 * - The web's font-mono is the system monospace face here, as it is in the
 *   phone's other mono lines; the app bundles no mono font.
 * - The back has no "Save ID" button. The web draws the card onto a canvas
 *   and downloads it; the phone has no canvas, and saving a picture to the
 *   gallery needs a native module this build does not carry. Turning that
 *   on means a native build, which is not started casually.
 */

const MONO = "monospace";
export const WELL_RADIUS = 20;

/** The plate both faces sit on: matte black, a hairline, and the accent edge along the foot. */
export function CardPlate({ children, edge, style }: { children: ReactNode; edge: string; style?: object }) {
  return (
    <View style={[styles.plate, style]}>
      {children}
      <View pointerEvents="none" style={[styles.edge, { backgroundColor: edge }]} />
    </View>
  );
}

/** Three nested radii, 20/18/17: a grey rim, a black gap, then the picture. */
export function Well({ children, style }: { children: ReactNode; style?: object }) {
  return (
    <View style={[styles.wellOuter, style]}>
      <View style={styles.wellMid}>
        <View style={styles.wellInner}>{children}</View>
      </View>
    </View>
  );
}

export function PlateFoot({ side, onFlip }: { side: "front" | "back"; onFlip: () => void }) {
  return (
    <View style={styles.foot}>
      <Text style={styles.footLabel}>{side === "front" ? "HYPEFY ID" : "PROFILE"}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={side === "front" ? "Turn the card over to the Hypefy ID" : "Turn the card back to the profile"}
        onPress={onFlip}
        hitSlop={6}
        style={({ pressed }) => [styles.flip, pressed && styles.pressed]}
      >
        <FlipGlyph size={18} color="rgba(255,255,255,0.6)" />
      </Pressable>
    </View>
  );
}

/* ── Front ─────────────────────────────────────────────────────────────── */

export type FrontProps = {
  data: CardData;
  links: ProfileLink[];
  loading: boolean;
  edge: string;
  /** The Follow button, or null on your own card. */
  follow: ReactNode;
  onPhoto: () => void;
  onShare: () => void;
  onFlip: () => void;
};

export function CardFront({ data, links, loading, edge, follow, onPhoto, onShare, onFlip }: FrontProps) {
  const handle = handleLine(data);
  return (
    <CardPlate edge={edge}>
      <View style={styles.photoPad}>
        <Well style={styles.fullWidth}>
          <Photo data={data} onPhoto={onPhoto} />
        </Well>
      </View>
      <View style={styles.frontBody}>
        <View>
          <View style={styles.nameRow}>
            {/* Wraps rather than truncating, to two lines, as the web does:
                a name is the one thing on the card never cut short. */}
            <DisplayName name={data.name} profile={data.cosmetics} size={22} numberOfLines={2} style={styles.name} />
            {data.verified && <VerifiedStar size={18} />}
          </View>
          {handle && <HandleLine data={data} />}
        </View>
        {data.bio ? (
          <Text numberOfLines={3} style={styles.bio}>
            {data.bio}
          </Text>
        ) : null}
        {data.tags.length > 0 && (
          <View style={styles.tags}>
            {data.tags.map((t) => (
              <Text key={t} style={styles.tag}>
                {t.toUpperCase()}
              </Text>
            ))}
          </View>
        )}
        <View style={styles.stats}>
          <View style={styles.stat} accessibilityLabel={`${data.stats.followers} followers`}>
            <Users size={15} color="rgba(255,255,255,0.45)" />
            <Text style={styles.statN}>{data.stats.followers.toLocaleString()}</Text>
          </View>
          <View style={styles.stat} accessibilityLabel={`${data.stats.posts} posts`}>
            <LayoutGrid size={15} color="rgba(255,255,255,0.45)" />
            <Text style={styles.statN}>{data.stats.posts.toLocaleString()}</Text>
          </View>
          {follow ? <View style={styles.followSeat}>{follow}</View> : null}
        </View>
        {/* The share glyph alone, under the Follow button on the same edge. */}
        <View style={styles.shareRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share this card"
            onPress={onShare}
            style={({ pressed }) => [styles.share, pressed && styles.pressed]}
          >
            <ShareNodesGlyph size={17} color="rgba(255,255,255,0.55)" />
          </Pressable>
        </View>
        {!loading && <Links links={links} />}
      </View>
      <PlateFoot side="front" onFlip={onFlip} />
    </CardPlate>
  );
}

function HandleLine({ data }: { data: CardData }) {
  // handleLine joins the two halves; drawn here with the dot dimmer, as the web does.
  const pronounsPart = handleLine({ ...data, username: null });
  return (
    <Text style={styles.handle}>
      {data.username ? `@${data.username}` : ""}
      {data.username && pronounsPart ? <Text style={styles.handleDot}>{"  ·  "}</Text> : null}
      {pronounsPart ?? ""}
    </Text>
  );
}

/** Their photo, square, or their colour and initial when there is none. */
function Photo({ data, onPhoto }: { data: CardData; onPhoto: () => void }) {
  if (!data.avatarUrl) {
    const f = photoFallback(data);
    return (
      <View style={styles.square}>
        {/* The web's linear-gradient(140deg, …) on a square: the line runs
            through the centre at 140 degrees, corner to corner. */}
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
          <Defs>
            <LinearGradient id={`card-${data.hue}`} x1="0.047" y1="-0.04" x2="0.953" y2="1.04">
              <Stop offset="0" stopColor={hslToHex(f.from) ?? "#888888"} />
              <Stop offset="1" stopColor={hslToHex(f.to) ?? "#444444"} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#card-${data.hue})`} />
        </Svg>
        <Text style={styles.initial}>{f.initial}</Text>
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="View photo" onPress={onPhoto} style={styles.square}>
      {/* The full crop: this square is wider than the small copy avatar_url points at. */}
      <Image source={{ uri: avatarFullUrl(data.avatarUrl) }} style={StyleSheet.absoluteFill} contentFit="cover" />
    </Pressable>
  );
}

/** Link buttons, each opened in the browser. A link that is not http(s) is left off. */
function Links({ links }: { links: ProfileLink[] }) {
  if (links.length === 0) return null;
  return (
    <View style={styles.links}>
      {links.map((l) => {
        const href = safeHref(l.url);
        if (!href) return null;
        return (
          <Pressable
            key={l.id}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(href).catch(() => {})}
            style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
          >
            <Text style={styles.linkLabel}>{l.label}</Text>
            <Text numberOfLines={1} style={styles.linkUrl}>
              {prettyUrl(href)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ── Back: the Hypefy ID ──────────────────────────────────────────────── */

export function IdFace({ data, url, edge, onFlip }: { data: CardData; url: string; edge: string; onFlip: () => void }) {
  const rows = idRows(data);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  // aspect-square h-full max-w-full: as tall as the room, never wider than the card.
  const side = box ? Math.max(0, Math.min(box.w, box.h)) : 0;
  const qr = side > 0 ? hypefyQrSvg(url, Math.round(side * 0.88)) : null;
  return (
    <CardPlate edge={edge} style={styles.fill}>
      <View style={styles.backBody}>
        <View style={styles.backHeader}>
          <Text style={styles.backTitle}>HYPEFY ID</Text>
        </View>
        <View
          style={styles.qrRoom}
          onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        >
          {side > 0 && (
            <Well style={{ width: side, height: side }}>
              <View style={styles.qrTile} accessibilityLabel={`QR code opening ${prettyUrl(url)}`}>
                {qr ? <SvgXml xml={qr} width="100%" height="100%" /> : null}
              </View>
            </Well>
          )}
        </View>
        <Text style={styles.scan}>SCAN TO OPEN</Text>
        <View style={styles.backName}>
          <View style={styles.nameRow}>
            <Text numberOfLines={1} style={styles.backNameText}>
              {data.name}
            </Text>
            {data.verified && <VerifiedStar size={16} />}
          </View>
          {data.username && <Text style={styles.backHandle}>@{data.username}</Text>}
        </View>
        <View style={styles.rows}>
          {rows.map((r) => (
            <View key={r.label} style={styles.row}>
              <Text style={styles.rowLabel}>{r.label.toUpperCase()}</Text>
              <Text numberOfLines={1} style={[styles.rowValue, r.strong && styles.rowStrong, r.lower && styles.rowLower]}>
                {r.value}
              </Text>
            </View>
          ))}
        </View>
        <View style={styles.mark}>
          <Text style={styles.wordmark}>
            Hypefy<Text style={{ color: edge }}>.</Text>
          </Text>
        </View>
      </View>
      <PlateFoot side="back" onFlip={onFlip} />
    </CardPlate>
  );
}

/* ── Glyphs: ShareIcon.tsx's ShareNodesIcon and FlipIcon, path for path ── */

export function ShareNodesGlyph({ size, color }: { size: number; color: string }) {
  const s = { stroke: color, strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="17.5" cy="5.5" r="2.6" {...s} />
      <Circle cx="6.5" cy="12" r="2.6" {...s} />
      <Circle cx="17.5" cy="18.5" r="2.6" {...s} />
      <Path d="m8.75 10.7 6.5-3.9" {...s} />
      <Path d="m8.75 13.3 6.5 3.9" {...s} />
    </Svg>
  );
}

export function FlipGlyph({ size, color }: { size: number; color: string }) {
  const s = { stroke: color, strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="7.6" y="7.6" width="8.8" height="8.8" rx="1.8" {...s} />
      <Path d="M12 2.7a9.3 9.3 0 0 1 9.3 9.3" {...s} />
      <Path d="M12 21.3A9.3 9.3 0 0 1 2.7 12" {...s} />
      <Path d="m18.1 1.9 3.6 2.4-2.4 3.6" {...s} />
      <Path d="m5.9 22.1-3.6-2.4 2.4-3.6" {...s} />
    </Svg>
  );
}

const W = (a: number) => `rgba(255,255,255,${a})`;

const styles = StyleSheet.create({
  plate: {
    backgroundColor: "#0b0b0c",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: W(0.09),
    overflow: "hidden",
  },
  fill: { flex: 1 },
  edge: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3 },
  wellOuter: { borderRadius: WELL_RADIUS, overflow: "hidden", backgroundColor: W(0.11), padding: 2 },
  wellMid: { flex: 1, borderRadius: WELL_RADIUS - 2, overflow: "hidden", backgroundColor: "#000", padding: 1 },
  wellInner: { flex: 1, borderRadius: WELL_RADIUS - 3, overflow: "hidden" },
  foot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: W(0.08),
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  footLabel: { fontFamily: MONO, fontWeight: "700", fontSize: 9.5, letterSpacing: 2.09, color: W(0.55) },
  flip: { marginLeft: "auto", width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.7, transform: [{ scale: 0.9 }] },
  photoPad: { padding: 10 },
  fullWidth: { width: "100%" },
  square: { width: "100%", aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  initial: { fontFamily: family.extrabold, fontSize: 110, color: W(0.9) },
  frontBody: { flexGrow: 1, gap: 10, paddingHorizontal: 16, paddingBottom: 4 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flexShrink: 1, fontFamily: family.extrabold, lineHeight: 24, letterSpacing: -0.55 },
  handle: { marginTop: 8, fontFamily: MONO, fontSize: 12, color: W(0.45) },
  handleDot: { color: W(0.25) },
  bio: { fontFamily: family.normal, fontSize: 13.5, lineHeight: 22, color: W(0.7) },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: {
    borderRadius: 6,
    overflow: "hidden",
    paddingHorizontal: 8,
    paddingVertical: 3,
    fontFamily: family.bold,
    fontSize: 10.5,
    letterSpacing: 0.26,
    color: W(0.7),
    backgroundColor: W(0.05),
  },
  stats: { flexDirection: "row", alignItems: "center", gap: 16 },
  stat: { flexDirection: "row", alignItems: "center", gap: 6 },
  statN: { fontFamily: family.extrabold, fontSize: 14, color: palette.foreground, fontVariant: ["tabular-nums"] },
  followSeat: { marginLeft: "auto" },
  shareRow: { flexDirection: "row", justifyContent: "flex-end" },
  share: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  links: { gap: 8, paddingTop: 2 },
  link: { alignItems: "center", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: W(0.05) },
  linkPressed: { backgroundColor: W(0.08), transform: [{ scale: 0.99 }] },
  linkLabel: { fontFamily: family.bold, fontSize: 14, color: "#ffffff", textAlign: "center" },
  linkUrl: { marginTop: 2, fontFamily: family.normal, fontSize: 10, color: W(0.45) },
  backBody: { flex: 1, paddingHorizontal: 16, paddingTop: 16 },
  backHeader: { flexDirection: "row" },
  backTitle: { marginLeft: "auto", fontFamily: MONO, fontWeight: "700", fontSize: 10, letterSpacing: 2, color: W(0.85) },
  // The floor only binds on a short phone; elsewhere the code takes the slack.
  qrRoom: { marginTop: 14, flex: 1, minHeight: 130, alignItems: "center", justifyContent: "center" },
  qrTile: { flex: 1, backgroundColor: "#ffffff", padding: "6%" },
  scan: { marginTop: 8, textAlign: "center", fontFamily: MONO, fontSize: 9, letterSpacing: 2.16, color: W(0.35) },
  backName: { marginTop: 10 },
  backNameText: { flexShrink: 1, fontFamily: family.extrabold, fontSize: 18, letterSpacing: -0.45, color: palette.foreground },
  backHandle: { fontFamily: MONO, fontSize: 11.5, color: W(0.45) },
  rows: { marginTop: 12, borderTopWidth: 1, borderTopColor: W(0.1) },
  row: { flexDirection: "row", alignItems: "baseline", gap: 12, borderBottomWidth: 1, borderBottomColor: W(0.1), paddingVertical: 5 },
  rowLabel: { width: 66, fontFamily: MONO, fontSize: 9, letterSpacing: 1.44, color: W(0.35) },
  rowValue: { flex: 1, fontFamily: MONO, fontWeight: "600", fontSize: 11.5, color: W(0.85), fontVariant: ["tabular-nums"] },
  rowStrong: { fontWeight: "700", fontSize: 13, letterSpacing: 0.78, color: "#ffffff" },
  rowLower: { color: W(0.7) },
  mark: { alignItems: "center", paddingTop: 12, paddingBottom: 10 },
  wordmark: { fontFamily: family.extrabold, fontSize: 15, letterSpacing: -0.4, color: W(0.85) },
});
