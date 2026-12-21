import { useEffect, useRef, useState, type ReactNode } from "react";
import { isResultKind } from "@hypefy/core/show-results";
import { Animated, Easing, Linking, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import {
  DESIGN_WIDTH,
  type MusicPayload,
  type ShowLayer,
  type StickerPayload,
  type TextPayload,
  type LocationPayload,
  type LinkPayload,
  type MentionPayload,
  type HashtagPayload,
  type TimePayload,
  type PollPayload,
  type QuestionPayload,
  type QuizPayload,
  type SliderPayload,
  type CountdownPayload,
} from "@hypefy/core/show-layers";
import type { StickerState } from "@hypefy/core/show-stickers";
import { lookFor, type Look } from "@hypefy/core/show-looks";
import { family } from "@/theme";
import { Plate, ink } from "@/shows/plate";
import { ShowPoll, ShowQuestion } from "@/shows/PollSticker";
import { ShowAddYours, ShowCountdown, ShowQuiz, ShowSlider } from "@/shows/LiveSticker";
import type { PollState } from "@/shows/answer";
import { EmbedSticker, HypeCardSticker } from "@/shows/EmbedSticker";
import type { EmbedState } from "@/shows/embeds";
import { ANSWERED, DRAWN, OPENS, WAVE_BARS, calloutFor, discWedges, linkHost, placeLayer, timeLabel, type Callout } from "@/shows/layers";

/**
 * The words, emoji, songs, mentions, tags, links, places and times drawn
 * over a Show: the web's LayerStack and LayerBody
 * (src/components/shows/LayerView.tsx), for the kinds in DRAWN. Each body
 * keeps the web's sizes, written at DESIGN_WIDTH and scaled with the frame
 * (placeLayer), and its look comes from core's show-looks through
 * look-style.
 *
 * Forced by the platform, and so drawn differently here:
 * - No CSS translate(-50%, -50%): each layer is laid out in a box twice
 *   the design width, centred on its point, so it sits centred on (x, y)
 *   without measuring itself first.
 * - The disc's conic gradient is cut into wedges (discWedges); a gradient
 *   plate is painted with react-native-svg, corner to corner.
 * - The callout's position below or above a turned sticker ignores the
 *   turn, and it is kept on the screen; the web hangs it off the sticker.
 * - Android draws no shadow under a view without a fill, so the Bare
 *   emoji's drop shadow and the boxes' glows show on iOS only.
 *
 * Polls and questions (PollSticker.tsx), quizzes, Hype sliders,
 * countdowns and Add yours (LiveSticker.tsx) are answered in place, with what the viewer
 * loaded for them in `live`.
 *
 * Not ported yet: the song itself playing.
 */

/** What the answering stickers need from the viewer. */
export type LiveState = {
  showId: string;
  polls: Record<string, PollState>;
  answers: Record<string, string>;
  /** Sliders, reminders (show_sticker_state). */
  stickers: StickerState;
  isAuthor: boolean;
  /** Whether you hyped this Show, and how to, for the Hype meter. */
  hyped: boolean;
  onHype: () => void;
  /** Drawn on the Show creator: there to be seen, not answered. */
  preview?: boolean;
  /** What the embedded posts, Shots, pages and Hype cards look like now (embeds.ts). */
  embeds?: Record<string, EmbedState>;
  /**
   * The author's tap on one of their own answerable stickers: open the
   * results at it (the web's LayerView onResults). Nothing on your own Show
   * asks you to vote, so a tap is free to mean "show me".
   */
  onResults?: (layerId: string) => void;
};

const DESIGN_BOX = DESIGN_WIDTH * 2;
const DESIGN_BOX_HEIGHT = 1600;
const WHITE = "#ffffff";

export function LayerStack({
  layers,
  frame,
  live,
  onHold,
}: {
  layers: ShowLayer[];
  frame: { width: number; height: number };
  live: LiveState;
  /** A callout is open: hold the Show, as the web does while one has focus. */
  onHold?: (held: boolean) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const hold = useRef(onHold);
  useEffect(() => {
    hold.current = onHold;
  });
  useEffect(() => {
    hold.current?.(open !== null || typing);
  }, [open, typing]);

  if (frame.width <= 0 || frame.height <= 0) return null;
  const drawn = layers.filter((layer) => DRAWN.has(layer.type));
  const opened = drawn.find((layer) => layer.id === open) ?? null;
  const callout = opened ? calloutFor(opened) : null;

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {drawn.map((layer) => {
        const at = placeLayer(layer, frame);
        const tap = calloutFor(layer);
        const results = !live.preview && live.isAuthor && live.onResults && isResultKind(layer.type) ? live.onResults : null;
        const look = lookFor(layer.type, layer.look, layer.tint);
        const body = <LayerBody layer={layer} look={look} live={live} onTyping={setTyping} />;
        if (!body) return null;
        return (
          <View
            key={layer.id}
            pointerEvents="box-none"
            style={[
              styles.slot,
              { left: at.x - DESIGN_BOX / 2, top: at.y - DESIGN_BOX_HEIGHT / 2 },
            ]}
          >
            <View
              pointerEvents={tap || results || ANSWERED.has(layer.type) || (OPENS.has(layer.type) && !live.preview) ? "box-none" : "none"}
              style={{ transform: [{ rotate: at.rotate }, { scale: at.scale }] }}
              onLayout={(e: LayoutChangeEvent) => {
                const h = e.nativeEvent.layout.height;
                setHeights((was) => (was[layer.id] === h ? was : { ...was, [layer.id]: h }));
              }}
            >
              {tap ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${tap.kind}: ${tap.title}`}
                  onPress={() => setOpen((was) => (was === layer.id ? null : layer.id))}
                >
                  {body}
                </Pressable>
              ) : results ? (
                <Pressable accessibilityRole="button" accessibilityLabel="See results" onPress={() => results(layer.id)}>
                  {body}
                </Pressable>
              ) : (
                body
              )}
            </View>
          </View>
        );
      })}

      {opened && callout && (
        <>
          {/* While it is open, a tap anywhere closes it rather than moving the Show on. */}
          <Pressable
            accessibilityLabel="Close"
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(null)}
          />
          <CalloutCard
            callout={callout}
            look={lookFor(opened.type, opened.look, opened.tint)}
            frame={frame}
            at={placeLayer(opened, frame)}
            height={heights[opened.id] ?? 0}
            onGo={() => setOpen(null)}
          />
        </>
      )}
    </View>
  );
}

/** One layer's own appearance, with no place of its own (web LayerBody). */
export function LayerBody({
  layer,
  look,
  live,
  onTyping,
}: {
  layer: ShowLayer;
  look: Look;
  live: LiveState;
  onTyping?: (typing: boolean) => void;
}): ReactNode {
  switch (layer.type) {
    case "text": {
      const { text } = layer.payload as TextPayload;
      return (
        <Plate css={look.box} style={{ maxWidth: DESIGN_WIDTH * 0.78 }}>
          <Text style={ink({ ...look.title, fontWeight: 800 }, 34, { lineHeight: 34 * 1.1, textAlign: "center" })}>{text}</Text>
        </Plate>
      );
    }
    case "sticker": {
      const { emoji } = layer.payload as StickerPayload;
      return (
        <Plate css={look.box} style={styles.center}>
          <Text accessibilityLabel="Sticker" style={styles.emoji}>
            {emoji}
          </Text>
        </Plate>
      );
    }
    case "music":
      return <MusicSticker track={layer.payload as MusicPayload} look={look} />;
    case "mention": {
      const { username } = layer.payload as MentionPayload;
      return (
        <Plate css={look.box}>
          <Text style={ink(look.title, 15)}>@{username}</Text>
        </Plate>
      );
    }
    case "hashtag": {
      const { tag } = layer.payload as HashtagPayload;
      return (
        <Plate css={look.box}>
          <Text style={ink(look.title, 15)}>#{tag}</Text>
        </Plate>
      );
    }
    case "link": {
      const { url } = layer.payload as LinkPayload;
      return (
        <Plate css={look.box} style={[styles.row, { gap: 9, maxWidth: 230 }]}>
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={look.ink} strokeWidth={2.4} strokeLinecap="round">
            <Path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
            <Path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
          </Svg>
          <Text numberOfLines={1} style={[ink(look.title, 12.5), styles.shrink]}>
            {linkHost(url)}
          </Text>
        </Plate>
      );
    }
    case "location": {
      const { place, area } = layer.payload as LocationPayload;
      return (
        <Plate css={look.box} style={[styles.row, { gap: 7, maxWidth: 260 }]}>
          <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={look.ink} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
            <Circle cx={12} cy={9.5} r={2.5} />
          </Svg>
          <View style={styles.shrink}>
            <Text numberOfLines={1} style={ink(look.title, 14, { lineHeight: 14 * 1.15 })}>
              {place}
            </Text>
            {area ? (
              <Text numberOfLines={1} style={ink(look.sub, 10.5, { lineHeight: 10.5 * 1.15 })}>
                {area}
              </Text>
            ) : null}
          </View>
        </Plate>
      );
    }
    case "time": {
      const { at } = layer.payload as TimePayload;
      return (
        <Plate css={look.box}>
          <Text style={ink(look.title, 17, { fontVariant: ["tabular-nums"] })}>{timeLabel(at)}</Text>
        </Plate>
      );
    }
    case "poll":
      return (
        <ShowPoll
          showId={live.showId}
          layerId={layer.id}
          poll={layer.payload as PollPayload}
          look={look}
          state={live.polls[layer.id]}
          isAuthor={live.isAuthor}
        />
      );
    case "question":
      return (
        <ShowQuestion
          showId={live.showId}
          layerId={layer.id}
          question={layer.payload as QuestionPayload}
          look={look}
          isAuthor={live.isAuthor}
          mine={live.answers[layer.id]}
          onTyping={onTyping}
        />
      );
    case "quiz":
      return (
        <ShowQuiz
          showId={live.showId}
          layerId={layer.id}
          quiz={layer.payload as QuizPayload}
          look={look}
          state={live.polls[layer.id]}
          isAuthor={live.isAuthor}
        />
      );
    case "slider":
      return (
        <ShowSlider
          showId={live.showId}
          layerId={layer.id}
          slider={layer.payload as SliderPayload}
          look={look}
          state={live.stickers.sliders[layer.id]}
          isAuthor={live.isAuthor}
          hyped={live.hyped}
          onHype={live.onHype}
          onDragging={onTyping}
        />
      );
    case "countdown":
      return (
        <ShowCountdown
          showId={live.showId}
          layerId={layer.id}
          countdown={layer.payload as CountdownPayload}
          look={look}
          reminded={live.stickers.reminders.includes(layer.id)}
          isAuthor={live.isAuthor}
        />
      );
    case "addyours":
      return (
        <ShowAddYours
          showId={live.showId}
          layer={layer}
          look={look}
          added={live.stickers.added[layer.id] ?? 0}
          isAuthor={live.isAuthor}
          preview={live.preview}
        />
      );
    case "post":
    case "shot":
    case "spotlight":
      return <EmbedSticker layer={layer} look={look} embed={live.embeds?.[layer.id]} editing={!!live.preview} />;
    case "hypecard":
      return <HypeCardSticker card={live.embeds?.[layer.id]} editing={!!live.preview} />;
    default:
      return null;
  }
}

/** The disc, turning once every four seconds, with the song's art where it has some. */
function Disc({ size, artwork }: { size: number; artwork: string | null }) {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: 4000, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const r = size / 2;
  const point = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${r + r * Math.cos(a)} ${r + r * Math.sin(a)}`;
  };
  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        borderRadius: r,
        overflow: "hidden",
        transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }],
      }}
    >
      {artwork ? <Image source={{ uri: artwork }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        {!artwork &&
          discWedges().map((w) => (
            <Path key={w.from} d={`M${r} ${r} L${point(w.from)} A${r} ${r} 0 0 1 ${point(w.to + 0.5)} Z`} fill={w.color} />
          ))}
        <Circle cx={r} cy={r} r={size * 0.165} fill="#e5e5e5" />
        <Circle cx={r} cy={r} r={size * 0.095} fill="#0a0a0a" />
        <Circle cx={r} cy={r} r={r - 1} fill="none" stroke="rgba(0,0,0,0.25)" strokeWidth={2} />
      </Svg>
    </Animated.View>
  );
}

/** One bar of the waves, rising and falling as the web's eq keyframes do. */
function WaveBar({ share, delay, color }: { share: number; delay: number; color: string }) {
  const [lift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const half = { duration: 450, easing: Easing.inOut(Easing.ease), useNativeDriver: true };
    const loop = Animated.loop(
      Animated.sequence([Animated.timing(lift, { ...half, toValue: 1 }), Animated.timing(lift, { ...half, toValue: 0 })]),
    );
    const start = setTimeout(() => loop.start(), delay);
    return () => {
      clearTimeout(start);
      loop.stop();
    };
  }, [lift, delay]);
  return (
    <Animated.View
      style={{
        width: 3.5,
        height: 30 * share,
        borderRadius: 2,
        backgroundColor: color,
        transform: [{ scaleY: lift.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }],
      }}
    />
  );
}

/** A song on a Show, in the style its author swiped to (web MusicSticker). */
function MusicSticker({ track, look }: { track: MusicPayload; look: Look }): ReactNode {
  const style = track.style ?? "banner";
  const lines = (title: number, sub: number) => (
    <View style={styles.shrink}>
      <Text numberOfLines={1} style={ink(look.title, title, { lineHeight: title * 1.18 })}>
        {track.title}
      </Text>
      <Text numberOfLines={1} style={ink(look.sub, sub, { lineHeight: sub * 1.18 })}>
        {track.artist}
      </Text>
    </View>
  );
  // "Music only" is the song with nothing on the picture.
  if (style === "only") return null;
  if (style === "cd") {
    return (
      <View style={[styles.center, { gap: 6 }]}>
        <Disc size={92} artwork={track.artwork} />
        <Plate css={look.box} style={{ paddingTop: 4, paddingBottom: 4, paddingLeft: 10, paddingRight: 10, maxWidth: 170 }}>
          {lines(12, 10)}
        </Plate>
      </View>
    );
  }
  if (style === "waves") {
    return (
      <Plate css={look.box} style={[styles.row, { gap: 10, maxWidth: 240 }]}>
        <View style={[styles.row, { gap: 2.5, height: 30 }]}>
          {WAVE_BARS.map((h, i) => (
            <WaveBar key={i} share={h} delay={i * 90} color={look.ink} />
          ))}
        </View>
        {lines(12.5, 11)}
      </Plate>
    );
  }
  if (style === "type") {
    return (
      <Plate css={look.box} style={{ maxWidth: 240 }}>
        <Text style={ink(look.title, 26, { lineHeight: 26 * 0.95, letterSpacing: -0.78, textTransform: "uppercase" })}>
          {track.title}
        </Text>
        <Text style={ink({ ...look.sub, fontWeight: undefined }, 11.5, { marginTop: 4, fontFamily: family.bold, lineHeight: 11.5 * 0.95 + 2 })}>
          {track.artist}
        </Text>
      </Plate>
    );
  }
  if (style === "cover") {
    return (
      <Plate css={look.box} style={{ gap: 7, width: 132, padding: 7 }}>
        {track.artwork ? (
          <Image source={{ uri: track.artwork }} style={styles.cover} contentFit="cover" />
        ) : (
          <Svg width={118} height={118}>
            <Defs>
              <LinearGradient id="cover" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#fbbf24" />
                <Stop offset="1" stopColor="#db2777" />
              </LinearGradient>
            </Defs>
            <Rect width={118} height={118} rx={12} fill="url(#cover)" />
          </Svg>
        )}
        <View style={{ paddingLeft: 3, paddingRight: 3, paddingBottom: 2 }}>{lines(12, 10.5)}</View>
      </Plate>
    );
  }
  return (
    <Plate css={look.box} style={[styles.row, { gap: 10, maxWidth: 250 }]}>
      <Disc size={34} artwork={track.artwork} />
      {lines(12.5, 11)}
    </Plate>
  );
}

const CALLOUT_WIDTH = 196;

/** The step between a tap and leaving the Show (web StickerCallout). */
function CalloutCard({
  callout,
  look,
  frame,
  at,
  height,
  onGo,
}: {
  callout: Callout;
  look: Look;
  frame: { width: number; height: number };
  at: { x: number; y: number; scale: number };
  height: number;
  onGo: () => void;
}) {
  const half = (height * at.scale) / 2;
  const left = Math.min(Math.max(at.x - CALLOUT_WIDTH / 2, 8), frame.width - CALLOUT_WIDTH - 8);
  const place = callout.up ? { bottom: frame.height - (at.y - half - 11) } : { top: at.y + half + 11 };
  const titleInk = String(look.title.color ?? WHITE);
  const go = callout.to;
  return (
    <View accessibilityLabel={`${callout.kind}: ${callout.title}`} style={[styles.callout, { left }, place]}>
      <Text style={styles.calloutKind}>{callout.kind.toUpperCase()}</Text>
      <Text style={styles.calloutTitle}>{callout.title}</Text>
      {callout.sub ? <Text style={styles.calloutSub}>{callout.sub}</Text> : null}
      {callout.go && go && (
        <Pressable
          accessibilityRole="link"
          onPress={() => {
            onGo();
            if ("route" in go) router.push(go.route as never);
            else void Linking.openURL(go.url);
          }}
          style={[styles.calloutGo, { backgroundColor: look.ink }]}
        >
          <Text style={[styles.calloutGoText, { color: titleInk === "#0a0a0a" ? WHITE : "#0a0a0a" }]}>{callout.go}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    position: "absolute",
    width: DESIGN_BOX,
    height: DESIGN_BOX_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  center: { alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center" },
  shrink: { flexShrink: 1, minWidth: 0 },
  emoji: { fontSize: 56, lineHeight: 64, textAlign: "center", includeFontPadding: false },
  cover: { width: 118, height: 118, borderRadius: 12 },
  callout: {
    position: "absolute",
    width: CALLOUT_WIDTH,
    gap: 3,
    paddingVertical: 11,
    paddingHorizontal: 13,
    borderRadius: 16,
    backgroundColor: "rgba(12,12,12,0.9)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 15,
    elevation: 12,
  },
  calloutKind: { fontSize: 10, fontFamily: family.extrabold, letterSpacing: 0.9, color: "rgba(255,255,255,0.52)" },
  calloutTitle: { fontSize: 13.5, fontFamily: family.extrabold, color: WHITE },
  calloutSub: { fontSize: 11, fontFamily: family.normal, color: "rgba(255,255,255,0.68)" },
  calloutGo: { marginTop: 7, borderRadius: 11, paddingVertical: 8, paddingHorizontal: 10, alignItems: "center" },
  calloutGoText: { fontSize: 12, fontFamily: family.extrabold },
});
