import { shotShows } from "@hypefy/core/shot-settings";
import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { Play, Volume2, VolumeX } from "lucide-react-native";
import { formatCount } from "@hypefy/core/format";
import { timeAgoShort } from "@hypefy/core/time";
import { palette, type, family } from "@/theme";
import { CommentIcon, RehypeIcon, ShareIcon, VerifiedStar } from "@/glyphs";
import { Bookmark, MoreHorizontal } from "lucide-react-native";
import { HoldButton } from "@/nav/HoldButton";
import { useSaveMenus } from "@/library/useSaveMenus";
import { useQuickShare } from "@/share/useQuickShare";
import { ShareSheet } from "@/share/ShareSheet";
import { PostCommentsSheet } from "@/feed/PostCommentsSheet";
import { useSheet } from "@/motion/SheetModal";
import { Pulse } from "@/motion/Pulse";
import { toast } from "@/ui/toast";
import { SafetyMenu } from "@/safety/SafetyMenu";
import { safetyRows } from "@/safety/menu";
import { Above } from "@/nav/Above";
import { Avatar } from "@/avatar";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { useHypeMark, useMark, useRehypeMark, useSaveMark } from "@/feed/useMarks";
import { noteDone } from "@/feed/marks";
import { useHypePress } from "@/feed/useHypePress";
import { HypeStar } from "@/feed/HypeFx";
import { trimOf, type Shot } from "@/shots/load";
import { shotMix } from "@/shots/song";
import { preview } from "@/music/preview";
import * as Haptics from "expo-haptics";
import { RichWords } from "@/feed/RichWords";
import { PeekFor } from "@/feed/PeekFor";
import { PEEK_HOLD_MS, type PeekTarget } from "@/feed/peek";

/**
 * A Shot sitting in the feed: the web's ShotFeedCard.
 *
 * It plays where it sits, muted, only while it is the card most in view
 * (the list passes `active` from its 60% viewability, the web's
 * PLAY_RATIO), from the author's trim start and back to it at the trim
 * end. A 4:5 box, not the Shot's 9:16, so one Shot does not fill the
 * screen and stop the feed being a feed. SHOT in the top left, the
 * speaker bottom right (Naitik, 1 Dec), a play mark only while paused.
 * Tapping opens the Shots tab at this Shot.
 *
 * Its song plays as the web card's does (shots/song): while it plays
 * here and the speaker is on, at its author's mix.
 *
 * Holding it lifts it out (feed/PeekFor), and this copy stops while that
 * one plays.
 *
 * Its row of controls is the post card's, as it is on the website: hype,
 * comments, share, then rehype and save. Until 30 Dec 2026 it had only the
 * star — the Home audit's highest-harm finding on the app after the feed
 * switch — so there was no comment, share, rehype, save or ⋯ on the card,
 * and therefore no Report or Block on it either, which Play's policy on
 * user-generated content requires. Everything but ⋯ could be reached by
 * holding it, which is not a thing anyone discovers.
 *
 * Not ported yet: the rehype deck on the clip, and Not interested.
 */

/** A hold's own callback, which these menus do not need. */
const ignore = () => {};

/** The web's 4:5 tile, the same band the post gallery sits in. */
const TILE_RATIO = 4 / 5;
const AVATAR = 40;

/** A seek, outside the component: the compiler forbids writing to a hook's value. */
function seek(player: VideoPlayer, t: number) {
  player.currentTime = t;
}
function setSound(player: VideoPlayer, muted: boolean, volume: number) {
  player.muted = muted;
  player.volume = volume;
}

export function ShotFeedCard({
  shot,
  active: inView,
  hyped,
  saved: savedAtFirst = false,
  rehyped: rehypedAtFirst = false,
  viewerId = null,
  onBlocked,
}: {
  shot: Shot;
  active: boolean;
  /** Whether you had hyped it when the feed loaded (shots/viewer). */
  hyped: boolean;
  /** And whether you had saved or rehyped it, read in the same breath. */
  saved?: boolean;
  rehyped?: boolean;
  /** The signed-in user. Without one there is no menu: nobody to report as. */
  viewerId?: string | null;
  /** A block was written; the list drops this author. */
  onBlocked?: (userId: string) => void;
}) {
  const trim = trimOf(shot);
  /** The author may have hidden a count or turned rehypes off (0231). */
  const shows = shotShows(shot, viewerId);
  const [peek, setPeek] = useState<PeekTarget | null>(null);
  const active = inView && !peek;
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const hype = useHypeMark("shot", shot.id, shot.user_id, { hyped, count: shot.hype_count ?? 0 });
  const { fx, press: pressHype } = useHypePress(hype.state, hype.pending, hype.toggle);
  const commentCount = useMark("shot", shot.id, "comments", shot.comment_count ?? 0);
  const save = useSaveMark(shot.id, viewerId, savedAtFirst, "shot");
  const saved = save.on;
  const {
    on: rehyped,
    count: rehypeCount,
    pending: rehypePending,
    toggle: toggleRehyped,
  } = useRehypeMark(shot.id, viewerId, { on: rehypedAtFirst, count: shot.repost_count ?? 0 }, "shot");
  const [shareOpen, setShareOpen] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const talkSheet = useSheet(talkOpen, () => setTalkOpen(false));
  const say = (text: string, kind?: "success" | "error") => void toast(text, kind);
  /** A hold on Share or the bookmark, as on the post card: faces, and playlists. */
  const quickShare = useQuickShare({
    viewerId,
    kind: "shot",
    id: shot.id,
    near: true,
    align: "start",
    imageCount: 1,
    slide: 0,
    onOpenSheet: () => setShareOpen(true),
    onHold: ignore,
    say,
  });
  const saveMenus = useSaveMenus({
    target: { shot: shot.id },
    userId: viewerId,
    saved,
    setSaved: save.note,
    persist: (next) => {
      void Haptics.selectionAsync();
      return save.persist(next);
    },
    onHold: ignore,
    say,
    iconSize: 21,
  });
  const target = { type: "shot" as const, id: shot.id, authorId: shot.user_id, username: shot.profiles?.username };
  const hasMenu = !!viewerId && safetyRows(target, viewerId).length > 0;
  const player = useVideoPlayer(shot.media_url, (p) => {
    p.loop = true;
    p.muted = true;
    if (trim.start > 0) p.currentTime = trim.start;
  });

  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [active, player]);

  const mix = shotMix(shot, { onScreen: active, playing, muted });
  useEffect(() => {
    setSound(player, mix.clipMuted, mix.clipVolume);
  }, [mix.clipMuted, mix.clipVolume, player]);
  const song = mix.song;
  const songId = song?.id ?? null;
  useEffect(() => {
    if (!song) return;
    return preview.claim(song, { loop: true });
    // The id, not the object: a re-render must not restart the song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId]);

  useEffect(() => {
    const sub = player.addListener("playingChange", ({ isPlaying }) => setPlaying(isPlaying));
    return () => sub.remove();
  }, [player]);

  // expo-video loops the whole file; a trimmed Shot goes back to its start.
  useEffect(() => {
    if (!active || trim.end === null) return;
    const timer = setInterval(() => {
      if (player.currentTime >= (trim.end ?? Infinity)) seek(player, trim.start);
    }, 250);
    return () => clearInterval(timer);
  }, [active, player, trim.end, trim.start]);

  const profile = shot.profiles;
  const name = profile?.display_name || profile?.username || "Someone";
  const lift = () => {
    void Haptics.selectionAsync();
    setPeek({ kind: "shot", id: shot.id, image: shot.poster_url, video: shot.media_url, ratio: 9 / 16, caption: shot.caption, ownerId: shot.user_id, commentCount: shot.comment_count });
  };
  const openShot = () => router.push({ pathname: "/shots", params: { start: shot.id } });

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${name}'s profile`}
          disabled={!profile?.username}
          onPress={() => profile?.username && router.push({ pathname: "/u/[username]", params: { username: profile.username } })}
        >
          <AvatarFrame wearer={profile} size={AVATAR}>
            <Avatar name={name} hue={profile?.avatar_hue ?? 200} size={AVATAR} src={profile?.avatar_url} />
          </AvatarFrame>
        </Pressable>
        <View style={styles.who}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {profile?.is_verified && <VerifiedStar size={14} />}
          <Text style={styles.when}>· {timeAgoShort(shot.created_at)}</Text>
        </View>
        {/*
         * Report and block, which Play's policy on user-generated content
         * requires on every piece of it. A Shot card in the feed had no ⋯ at
         * all, and no hold reached it either.
         */}
        {hasMenu && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More options"
            hitSlop={6}
            onPress={() => setMenuOpen(true)}
            style={({ pressed }) => [styles.menu, pressed && styles.pressed]}
          >
            <MoreHorizontal size={20} color={palette.muted} />
          </Pressable>
        )}
      </View>
      {hasMenu && (
        <SafetyMenu open={menuOpen} onClose={() => setMenuOpen(false)} target={target} viewerId={viewerId} onBlocked={onBlocked} />
      )}

      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${name}'s Shot`} onPress={openShot} delayLongPress={PEEK_HOLD_MS} onLongPress={lift} style={styles.media}>
        {shot.poster_url && <Image source={{ uri: shot.poster_url }} style={StyleSheet.absoluteFill} resizeMode="cover" alt="" />}
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
        <View style={styles.badge} pointerEvents="none">
          <Play size={9} color="#fff" fill="#fff" />
          <Text style={styles.badgeText}>SHOT</Text>
        </View>
        {!playing && (
          <View style={styles.playWrap} pointerEvents="none">
            <View style={styles.play}>
              <Play size={26} color="#fff" fill="#fff" />
            </View>
          </View>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={muted ? "Unmute" : "Mute"}
          accessibilityState={{ selected: !muted }}
          hitSlop={8}
          onPress={() => setMuted((m) => !m)}
          style={styles.mute}
        >
          {muted ? <VolumeX size={16} color="#fff" /> : <Volume2 size={16} color="#fff" />}
        </Pressable>
      </Pressable>

      <View style={styles.actions}>
        <View style={styles.group}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hype.state.hyped ? "Remove your hype" : "Hype this Shot"}
            accessibilityState={{ selected: hype.state.hyped, busy: hype.pending }}
            hitSlop={8}
            onPress={pressHype}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <HypeStar size={23} hyped={hype.state.hyped} color={palette.foreground} fx={fx} spray={9} />
            {shows.hypes && <Text style={[styles.count, hype.state.hyped && styles.countOn]}>{formatCount(hype.state.count)}</Text>}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Comments, ${formatCount(commentCount)}`}
            hitSlop={8}
            onPress={() => setTalkOpen(true)}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <CommentIcon size={22} color={palette.foreground} strokeWidth={2.2} />
            <Text style={styles.count}>{formatCount(commentCount)}</Text>
          </Pressable>
          <HoldButton label="Share" hint="Hold to send to a friend" still hitSlop={8} {...quickShare.press} style={styles.action}>
            <ShareIcon size={21} color={palette.foreground} />
            {shows.shares && (shot.share_count ?? 0) > 0 ? <Text style={styles.count}>{formatCount(shot.share_count ?? 0)}</Text> : null}
          </HoldButton>
        </View>
        <View style={styles.group}>
          {shows.rehype && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={rehyped ? "Rehyped. Tap to undo" : "Rehype"}
              accessibilityState={{ selected: rehyped, busy: rehypePending }}
              disabled={!viewerId}
              hitSlop={8}
              onPress={() => {
                const went = toggleRehyped();
                if (went) void Haptics.selectionAsync();
              }}
              style={({ pressed }) => [styles.action, pressed && styles.pressed, rehypePending && styles.busy]}
            >
              <RehypeIcon size={23} active={rehyped} color={palette.foreground} />
              {rehypeCount > 0 && <Text style={[styles.count, rehyped && styles.countRehyped]}>{formatCount(rehypeCount)}</Text>}
            </Pressable>
          )}
          <HoldButton
            label={saved ? "In your Library. Tap for playlists, hold to file" : "Save"}
            hint="Hold for your playlists"
            selected={saved}
            still
            hitSlop={8}
            {...saveMenus.press}
            style={styles.action}
          >
            <Pulse on={saved} as="fill">
              <Bookmark size={21} strokeWidth={2.2} color={saved ? palette.accent : palette.foreground} fill={saved ? palette.accent : "none"} />
            </Pulse>
          </HoldButton>
        </View>
      </View>

      {shot.caption ? (
        <Text style={styles.caption} numberOfLines={3}>
          <RichWords text={shot.caption} />
        </Text>
      ) : null}
      {peek && <PeekFor target={peek} hype={hype} onClose={() => setPeek(null)} />}

      {talkOpen && (
        <PostCommentsSheet
          sheet={talkSheet}
          post={shot.id}
          owner={shot.user_id}
          target="shot"
          onCount={(n) => noteDone("shot", shot.id, { comments: n })}
          stage={{
            thumb: shot.poster_url ?? null,
            name,
            caption: shot.caption ?? null,
            avatarHue: profile?.avatar_hue ?? null,
            avatarSrc: profile?.avatar_url ?? null,
          }}
        />
      )}
      {shareOpen && (
        <ShareSheet open={shareOpen} onClose={() => setShareOpen(false)} kind="shot" id={shot.id} imageUrls={[shot.poster_url ?? ""]} initialSlide={0} />
      )}
      {quickShare.overlay && <Above>{quickShare.overlay}</Above>}
      {saveMenus.layer && <Above>{saveMenus.layer}</Above>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "rgba(42, 42, 42, 0.5)" },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  who: { flex: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  name: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm, flexShrink: 1 },
  when: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  // relative mx-4 aspect-[4/5] overflow-hidden rounded-2xl bg-black
  media: { marginHorizontal: 16, aspectRatio: TILE_RATIO, borderRadius: 16, overflow: "hidden", backgroundColor: "#000" },
  // absolute left-3 top-3 rounded-pill bg-black/50 px-2 py-1 text-[10px] font-black
  badge: {
    position: "absolute",
    left: 12,
    top: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeText: { color: "#fff", fontFamily: family.extrabold, fontSize: 10, letterSpacing: 0.5 },
  playWrap: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  // h-14 w-14 rounded-full bg-black/45
  play: { width: 56, height: 56, borderRadius: 28, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", paddingLeft: 4 },
  mute: {
    position: "absolute",
    right: 12,
    bottom: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  // justify-between with two groups, as the post card's row: reactions on
  // the left, keeping and passing on to the right.
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  group: { flexDirection: "row", alignItems: "center", gap: 20 },
  action: { flexDirection: "row", alignItems: "center", gap: 6 },
  busy: { opacity: 0.7 },
  countRehyped: { color: palette.accent },
  pressed: { transform: [{ scale: 0.9 }] },
  menu: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  count: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm, fontVariant: ["tabular-nums"] },
  countOn: { color: palette.hype },
  caption: { paddingHorizontal: 16, paddingTop: 8, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm, lineHeight: 19.6 },
});
