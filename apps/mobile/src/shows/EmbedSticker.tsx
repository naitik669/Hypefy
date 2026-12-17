import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import type { Look } from "@hypefy/core/show-looks";
import type { EmbedStyle, PostPayload, ShotPayload, ShowLayer } from "@hypefy/core/show-layers";
import { cardEdge, memberNumber, memberSince } from "@hypefy/core/profile-card";
import { Avatar } from "@/avatar";
import { family } from "@/theme";
import { Plate, ink } from "@/shows/plate";
import { gradientOf } from "@/shows/look-style";
import { toHex } from "@/profile/css-color";
import type { EmbedState } from "@/shows/embeds";

/**
 * A post, Shot or Spotlight page on a Show, and somebody's Hype card: the
 * web's EmbedSticker and HypeCardSticker (src/components/shows/LayerView.tsx,
 * HypeCard.tsx), at the web's sizes, in the four embed styles (Card, Tall,
 * Compact, Bubble). What they show is looked up when the Show is opened
 * (embeds.ts), never stored on the layer.
 *
 * Forced by the platform, and so different here:
 * - A post embed does not open anything: the phone has no single-post
 *   screen yet (the web opens /p/<id>). A Shot opens the Shots reel at it.
 * - A Hype card opens the owner's profile: the phone has no card page
 *   (the web opens /u/<handle>/card).
 * - A Spotlight page wears the web's fallback gradient (the page's own
 *   colour is not ported) and does not open: the phone has no Spotlight.
 * - The monospace lines are the system's monospace face.
 */

const MONO = "monospace";

/** The web's fallback for a picture that has not come: linear-gradient(160deg, #1b2320, #101010). */
function Blank({ width, height, radius }: { width: number; height: number; radius: number }) {
  return (
    <Svg width={width} height={height} style={{ borderRadius: radius, overflow: "hidden" }}>
      <Defs>
        <LinearGradient id="embedBlank" x1="0.2" y1="0" x2="0.8" y2="1">
          <Stop offset="0" stopColor="#1b2320" />
          <Stop offset="1" stopColor="#101010" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} rx={radius} fill="url(#embedBlank)" />
    </Svg>
  );
}

/** A Shot playing in place: muted, round and round, with how far along it is. */
function ShotLoop({ src, width, height, radius }: { src: string; width: number; height: number; radius: number }) {
  const player = useVideoPlayer(src, (p) => {
    p.loop = true;
    p.muted = true;
    p.timeUpdateEventInterval = 0.25;
    p.play();
  });
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const sub = player.addListener("timeUpdate", ({ currentTime }) => {
      const d = player.duration;
      if (d > 0) setProgress(currentTime / d);
    });
    return () => sub.remove();
  }, [player]);
  return (
    <View style={{ width, height, borderRadius: radius, overflow: "hidden" }}>
      <VideoView player={player} style={{ width, height }} contentFit="cover" nativeControls={false} />
      {height > 120 && (
        <View pointerEvents="none" style={styles.track}>
          <View style={[styles.trackFill, { width: `${progress * 100}%` }]} />
        </View>
      )}
    </View>
  );
}

export function EmbedSticker({
  layer,
  look,
  embed,
  editing,
}: {
  layer: ShowLayer;
  look: Look;
  embed: EmbedState | undefined;
  editing: boolean;
}): ReactNode {
  if (layer.type === "spotlight") {
    return (
      <View style={styles.spotlight}>
        <Svg style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="spotlightBg" x1="0.2" y1="0" x2="0.8" y2="1">
              <Stop offset="0" stopColor="#2a3a12" />
              <Stop offset="1" stopColor="#0e0e0e" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#spotlightBg)" />
        </Svg>
        <Text style={styles.spotlightTop}>SPOTLIGHT{embed?.author ? ` · @${embed.author}` : ""}</Text>
        <Text numberOfLines={4} style={styles.spotlightText}>
          {embed?.gone ? "This page has ended" : embed?.caption || "Your Spotlight page"}
        </Text>
      </View>
    );
  }

  const isShot = layer.type === "shot";
  const id = isShot ? (layer.payload as ShotPayload).shotId : (layer.payload as PostPayload).postId;
  const style: EmbedStyle = (layer.payload as PostPayload | ShotPayload).style ?? (isShot ? "tall" : "card");
  const gone = !!embed?.gone;
  const label = gone
    ? `This ${isShot ? "Shot" : "post"} is gone`
    : embed?.caption?.trim() || (isShot ? "Shot · tap to open" : "Post · tap to open");
  const plays = isShot && !gone && !!embed?.video;
  const picture = (w: number, h: number, radius: number) =>
    plays ? (
      <ShotLoop src={embed!.video!} width={w} height={h} radius={radius} />
    ) : embed?.thumb && !gone ? (
      <Image alt="" source={{ uri: embed.thumb }} style={{ width: w, height: h, borderRadius: radius }} contentFit="cover" />
    ) : (
      <Blank width={w} height={h} radius={radius} />
    );
  const byline = embed?.author ? (
    <Text numberOfLines={1} style={styles.byline}>
      @{embed.author}
    </Text>
  ) : null;

  let body: ReactNode;
  if (style === "tall") {
    body = (
      <View style={styles.tall}>
        {picture(144, 260, 0)}
        {isShot && !plays && (
          <View pointerEvents="none" style={styles.playMark}>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <Path d="M7 4.5v15l13-7.5z" fill="#fff" />
            </Svg>
          </View>
        )}
        <View style={styles.tallFoot}>
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <LinearGradient id="tallScrim" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#000" stopOpacity={0} />
                <Stop offset="1" stopColor="#000" stopOpacity={0.75} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#tallScrim)" />
          </Svg>
          {byline}
          <Text numberOfLines={1} style={styles.tallLabel}>
            {label}
          </Text>
        </View>
      </View>
    );
  } else if (style === "compact") {
    body = (
      <Plate css={{ ...look.box, padding: "7px 14px 7px 7px" }} style={styles.compact}>
        {picture(54, 54, 13)}
        <View style={styles.compactWords}>
          <Text numberOfLines={1} style={ink(look.title, 13)}>
            {label}
          </Text>
          <Text style={ink(look.sub, 11, { fontFamily: family.bold })}>
            {embed?.author ? `@${embed.author} · ` : ""}
            {isShot ? "Shot" : "Post"}
          </Text>
        </View>
      </Plate>
    );
  } else if (style === "bubble") {
    body = <View style={styles.bubble}>{picture(96, 96, 48)}</View>;
  } else {
    body = (
      <Plate css={{ ...look.box, padding: 8 }} style={styles.card}>
        {byline && <View style={styles.cardByline}>{byline}</View>}
        {picture(162, 170, 13)}
        <Text numberOfLines={1} style={[ink(look.sub, 11.5, { fontFamily: family.bold }), styles.cardLabel]}>
          {label}
        </Text>
      </Plate>
    );
  }
  // A layer whose thing is gone stops being a door to it; a post has no screen to open on the phone.
  if (editing || gone || !isShot) return body;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push({ pathname: "/shots", params: { start: id } })}>
      {body}
    </Pressable>
  );
}

/** The two ends of the owner's accent line, as hex for an SVG stop. */
export function edgeStops(hue: number | null | undefined): { from: string; to: string } {
  const g = gradientOf(cardEdge(hue));
  return g ? { from: toHex(g.from), to: toHex(g.to) } : { from: "#a3e635", to: "#a3e635" };
}

/** Somebody's Hypefy ID on a Show: the face, the name, the handle, the number and the month. */
export function HypeCardSticker({ card, editing }: { card: EmbedState | undefined; editing: boolean }): ReactNode {
  const handle = card?.author ?? null;
  const name = card?.caption?.trim() || handle || "Hypefy ID";
  const no = memberNumber(card?.memberNo ?? null);
  const since = memberSince(card?.since ?? null);
  const edge = edgeStops(card?.hue);

  const body = (
    <View style={styles.plate}>
      <View style={styles.plateInner}>
        <Text style={styles.idLabel}>HYPEFY ID</Text>
        <View style={styles.well}>
          <Avatar name={name} hue={card?.hue ?? 200} size={92} src={card?.thumb ?? undefined} />
        </View>
        <View style={{ gap: 1 }}>
          <Text numberOfLines={1} style={styles.cardName}>
            {name}
          </Text>
          {handle && (
            <Text numberOfLines={1} style={styles.cardHandle}>
              @{handle}
            </Text>
          )}
        </View>
        {(no || since) && (
          <View style={styles.cardFoot}>
            <Text style={styles.cardFootText}>{no ?? ""}</Text>
            <Text style={styles.cardFootText}>{since ?? ""}</Text>
          </View>
        )}
      </View>
      <Svg style={styles.edge} width="100%" height={3}>
        <Defs>
          <LinearGradient id={`edge${card?.hue ?? 200}`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={edge.from} />
            <Stop offset="1" stopColor={edge.to} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height={3} fill={`url(#edge${card?.hue ?? 200})`} />
      </Svg>
    </View>
  );
  // No handle: the lookup has not landed, or the account is gone. Nothing to open.
  if (editing || !handle) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Hypefy ID of @${handle}`}
      onPress={() => router.push({ pathname: "/u/[username]", params: { username: handle } })}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // left 8 right 8 top 8, h-3px, rounded 2, white/35 with a white fill
  track: { position: "absolute", left: 8, right: 8, top: 8, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.35)" },
  trackFill: { height: 3, borderRadius: 2, backgroundColor: "#fff" },
  // 180 wide, min 150 tall, padding 14, radius 22, gap 8
  spotlight: { width: 180, minHeight: 150, padding: 14, borderRadius: 22, overflow: "hidden", gap: 8 },
  spotlightTop: { fontSize: 10, fontFamily: family.extrabold, letterSpacing: 1.2, color: "#fff", opacity: 0.7 },
  spotlightText: { fontSize: 17, fontFamily: family.extrabold, lineHeight: 17 * 1.12, color: "#fff" },
  byline: { fontSize: 11.5, fontFamily: family.extrabold, color: "#fff" },
  // 150 x 266, radius 22, 3px white border, #111
  tall: { width: 150, height: 266, borderRadius: 22, borderWidth: 3, borderColor: "#fff", overflow: "hidden", backgroundColor: "#111" },
  // 46 square, radius 16, white/25, centred
  playMark: { position: "absolute", left: "50%", top: "50%", width: 46, height: 46, marginLeft: -23, marginTop: -23, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.25)", alignItems: "center", justifyContent: "center" },
  // padding 28 10 9, gap 2
  tallFoot: { position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 28, paddingHorizontal: 10, paddingBottom: 9, gap: 2 },
  tallLabel: { fontSize: 11, fontFamily: family.semibold, color: "#fff", opacity: 0.9 },
  // width 240, gap 10, row
  compact: { flexDirection: "row", alignItems: "center", gap: 10, width: 240 },
  compactWords: { flex: 1, minWidth: 0, gap: 2 },
  // 104 round, 4px lime border
  bubble: { width: 104, height: 104, borderRadius: 52, borderWidth: 4, borderColor: "#a3e635", overflow: "hidden" },
  // width 178, gap 7
  card: { width: 178, gap: 7, overflow: "hidden" },
  cardByline: { paddingHorizontal: 3 },
  cardLabel: { paddingHorizontal: 3, paddingBottom: 2 },
  // CardPlate: #0b0b0c, 1px white/9 border, radius 24; the sticker is 176 x 212
  plate: { width: 176, height: 212, borderRadius: 24, borderWidth: 1, borderColor: "rgba(255,255,255,0.09)", backgroundColor: "#0b0b0c", overflow: "hidden" },
  // flex-col gap 9, padding 11 11 13
  plateInner: { gap: 9, paddingTop: 11, paddingHorizontal: 11, paddingBottom: 13 },
  idLabel: { fontFamily: MONO, fontSize: 8, fontWeight: "700", letterSpacing: 1.6, color: "rgba(255,255,255,0.85)", textAlign: "right" },
  // Well: radius 20, white/11, padding 2, centred
  well: { alignSelf: "center", borderRadius: 20, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.11)", padding: 2 },
  cardName: { fontSize: 13, fontFamily: family.extrabold, lineHeight: 13 * 1.15, color: "#fff" },
  cardHandle: { fontFamily: MONO, fontSize: 10, color: "rgba(255,255,255,0.58)" },
  cardFoot: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  cardFootText: { fontFamily: MONO, fontSize: 8.5, letterSpacing: 0.51, color: "rgba(255,255,255,0.45)" },
  edge: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
