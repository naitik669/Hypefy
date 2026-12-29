import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { Play, Volume2, VolumeX } from "lucide-react-native";
import { formatCount } from "@hypefy/core/format";
import { timeAgoShort } from "@hypefy/core/time";
import { palette, type, family } from "@/theme";
import { VerifiedStar } from "@/glyphs";
import { Avatar } from "@/avatar";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { useHypeMark } from "@/feed/useMarks";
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
 * Not ported yet: the rehype deck on the clip, Not interested, and the
 * comment and share buttons (the peek and the Shots tab have them).
 */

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
}: {
  shot: Shot;
  active: boolean;
  /** Whether you had hyped it when the feed loaded (shots/viewer). */
  hyped: boolean;
}) {
  const trim = trimOf(shot);
  const [peek, setPeek] = useState<PeekTarget | null>(null);
  const active = inView && !peek;
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const hype = useHypeMark("shot", shot.id, shot.user_id, { hyped, count: shot.hype_count ?? 0 });
  const { fx, press: pressHype } = useHypePress(hype.state, hype.pending, hype.toggle);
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
      </View>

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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hype.state.hyped ? "Remove your hype" : "Hype this Shot"}
          accessibilityState={{ selected: hype.state.hyped, busy: hype.pending }}
          hitSlop={8}
          onPress={pressHype}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <HypeStar size={23} hyped={hype.state.hyped} color={palette.foreground} fx={fx} spray={9} />
          <Text style={[styles.count, hype.state.hyped && styles.countOn]}>{formatCount(hype.state.count)}</Text>
        </Pressable>
      </View>

      {shot.caption ? (
        <Text style={styles.caption} numberOfLines={3}>
          <RichWords text={shot.caption} />
        </Text>
      ) : null}
      {peek && <PeekFor target={peek} hype={hype} onClose={() => setPeek(null)} />}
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
  actions: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 12 },
  action: { flexDirection: "row", alignItems: "center", gap: 6 },
  pressed: { transform: [{ scale: 0.9 }] },
  count: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm, fontVariant: ["tabular-nums"] },
  countOn: { color: palette.hype },
  caption: { paddingHorizontal: 16, paddingTop: 8, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm, lineHeight: 19.6 },
});
