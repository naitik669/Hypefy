import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { Image } from "expo-image";
import { MoreVertical, Music } from "lucide-react-native";
import { POST_CARD_W, postCardRatio, SHOT_CARD_TALLEST, SHOT_CARD_W, shotCardRatio } from "@hypefy/core/shared-cards";
import { fillSize, pageText, type PageSnapshot } from "@hypefy/core/page-look";
import { isEmojiReply } from "@hypefy/core/inbox-preview";
import { Avatar } from "@/avatar";
import { family, palette } from "@/theme";
import { useStill } from "@/messages/SharedPanel";
import {
  cardName,
  pageBurn,
  pageEnded,
  pagePaint,
  pageReplyLine,
  postPicture,
  stopOf,
  type CardAuthor,
  type SharedPostRow,
  type SharedShotRow,
} from "@/messages/cards";

/**
 * A post, a Shot and a Spotlight page reply in a thread: the web's
 * SharedPostCard, SharedShotCard and PageReplyEmbed, at their sizes.
 *
 * Forced by the platform, and so different here:
 *  - **Gradients are SVG.** React Native has no CSS gradients; the page's
 *    glow and linear, the Shot's foot fade and the photo page's scrim are
 *    drawn with react-native-svg from the same numbers (cards.ts pagePaint).
 *  - **No inset highlight or drop shadow on a page**, and an ended page is
 *    dimmed rather than desaturated: RN has neither inset shadows nor a
 *    saturate filter.
 *  - **A page reply does not open.** The web's opens Spotlight; the phone
 *    has no Spotlight screen.
 *  - **A Shot with no poster** shows a still taken from the clip
 *    (expo-video-thumbnails) where the web asks a <video> for its frame.
 *  - **The photo page's label is not blurred** behind (the web's
 *    backdrop-blur): it is the same black at 60% without it.
 *  - **A forwarded comment** hanging off a post or Shot card is not drawn;
 *    the card hides its caption for it, as the web's does.
 */

const BOLT =
  "M213.85,125.46l-112,120a8,8,0,0,1-13.69-7l14.66-73.33L45.19,143.49a8,8,0,0,1-3-13l112-120a8,8,0,0,1,13.69,7L153.18,90.9l57.63,21.61a8,8,0,0,1,3,12.95Z";

/** The web's ShareMore: the message's menu, since a hold on the card is spent on it too. */
function ShareMore({ onMore, scrim = false }: { onMore: () => void; scrim?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="More"
      onPress={onMore}
      hitSlop={6}
      style={[styles.more, scrim && styles.moreScrim]}
    >
      <MoreVertical size={15} color={scrim ? "#fff" : palette.muted} />
    </Pressable>
  );
}

export function SharedPostCard({
  post,
  author,
  slide,
  showCaption,
  onOpen,
  onMore,
}: {
  post: SharedPostRow;
  author: CardAuthor | null;
  slide: number;
  showCaption: boolean;
  onOpen: () => void;
  onMore?: () => void;
}) {
  const { image, count } = postPicture(post, slide);
  const [measured, setMeasured] = useState<number | null>(null);
  const ratio = postCardRatio(post.aspect_ratio ?? measured);
  const name = cardName(author);
  const hue = author?.avatar_hue ?? 200;

  return (
    <View style={{ width: POST_CARD_W }}>
      <Pressable
        onPress={onOpen}
        onLongPress={onMore}
        accessibilityRole="link"
        accessibilityLabel={`Post by ${name}`}
        style={styles.postFrame}
      >
        <View style={[styles.postHead, onMore && styles.postHeadDots]}>
          <Avatar name={name} hue={hue} size={22} src={author?.avatar_url ?? null} />
          <Text numberOfLines={1} style={styles.postName}>
            {name}
          </Text>
        </View>

        {image ? (
          <View style={[styles.postPhoto, { aspectRatio: ratio }]}>
            <Image
              source={{ uri: image }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              accessibilityLabel={post.caption ?? ""}
              onLoad={(e) => {
                const { width: w, height: h } = e.source;
                if (w > 0 && h > 0) setMeasured(w / h);
              }}
            />
            {count > 1 && (
              <Svg viewBox="0 0 24 24" width={17} height={17} style={styles.stack} accessibilityLabel={`${count} photos`}>
                <Path d="M8 2h11a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z" fill="#fff" />
                <Path d="M3 7.5v11A3.5 3.5 0 0 0 6.5 22h11" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
              </Svg>
            )}
          </View>
        ) : (
          <View style={[styles.postWords, { backgroundColor: `hsl(${hue}, 45%, 24%)` }]}>
            <Text numberOfLines={6} style={styles.postWordsText}>
              {post.caption}
            </Text>
          </View>
        )}

        {showCaption && image && post.caption ? (
          <Text numberOfLines={2} style={styles.postCaption}>
            {post.caption}
          </Text>
        ) : null}
      </Pressable>
      {onMore && <ShareMore onMore={onMore} />}
    </View>
  );
}

export function SharedShotCard({
  shot,
  author,
  onOpen,
  onMore,
}: {
  shot: SharedShotRow;
  author: CardAuthor | null;
  onOpen: () => void;
  onMore?: () => void;
}) {
  const [ratio, setRatio] = useState(SHOT_CARD_TALLEST);
  const still = useStill(shot.poster_url ? null : shot.media_url);
  const picture = shot.poster_url ?? still;
  const name = cardName(author);

  return (
    <View style={{ width: SHOT_CARD_W }}>
      <Pressable
        onPress={onOpen}
        onLongPress={onMore}
        accessibilityRole="link"
        accessibilityLabel={`Shot by ${name}`}
        style={[styles.shotFrame, { aspectRatio: ratio }]}
      >
        {picture ? (
          <Image
            source={{ uri: picture }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            accessibilityLabel={shot.caption ?? ""}
            onLoad={(e) => setRatio(shotCardRatio(e.source.width, e.source.height))}
          />
        ) : null}
        <Svg viewBox="0 0 256 256" width={17} height={17} style={styles.bolt}>
          <Path d={BOLT} fill="#fff" />
        </Svg>
        {/* The web's ShareAuthor: a fade under the name so it reads on any frame. */}
        <Svg width="100%" height={56} style={styles.fade} pointerEvents="none">
          <Defs>
            <LinearGradient id="shotFade" x1="0" y1="1" x2="0" y2="0">
              <Stop offset={0} stopColor="#000" stopOpacity={0.6} />
              <Stop offset={1} stopColor="#000" stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#shotFade)" />
        </Svg>
        <View style={styles.shotAuthor}>
          <View style={styles.ring}>
            <Avatar name={name} hue={author?.avatar_hue ?? 200} size={22} src={author?.avatar_url ?? null} />
          </View>
          <Text numberOfLines={1} style={styles.shotName}>
            {name}
          </Text>
        </View>
      </Pressable>
      {onMore && <ShareMore onMore={onMore} scrim />}
    </View>
  );
}

/** The page's own colours: glow from the top corner over the linear. */
function PageBackground({ page, id, width, height }: { page: PageSnapshot; id: string; width: number; height: number }) {
  const p = pagePaint(page.color, page.hue);
  const rad = (p.angle * Math.PI) / 180;
  const dx = Math.sin(rad) / 2;
  const dy = -Math.cos(rad) / 2;
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={`${id}l`} x1={0.5 - dx} y1={0.5 - dy} x2={0.5 + dx} y2={0.5 + dy}>
          <Stop offset={0} stopColor={p.from.color} />
          <Stop offset={1} stopColor={p.to.color} />
        </LinearGradient>
        <RadialGradient
          id={`${id}r`}
          cx={0}
          cy={0}
          fx={0}
          fy={0}
          rx={width * p.glowRx}
          ry={height * p.glowRy}
          gradientUnits="userSpaceOnUse"
        >
          <Stop offset={0} stopColor={p.glow.color} stopOpacity={p.glow.opacity} />
          <Stop offset={p.glowStop} stopColor={p.glow.color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={width} height={height} fill={`url(#${id}l)`} />
      <Rect width={width} height={height} fill={`url(#${id}r)`} />
    </Svg>
  );
}

/** The burn line along a page's foot, at 80%. */
function Burn({ page, id }: { page: PageSnapshot; id: string }) {
  const burn = pageBurn(page.color, page.hue).map(stopOf);
  return (
    <Svg width="100%" height={3} style={styles.burn}>
      <Defs>
        <LinearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset={0} stopColor={burn[0].color} />
          <Stop offset={1} stopColor={(burn[1] ?? burn[0]).color} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height={3} fill={`url(#${id}b)`} />
    </Svg>
  );
}

const PAGE_W = 200;
const PHOTO_H = 240;

export function PageReplyCard({
  page,
  body,
  mine,
  owner,
  messageId,
  onHold,
}: {
  page: PageSnapshot;
  body: string | null;
  mine: boolean;
  /** Whose page it is, when it is not yours. */
  owner: { name: string; hue: number; avatarUrl: string | null } | null;
  messageId: string;
  onHold?: () => void;
}) {
  const [broken, setBroken] = useState(false);
  const [textH, setTextH] = useState(150);
  const photo = page.imageUrl && !broken ? page.imageUrl : null;
  const emoji = isEmojiReply(body);
  const over = pageEnded(page.writtenAt);
  const what = pageReplyLine(body, mine, owner?.name ?? null);
  const id = `pg${messageId.replace(/[^a-z0-9]/gi, "")}`;

  const head = (
    <View style={styles.pageHead}>
      {owner ? (
        <Avatar name={owner.name} hue={owner.hue} size={18} src={owner.avatarUrl} />
      ) : (
        <View style={styles.pageHeadMark} />
      )}
      <Text numberOfLines={1} style={styles.pageHeadName}>
        {owner ? owner.name : "Your page"}
      </Text>
      {over && <Text style={styles.ended}>ENDED</Text>}
    </View>
  );

  const tilt = { transform: [{ rotate: mine ? "1.5deg" : "-1.5deg" }] };
  const card = photo ? (
    <View style={[styles.page, { height: PHOTO_H }, tilt, over && styles.over]}>
      <PageBackground page={page} id={id} width={PAGE_W} height={PHOTO_H} />
      <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" onError={() => setBroken(true)} />
      {/* linear-gradient(180deg, rgba(0,0,0,.5), transparent 32%, transparent 58%, rgba(0,0,0,.55)) */}
      <Svg width={PAGE_W} height={PHOTO_H} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset={0} stopColor="#000" stopOpacity={0.5} />
            <Stop offset={0.32} stopColor="#000" stopOpacity={0} />
            <Stop offset={0.58} stopColor="#000" stopOpacity={0} />
            <Stop offset={1} stopColor="#000" stopOpacity={0.55} />
          </LinearGradient>
        </Defs>
        <Rect width={PAGE_W} height={PHOTO_H} fill={`url(#${id}s)`} />
      </Svg>
      <View style={styles.photoHead}>{head}</View>
      {page.text || page.track ? (
        <View style={styles.photoLabel}>
          {page.text ? (
            <Text numberOfLines={2} style={styles.photoText}>
              {page.text}
            </Text>
          ) : null}
          {page.track ? (
            <Text numberOfLines={1} style={[styles.trackLine, page.text ? styles.trackGap : null]}>
              <Text style={styles.trackTitle}>♪ {page.track.title}</Text>
              {page.track.artist ? ` · ${page.track.artist}` : ""}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Burn page={page} id={id} />
    </View>
  ) : (
    <View style={[styles.page, styles.pageWords, tilt, over && styles.over]} onLayout={(e) => setTextH(e.nativeEvent.layout.height)}>
      <PageBackground page={page} id={id} width={PAGE_W} height={textH} />
      {head}
      <Text
        numberOfLines={4}
        style={[
          styles.pageText,
          (() => {
            const size = Math.min(44, Math.round(fillSize(page.text, 172) * 0.72));
            return { fontSize: size, lineHeight: Math.round(size * 1.06) };
          })(),
        ]}
      >
        {pageText(page.text)}
      </Text>
      {page.track ? (
        <View style={styles.trackPill}>
          <View style={styles.disc}>
            {page.track.artwork ? (
              <Image source={{ uri: page.track.artwork }} style={styles.discArt} contentFit="cover" />
            ) : (
              <Music size={9} color="rgba(255,255,255,0.7)" />
            )}
            <Svg width={3} height={3} style={styles.discHole}>
              <Circle cx={1.5} cy={1.5} r={1.5} fill={palette.background} />
            </Svg>
          </View>
          <Text numberOfLines={1} style={styles.trackLine}>
            <Text style={styles.trackTitle}>{page.track.title}</Text>
            {page.track.artist ? ` · ${page.track.artist}` : ""}
          </Text>
        </View>
      ) : null}
      <Burn page={page} id={id} />
    </View>
  );

  return (
    <Pressable
      disabled={!onHold}
      onLongPress={onHold}
      accessibilityLabel={`Page: ${pageText(page.text)}${over ? " (ended)" : ""}`}
      style={[styles.pageWrap, mine ? styles.end : styles.start]}
    >
      {/* The web's EmbedLabel. */}
      <View style={[styles.label, mine ? styles.end : styles.start]}>
        <View style={styles.labelBar} />
        <Text numberOfLines={1} style={styles.labelText}>
          {what}
        </Text>
      </View>
      <View style={emoji ? styles.emojiRoom : null}>
        {card}
        {emoji && (
          <Text
            style={[
              styles.emoji,
              mine ? styles.emojiMine : styles.emojiTheirs,
              { transform: [{ rotate: mine ? "-14deg" : "14deg" }] },
            ]}
          >
            {body}
          </Text>
        )}
      </View>
      {!emoji && (
        <View style={[styles.replyBubble, mine ? styles.replyMine : styles.replyTheirs]}>
          <Text style={[styles.replyText, mine && styles.replyTextMine]}>{body}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  more: {
    position: "absolute",
    right: 4,
    top: 4,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },
  moreScrim: { backgroundColor: "rgba(0,0,0,0.45)" },

  postFrame: { width: "100%", borderRadius: 18, backgroundColor: palette.surface, padding: 8 },
  postHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 2, paddingBottom: 8, paddingTop: 2 },
  postHeadDots: { paddingRight: 24 },
  postName: { flexShrink: 1, fontSize: 13, fontFamily: family.semibold, color: palette.foreground },
  postPhoto: { width: "100%", overflow: "hidden", borderRadius: 11, backgroundColor: "#000" },
  stack: { position: "absolute", right: 8, top: 8 },
  postWords: { width: "100%", aspectRatio: 4 / 5, overflow: "hidden", borderRadius: 11, padding: 12 },
  postWordsText: { fontSize: 15, lineHeight: 15 * 1.375, fontFamily: family.semibold, color: "#fff" },
  postCaption: {
    paddingHorizontal: 2,
    paddingBottom: 2,
    paddingTop: 8,
    fontSize: 12.5,
    lineHeight: 12.5 * 1.375,
    fontFamily: family.normal,
    color: palette.foreground,
    opacity: 0.85,
  },

  shotFrame: { width: "100%", overflow: "hidden", borderRadius: 16, backgroundColor: "#000" },
  bolt: { position: "absolute", left: 10, top: 10 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  shotAuthor: { position: "absolute", left: 8, right: 8, bottom: 8, flexDirection: "row", alignItems: "center", gap: 6 },
  ring: { borderRadius: 999, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.85)" },
  shotName: { flexShrink: 1, fontSize: 12, fontFamily: family.semibold, color: "#fff" },

  pageWrap: { flexDirection: "column" },
  start: { alignItems: "flex-start", alignSelf: "flex-start" },
  end: { alignItems: "flex-end", alignSelf: "flex-end" },
  label: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4, marginBottom: 6, maxWidth: "100%" },
  labelBar: { width: 2, height: 11, borderRadius: 1, backgroundColor: palette.foreground, opacity: 0.8 },
  labelText: { flexShrink: 1, fontSize: 11, fontFamily: family.semibold, color: palette.muted },
  page: { width: PAGE_W, overflow: "hidden", borderRadius: 22 },
  pageWords: { padding: 14, paddingBottom: 16 },
  over: { opacity: 0.7 },
  pageHead: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 },
  pageHeadMark: { width: 18, height: 18, borderRadius: 9, backgroundColor: "rgba(255,255,255,0.15)" },
  pageHeadName: { flexShrink: 1, fontSize: 11, fontFamily: family.bold, color: "rgba(255,255,255,0.9)" },
  ended: {
    marginLeft: "auto",
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.3)",
    paddingHorizontal: 6,
    paddingVertical: 1,
    fontSize: 9,
    letterSpacing: 0.54,
    fontFamily: family.bold,
    color: "rgba(255,255,255,0.7)",
  },
  photoHead: { position: "absolute", left: 12, right: 12, top: 12 },
  photoLabel: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 8,
    borderRadius: 14,
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  photoText: { fontSize: 13, lineHeight: 13 * 1.15, letterSpacing: -0.13, fontFamily: family.extrabold, color: "#fff" },
  pageText: { marginTop: 10, letterSpacing: -0.4, fontFamily: family.extrabold, color: "#fff" },
  trackPill: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.25)",
    paddingVertical: 4,
    paddingLeft: 4,
    paddingRight: 10,
  },
  disc: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0c0c0f",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  discArt: { width: "60%", height: "60%", borderRadius: 999 },
  discHole: { position: "absolute" },
  trackLine: { flexShrink: 1, fontSize: 10.5, fontFamily: family.normal, color: "rgba(255,255,255,0.75)" },
  trackGap: { marginTop: 4 },
  trackTitle: { fontFamily: family.semibold, color: "rgba(255,255,255,0.9)" },
  burn: { position: "absolute", left: 0, bottom: 0, opacity: 0.8 },
  emojiRoom: { marginBottom: 8 },
  emoji: { position: "absolute", bottom: -4, fontSize: 46, lineHeight: 52 },
  emojiMine: { left: -20 },
  emojiTheirs: { right: -20 },
  replyBubble: { marginTop: -12, maxWidth: 240, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, zIndex: 10 },
  replyMine: { marginRight: 8, borderTopRightRadius: 6, backgroundColor: palette.accent },
  replyTheirs: { marginLeft: 8, borderTopLeftRadius: 6, backgroundColor: palette.elevated },
  replyText: { fontSize: 14, lineHeight: 20, fontFamily: family.normal, color: palette.foreground },
  replyTextMine: { color: palette.accentInk },
});
