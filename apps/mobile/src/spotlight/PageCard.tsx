import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Image as ExpoImage } from "expo-image";
import * as Haptics from "expo-haptics";
import { ArrowUp, ChevronRight, Maximize2, PenLine, Star } from "lucide-react-native";
import type { Track } from "@hypefy/core/track";
import { QUICK_EMOJIS } from "@hypefy/core/diary-actions";
import { diaryTheme, lifeLeft, timeAgo } from "@hypefy/core/diary-page";
import { fillSize, lineSize } from "@hypefy/core/page-look";
import { byPerson, reactionSummary, type DiaryEntry, type DiaryReaction } from "@hypefy/core/spotlight";
import { Avatar } from "@/avatar";
import { Sheet } from "@/library/Sheet";
import { preview, usePlayingTrackId } from "@/music/preview";
import { HypeIcon } from "@/glyphs";
import { supabase } from "@/supabase";
import { Paint } from "@/ui/Paint";
import { family, palette } from "@/theme";
import { reactToPage, replyToPage, togglePageHype } from "@/spotlight/load";

/**
 * A page on the phone: the web's FriendDiaryCard, YourDiaryCard and
 * DiaryResponder. The page's colour is the same CSS the web paints
 * (core diary-page diaryTheme), drawn by ui/Paint.
 *
 * Forced by the platform, or not yet here, and so different:
 *  - **No flying emoji.** The web animates a sent emoji from the button into
 *    the owner's face (flyEmoji, DOM positions). The "Sent" note says it
 *    went.
 *  - **The emoji fan opens on a hold and is tapped**, not slid to: a
 *    finger lifting to tap is the touch way to pick from a row. The web's
 *    ⋯ (every emoji) is not here yet: the phone has no emoji picker.
 *  - **The song plays when its line is tapped**; the web's spinning CD
 *    behind the card is not drawn yet.
 *  - **No full-screen view yet.** The web's Maximize opens the page as a
 *    story (DiaryStories); until the phone has that viewer the button is
 *    not drawn, rather than drawn and doing nothing.
 */

export type Answering = {
  mine: string | null;
  hyped: boolean;
  onReacted: (userId: string, emoji: string | null) => void;
  onHyped: (userId: string, hyped: boolean) => void;
};

/** The emoji on the button's face: the one you reacted with last, ❤️ at first (web lastReaction). */
const lastFace = { emoji: QUICK_EMOJIS[0] as string };
function rememberFace(emoji: string) {
  lastFace.emoji = emoji;
}

export function FriendPageCard({
  entry,
  fresh,
  answering,
  onOpen,
  inert = false,
  shape = "spotlight",
  height,
  width,
}: {
  entry: DiaryEntry;
  fresh: boolean;
  answering: Answering;
  /** Open the page full-screen (Stories). */
  onOpen?: () => void;
  inert?: boolean;
  shape?: "spotlight" | "list";
  /** The deck's card height; unused in the list, where a card is as tall as it needs. */
  height?: number;
  /** The card's width, for sizing the words. */
  width: number;
}) {
  const theme = diaryTheme(entry.color, entry.hue);
  const big = shape === "spotlight";
  const first = entry.name.split(" ")[0];
  // In the deck a photo page is the photo, edge to edge, words at its foot.
  const bleed = big && !!entry.imageUrl;
  const inside = width - 32;

  return (
    <View
      pointerEvents={inert ? "none" : "auto"}
      accessibilityElementsHidden={inert}
      importantForAccessibility={inert ? "no-hide-descendants" : "auto"}
      style={[styles.card, big && { height }]}
    >
      <Paint css={theme.background} clip={styles.cardClip} />
      {bleed && (
        <Pressable accessibilityLabel="Open this page" onPress={onOpen} style={StyleSheet.absoluteFill}>
          {/* A blurred, dimmed bed of the photo, the photo whole on top of it. */}
          <ExpoImage source={{ uri: entry.imageUrl! }} style={[StyleSheet.absoluteFill, styles.bed]} blurRadius={22} contentFit="cover" />
          <ExpoImage source={{ uri: entry.imageUrl! }} style={StyleSheet.absoluteFill} contentFit="contain" />
          <Paint css="linear-gradient(180deg,rgba(0,0,0,.45),transparent 24%,transparent 66%,rgba(0,0,0,.6))" />
        </Pressable>
      )}
      <View pointerEvents="box-none" style={[styles.body, big ? styles.bodyBig : styles.bodyList]}>
        <View style={styles.head}>
          <Pressable
            accessibilityRole="link"
            disabled={!entry.username}
            onPress={() => entry.username && router.push({ pathname: "/u/[username]", params: { username: entry.username } })}
            style={styles.who}
          >
            <Avatar name={entry.name} hue={entry.hue} size={34} src={entry.avatarUrl} />
            <View style={styles.whoText}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>
                  {entry.name}
                </Text>
                {entry.audience === "close" && <Star size={11} color={palette.accent} fill={palette.accent} accessibilityLabel="Close friends" />}
                {fresh && <View accessibilityLabel="New" style={styles.dot} />}
              </View>
              <Text style={styles.ago}>{timeAgo(entry.createdAt)}</Text>
            </View>
          </Pressable>
          <HypeStar entry={entry} answering={answering} size={32} />
          {onOpen && (
            <Pressable accessibilityRole="button" accessibilityLabel={`Open ${first}'s page full-screen`} onPress={onOpen} style={styles.round}>
              <Maximize2 size={13} color="rgba(255,255,255,0.7)" />
            </Pressable>
          )}
        </View>

        {bleed ? (
          !!entry.text && (
            <Pressable onPress={onOpen} style={styles.captionAtFoot}>
              <Text style={[styles.words, styles.shadowed, { fontSize: lineSize(entry.text), lineHeight: lineSize(entry.text) * 1.12 }]}>{entry.text}</Text>
            </Pressable>
          )
        ) : entry.imageUrl ? (
          <>
            <Pressable accessibilityLabel="Open this page" onPress={onOpen} style={styles.photoBox}>
              <PagePhoto url={entry.imageUrl} />
            </Pressable>
            {!!entry.text && (
              <Text onPress={onOpen} numberOfLines={2} style={[styles.words, styles.wordsGap, sized(fillSize(entry.text, 150))]}>
                {entry.text}
              </Text>
            )}
          </>
        ) : (
          <Pressable onPress={onOpen} style={styles.middle}>
            <Text style={[styles.words, sized(fillSize(entry.text, Math.min(inside, big ? 250 : 280)))]}>{entry.text}</Text>
          </Pressable>
        )}
        {!bleed && entry.track && <SongLine track={entry.track} />}
      </View>

      <Responder entry={entry} answering={answering} />
      <Burn createdAt={entry.createdAt} burn={theme.burn} />
    </View>
  );
}

/** Your page as your circle sees it, with who reacted at its foot (web YourDiaryCard). */
export function YourPageCard({
  entry,
  reactions,
  onEdit,
  width,
}: {
  entry: DiaryEntry;
  reactions: DiaryReaction[];
  onEdit?: () => void;
  width: number;
}) {
  const [showWho, setShowWho] = useState(false);
  const tint = diaryTheme(entry.color, entry.hue);
  return (
    <View style={[styles.card, styles.yours]}>
      <Paint css={tint.background} clip={styles.cardClip} />
      <View style={styles.yourHead}>
        <Avatar name={entry.name} hue={entry.hue} size={32} src={entry.avatarUrl} />
        <Text style={styles.name}>You</Text>
        {entry.audience === "close" && <Star size={12} color={palette.accent} fill={palette.accent} accessibilityLabel="Close friends" />}
        <Text style={[styles.yourAgo]}>{timeAgo(entry.createdAt)}</Text>
        {onEdit && (
          <Pressable accessibilityRole="button" accessibilityLabel="Edit your page" onPress={onEdit} style={styles.pen}>
            <PenLine size={15} color="rgba(255,255,255,0.6)" />
          </Pressable>
        )}
      </View>
      {entry.imageUrl && (
        <View style={styles.yourPhoto}>
          <PagePhoto url={entry.imageUrl} />
        </View>
      )}
      {!!entry.text && (
        <Text style={[styles.words, styles.yourWords, sized(fillSize(entry.text, Math.min(width - 32, entry.imageUrl ? 150 : 280)), 1.08)]}>
          {entry.text}
        </Text>
      )}
      {entry.track && (
        <View style={styles.yourSong}>
          <SongLine track={entry.track} />
        </View>
      )}
      {reactions.length > 0 && (
        <View style={styles.tabRule}>
          <ReactionsTab reactions={reactions} onOpen={() => setShowWho(true)} />
        </View>
      )}
      <Burn createdAt={entry.createdAt} burn={tint.burn} />
      <ReactionsSheet open={showWho} onClose={() => setShowWho(false)} reactions={reactions} />
    </View>
  );
}

const sized = (size: number, lead = 1.06) => ({ fontSize: size, lineHeight: Math.round(size * lead) });

/** The line along the foot that burns down over the 24 hours. */
function Burn({ createdAt, burn }: { createdAt: string; burn: string }) {
  return (
    <View pointerEvents="none" style={[styles.burn, { width: `${lifeLeft(createdAt) * 100}%` }]}>
      <Paint css={burn} clip={styles.burnClip} />
    </View>
  );
}

/** A page's photo, whole, at most 420 tall, on a dark bed (web PagePhoto). */
export function PagePhoto({ url, maxHeight = 420 }: { url: string; maxHeight?: number }) {
  const [ratio, setRatio] = useState(1);
  return (
    <View style={styles.photo}>
      <ExpoImage
        source={{ uri: url }}
        onLoad={(e) => e.source.width && e.source.height && setRatio(e.source.width / e.source.height)}
        style={{ width: "100%", aspectRatio: ratio, maxHeight }}
        contentFit="contain"
      />
    </View>
  );
}

/** The song on a page: tap to hear it (web SongLine). */
export function SongLine({ track }: { track: Track }) {
  const playing = usePlayingTrackId() === track.id;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${playing ? "Pause" : "Play"} ${track.title}`}
      onPress={() => (playing ? preview.pause() : preview.playPreview(track, { loop: true }))}
      style={styles.song}
    >
      <View style={styles.eq}>
        {[0.55, 1, 0.7].map((h, i) => (
          <View key={i} style={[styles.eqBar, { height: `${h * 100}%` }]} />
        ))}
      </View>
      <Text style={styles.songText} numberOfLines={1}>
        <Text style={styles.songTitle}>{track.title}</Text>
        {track.artist ? ` · ${track.artist}` : ""}
      </Text>
    </Pressable>
  );
}

/** The hype star: silent, seen only by the page's owner, lit while you hype it (web HypeStar). */
function HypeStar({ entry, answering, size }: { entry: DiaryEntry; answering: Answering; size: number }) {
  const { hyped, onHyped } = answering;
  const first = entry.name.split(" ")[0];
  async function hype() {
    void Haptics.selectionAsync();
    const next = !hyped;
    onHyped(entry.userId, next);
    const got = await togglePageHype(supabase as never, entry.userId, next);
    if (!got.ok) onHyped(entry.userId, hyped);
    else if (got.hyped !== next) onHyped(entry.userId, got.hyped);
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hyped ? `Hyped ${first}'s page` : `Hype ${first}'s page`}
      accessibilityState={{ selected: hyped }}
      onPress={() => void hype()}
      style={[styles.round, { width: size, height: size, borderRadius: size / 2, marginLeft: "auto" }, hyped && styles.roundOn]}
    >
      <HypeIcon size={17} strokeWidth={2.3} color={hyped ? palette.accentInk : "rgba(255,255,255,0.8)"} fill={hyped ? palette.accentInk : "none"} />
    </Pressable>
  );
}

/**
 * The foot of someone's page: a bar to reply in and one emoji button
 * beside it (web DiaryResponder). A reply and an emoji both land in your
 * DMs with them, the page attached.
 */
export function Responder({
  entry,
  answering,
  onTyping,
}: {
  entry: DiaryEntry;
  answering: Answering;
  /** Told while you are typing or choosing an emoji, so a page does not move on under you. */
  onTyping?: (busy: boolean) => void;
}) {
  const { mine, onReacted } = answering;
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [fan, setFan] = useState(false);
  const [face, setFace] = useState(() => lastFace.emoji);
  const first = entry.name.split(" ")[0];
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [focused, setFocused] = useState(false);
  const busy = focused || fan;
  useEffect(() => onTyping?.(busy), [busy, onTyping]);

  // "Sent" is news for a moment, not a state.
  useEffect(() => {
    if (status !== "sent") return;
    timer.current = setTimeout(() => setStatus("idle"), 2000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [status]);

  async function react(emoji: string) {
    void Haptics.selectionAsync();
    rememberFace(emoji);
    setFace(emoji);
    setFan(false);
    // The emoji you last sent this page, again: nothing is sent twice.
    if (mine === emoji) return;
    const previous = mine;
    onReacted(entry.userId, emoji);
    setError(null);
    setStatus("sent");
    const done = await reactToPage(supabase as never, entry.userId, emoji);
    if (!done.ok) {
      onReacted(entry.userId, previous);
      setStatus("error");
      setError(done.problem);
    }
  }

  async function submit() {
    if (!draft.trim() || status === "sending") return;
    setStatus("sending");
    setError(null);
    const done = await replyToPage(supabase as never, entry.userId, draft);
    if (!done.ok) {
      setStatus("error");
      setError(done.problem);
      return;
    }
    void Haptics.selectionAsync();
    setDraft("");
    setStatus("sent");
  }

  const note = status === "sent" ? "Sent" : status === "error" ? error : null;
  return (
    <View style={styles.responder}>
      {!!note && (
        <View pointerEvents="none" style={[styles.note, status === "error" ? styles.noteBad : styles.noteGood]}>
          <Text style={[styles.noteText, status === "error" && styles.noteTextBad]}>{note}</Text>
        </View>
      )}
      {fan && (
        <View style={styles.fan}>
          {QUICK_EMOJIS.map((e) => (
            <Pressable key={e} accessibilityRole="button" accessibilityLabel={`Send ${e} to ${first}`} onPress={() => void react(e)} style={styles.fanItem}>
              <Text style={styles.fanEmoji}>{e}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <View style={styles.replyRow}>
        <View style={styles.replyBar}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={`Reply to ${first}'s page…`}
            placeholderTextColor="rgba(255,255,255,0.55)"
            accessibilityLabel={`Reply to ${first}'s page`}
            maxLength={500}
            returnKeyType="send"
            onSubmitEditing={() => void submit()}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={styles.replyInput}
          />
          {!!draft.trim() && (
            <Pressable accessibilityRole="button" accessibilityLabel="Send reply" disabled={status === "sending"} onPress={() => void submit()} style={styles.sendReply}>
              {status === "sending" ? <ActivityIndicator size="small" color={palette.accentInk} /> : <ArrowUp size={17} strokeWidth={2.6} color={palette.accentInk} />}
            </Pressable>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`React to ${first}'s page with ${face}. Hold for more`}
          onPress={() => void react(face)}
          onLongPress={() => {
            void Haptics.selectionAsync();
            setFan((v) => !v);
          }}
          style={styles.faceButton}
        >
          <Text style={styles.faceEmoji}>{face}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Who reacted, as a line: faces, "Riya and 2 others", what they sent (web ReactionsTab). */
function ReactionsTab({ reactions, onOpen }: { reactions: DiaryReaction[]; onOpen: () => void }) {
  if (reactions.length === 0) return null;
  const people = byPerson(reactions);
  const tally = reactionSummary(reactions).slice(0, 3);
  const lead = people[0].name.split(" ")[0];
  const others = people.length - 1;
  const who = others === 0 ? lead : `${lead} and ${others} other${others === 1 ? "" : "s"}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Reactions from ${people.length} ${people.length === 1 ? "person" : "people"}`}
      onPress={onOpen}
      style={styles.tab}
    >
      <View style={styles.faces}>
        {people.slice(0, 3).map((p, i) => (
          <View key={p.userId} style={[styles.faceRing, i > 0 && styles.faceOverlap]}>
            <Avatar name={p.name} hue={p.hue} size={28} src={p.avatarUrl} />
          </View>
        ))}
      </View>
      <View style={styles.tabText}>
        <Text style={styles.tabWho} numberOfLines={1}>
          {who}
        </Text>
        <Text style={styles.tabReacted} numberOfLines={1}>
          reacted <Text style={styles.tabTally}>{tally.map((t) => t.emoji).join("")}</Text>
        </Text>
      </View>
      <ChevronRight size={17} color="rgba(255,255,255,0.4)" />
    </Pressable>
  );
}

/** Who reacted to your page: the tally, then one row per person (web ReactionsSheet). */
function ReactionsSheet({ open, onClose, reactions }: { open: boolean; onClose: () => void; reactions: DiaryReaction[] }) {
  const people = byPerson(reactions);
  const tally = reactionSummary(reactions);
  return (
    <Sheet open={open} onClose={onClose} title="Reactions">
      <ScrollView contentContainerStyle={styles.sheetBody}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tallyRow}>
          {tally.map((t) => (
            <View key={t.emoji} style={styles.tallyChip}>
              <Text style={styles.tallyEmoji}>{t.emoji}</Text>
              <Text style={styles.tallyCount}>{t.count}</Text>
            </View>
          ))}
        </ScrollView>
        {people.map((p) => (
          <Pressable
            key={p.userId}
            accessibilityRole="link"
            disabled={!p.username}
            onPress={() => {
              onClose();
              if (p.username) router.push({ pathname: "/u/[username]", params: { username: p.username } });
            }}
            style={styles.person}
          >
            <Avatar name={p.name} hue={p.hue} size={40} src={p.avatarUrl} />
            <View style={styles.personText}>
              <Text style={styles.personName} numberOfLines={1}>
                {p.name}
              </Text>
              <Text style={styles.personSub}>
                {p.username ? `@${p.username} · ` : ""}
                {timeAgo(p.at)}
              </Text>
            </View>
            <Text style={styles.sent}>{p.sent.join("")}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { overflow: "hidden", borderRadius: 28 },
  cardClip: { borderRadius: 28 },
  bed: { transform: [{ scale: 1.25 }], opacity: 0.42 },
  body: { paddingHorizontal: 16, paddingTop: 14 },
  bodyBig: { flex: 1, minHeight: 0, paddingBottom: 10 },
  bodyList: { gap: 12, paddingBottom: 12 },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  who: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1, minWidth: 0 },
  whoText: { flexShrink: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flexShrink: 1, fontFamily: family.bold, fontSize: 14, color: "#ffffff" },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.accent },
  ago: { fontFamily: family.normal, fontSize: 11, color: "rgba(255,255,255,0.5)", fontVariant: ["tabular-nums"] },
  round: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.2)" },
  roundOn: { backgroundColor: palette.accent },
  words: { fontFamily: family.extrabold, letterSpacing: -0.4, color: "#ffffff" },
  wordsGap: { marginVertical: 8 },
  shadowed: { textShadowColor: "rgba(0,0,0,0.55)", textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 12 },
  captionAtFoot: { marginTop: "auto", alignItems: "flex-start" },
  photoBox: { marginTop: 8 },
  middle: { flex: 1, minHeight: 0, justifyContent: "center", paddingVertical: 8 },
  photo: { width: "100%", alignItems: "center", overflow: "hidden", borderRadius: 16, backgroundColor: "rgba(0,0,0,0.25)" },
  song: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4, paddingRight: 8, minWidth: 0 },
  eq: { width: 14, height: 12, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  eqBar: { width: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.7)" },
  songText: { flexShrink: 1, fontFamily: family.normal, fontSize: 12, color: "rgba(255,255,255,0.7)" },
  songTitle: { fontFamily: family.semibold, color: "rgba(255,255,255,0.9)" },
  burn: { position: "absolute", bottom: 0, left: 0, height: 3, zIndex: 10, overflow: "hidden", borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  burnClip: { borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  // Responder: border-t border-white/[0.07] bg-black/20 px-2.5 py-2.
  responder: { borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.07)", backgroundColor: "rgba(0,0,0,0.2)", paddingHorizontal: 10, paddingVertical: 8 },
  note: { position: "absolute", top: -36, alignSelf: "center", zIndex: 10, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  noteGood: { backgroundColor: "#ffffff" },
  noteBad: { backgroundColor: palette.danger },
  noteText: { fontFamily: family.bold, fontSize: 11, color: "#000000" },
  noteTextBad: { color: "#ffffff" },
  fan: {
    position: "absolute",
    right: 8,
    bottom: 56,
    zIndex: 20,
    flexDirection: "row",
    gap: 2,
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    padding: 4,
  },
  fanItem: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  fanEmoji: { fontSize: 24 },
  replyRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  replyBar: {
    flex: 1,
    minWidth: 0,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    paddingLeft: 14,
    paddingRight: 4,
  },
  replyInput: { flex: 1, minWidth: 0, fontFamily: family.normal, fontSize: 13, color: "#ffffff", paddingVertical: 0 },
  sendReply: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  faceButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.12)" },
  faceEmoji: { fontSize: 20 },
  yours: { padding: 16 },
  yourHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  yourAgo: { marginLeft: "auto", fontFamily: family.normal, fontSize: 12, color: "rgba(255,255,255,0.45)", fontVariant: ["tabular-nums"] },
  pen: { marginRight: -6, width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  yourPhoto: { marginTop: 12 },
  yourWords: { marginTop: 12 },
  yourSong: { marginTop: 8 },
  tabRule: { marginHorizontal: -16, marginBottom: -16, marginTop: 16, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.1)", paddingHorizontal: 16, paddingBottom: 16, paddingTop: 12 },
  tab: { flexDirection: "row", alignItems: "center", gap: 10 },
  faces: { flexDirection: "row" },
  faceRing: { borderRadius: 9, borderWidth: 2, borderColor: "rgba(0,0,0,0.25)" },
  faceOverlap: { marginLeft: -8 },
  tabText: { flex: 1, minWidth: 0 },
  tabWho: { fontFamily: family.bold, fontSize: 13, color: "#ffffff" },
  tabReacted: { marginTop: 2, fontFamily: family.normal, fontSize: 12, color: "rgba(255,255,255,0.6)" },
  tabTally: { letterSpacing: 1.8, color: "#ffffff" },
  sheetBody: { paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
  tallyRow: { gap: 6 },
  tallyChip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.07)", paddingHorizontal: 12, paddingVertical: 6 },
  tallyEmoji: { fontSize: 16 },
  tallyCount: { fontFamily: family.bold, fontSize: 14, color: palette.foreground, fontVariant: ["tabular-nums"] },
  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  personText: { flex: 1, minWidth: 0 },
  personName: { fontFamily: family.bold, fontSize: 15, color: palette.foreground },
  personSub: { fontFamily: family.normal, fontSize: 12, color: palette.muted },
  sent: { fontSize: 22, letterSpacing: 2 },
});
