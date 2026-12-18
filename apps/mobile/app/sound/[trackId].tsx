import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { ArrowUpRight, Bookmark, ListPlus, Lock, Music, Pause, Play, Plus } from "lucide-react-native";
import { SOUND_PAGE_SIZE, soundCountLine } from "@hypefy/core/sound-lookup";
import { saveSound, unsaveSound } from "@hypefy/core/sound-shelf";
import { supabase } from "@/supabase";
import { preview, usePlayingTrackId } from "@/music/preview";
import { SOUND_WORDS, composerRouteFor, loadSoundPage, type SoundView } from "@/sounds/page";
import { SoundPlaylistSheet } from "@/library/SoundPlaylistSheet";
import { Grid, Heading, PostTile, ShotTile } from "@/tiles/ResultGrids";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { base, palette, family } from "@/theme";

/**
 * One song, and everything on Hypefy made with it: the web's /sound/[trackId].
 * The "Sound" header, the web's SoundHero (the artwork to play it, the
 * title, the artist, "3 Shots · 1 post"; Use this sound, keep it, file it
 * in a playlist, open the full song), then Shots and Posts as the tag
 * page's grids, and "Showing the newest 60 of each" when there are more.
 *
 * Forced by the platform, and so different here:
 *  - **Use this sound carries the song itself** to the camera, not its id
 *    for a server to look up again (sounds/page.ts says why).
 *  - **The save answer is a strip at the foot**, not a toast.
 *  - **Nothing here with this sound** is said under the page's own header
 *    rather than the web's full-screen GoneScreen with its reel drawing;
 *    the words are the web's.
 */

type Loaded = { kind: "page"; view: SoundView; viewerId: string } | { kind: "gone" } | { kind: "failed"; message: string };

export default function SoundScreen() {
  const insets = useSafeAreaInsets();
  const { trackId: raw } = useLocalSearchParams<{ trackId: string }>();
  const [state, setState] = useState<Loaded | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [filing, setFiling] = useState(false);
  const [notice, say] = useNotice();
  const playingId = usePlayingTrackId();

  const read = useCallback(async (): Promise<Loaded> => {
    try {
      const res = await supabase.auth.getUser();
      if (res.error) throw new Error(`auth: ${res.error.message}`);
      const user = res.data.user;
      if (!user) return { kind: "failed", message: "You are signed out." };
      const view = await loadSoundPage(supabase, user.id, raw);
      return view ? { kind: "page", view, viewerId: user.id } : { kind: "gone" };
    } catch (e) {
      return { kind: "failed", message: e instanceof Error ? e.message : "Could not load this sound." };
    }
  }, [raw]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const got = await read();
      if (cancelled) return;
      setState(got);
      if (got.kind === "page") setSaved(got.view.saved);
    })();
    return () => {
      cancelled = true;
    };
  }, [read]);

  // Leaving the page stops what it was playing (the web's useStopPreviewOnUnmount).
  useEffect(() => () => preview.stop(), []);

  if (state === null) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Sound" />
        <View style={[base.screen, base.centre]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </View>
    );
  }
  if (state.kind !== "page") {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Sound" />
        {state.kind === "gone" ? (
          <View>
            <EmptyNote icon={Music} title={SOUND_WORDS.gone.title} text={SOUND_WORDS.gone.text} full />
            <Pressable accessibilityRole="link" onPress={() => router.replace("/shots")} style={styles.cta}>
              <Text style={styles.ctaText}>Back to Shots</Text>
            </Pressable>
          </View>
        ) : (
          <View style={[base.screen, base.centre]}>
            <Text style={base.title}>Could not load this sound</Text>
            <Text style={[base.body, styles.gap]}>{state.message}</Text>
          </View>
        )}
      </View>
    );
  }

  const { track, shots, posts, shotCount, postCount, canUse, original } = state.view.sound;
  const viewerId = state.viewerId;
  const countLine = soundCountLine(shotCount, postCount);
  const playing = playingId === track.id;
  const ownerName = original?.username ?? null;

  const toggleSave = async () => {
    if (pending) return;
    setPending(true);
    const was = saved;
    setSaved(!was);
    const ok = was ? await unsaveSound(supabase as never, viewerId, track.id) : await saveSound(supabase as never, viewerId, track);
    setPending(false);
    if (!ok) {
      setSaved(was);
      say(SOUND_WORDS.failed, "error");
      return;
    }
    say(was ? SOUND_WORDS.removed : SOUND_WORDS.added, "success");
  };

  return (
    <View style={base.screen}>
      <SettingsHeader title="Sound" />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}>
        {/* SoundHero: flex-col gap-4 px-4 pt-4 */}
        <View style={styles.hero}>
          <View style={styles.heroRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playing ? "Pause" : `Play ${track.title}`}
              accessibilityState={{ selected: playing }}
              onPress={() => preview.playPreview(track)}
              style={styles.art}
            >
              {track.artwork ? (
                <Image source={{ uri: track.artwork }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <View style={styles.artEmpty}>
                  <Music size={30} color={palette.accent} />
                </View>
              )}
              <View style={styles.artVeil}>
                {playing ? <Pause size={28} color="#ffffff" fill="#ffffff" /> : <Play size={28} color="#ffffff" fill="#ffffff" />}
              </View>
            </Pressable>
            <View style={styles.words}>
              <Text style={styles.title} numberOfLines={2} accessibilityRole="header">
                {track.title}
              </Text>
              {track.artist ? (
                ownerName ? (
                  <Text
                    accessibilityRole="link"
                    numberOfLines={1}
                    onPress={() => router.push({ pathname: "/u/[username]", params: { username: ownerName } })}
                    style={styles.artist}
                  >
                    {track.artist}
                  </Text>
                ) : (
                  <Text numberOfLines={1} style={styles.artist}>
                    {track.artist}
                  </Text>
                )
              ) : null}
              {countLine ? <Text style={styles.counts}>{countLine}</Text> : null}
            </View>
          </View>

          <View style={styles.buttons}>
            {canUse ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push(composerRouteFor(track))}
                style={({ pressed }) => [styles.use, pressed && styles.pressed]}
              >
                <Plus size={17} strokeWidth={2.6} color={palette.accentInk} />
                <Text style={styles.useText}>Use this sound</Text>
              </Pressable>
            ) : (
              // Said, rather than a button that is missing with no reason given.
              <View style={styles.locked}>
                <Lock size={14} color={palette.muted} />
                <Text style={styles.lockedText}>{SOUND_WORDS.locked}</Text>
              </View>
            )}
            {canUse && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: saved }}
                accessibilityLabel={saved ? "In your Library. Remove it" : "Add this sound to your Library"}
                onPress={() => void toggleSave()}
                style={styles.square}
              >
                <Bookmark size={18} color={saved ? palette.accent : palette.foreground} fill={saved ? palette.accent : "none"} />
              </Pressable>
            )}
            {canUse && (
              <Pressable accessibilityRole="button" accessibilityLabel="Add this sound to a playlist" onPress={() => setFiling(true)} style={styles.square}>
                <ListPlus size={18} color={palette.foreground} />
              </Pressable>
            )}
            {track.appleUrl ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Open the full song"
                onPress={() => void Linking.openURL(track.appleUrl!)}
                style={styles.square}
              >
                <ArrowUpRight size={18} color={palette.foreground} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.sections}>
          {shots.length > 0 && (
            <View>
              <Heading>Shots</Heading>
              <Grid items={shots} render={(s) => <ShotTile key={s.id} shot={s} />} />
            </View>
          )}
          {posts.length > 0 && (
            <View>
              <Heading>Posts</Heading>
              <Grid items={posts} render={(p) => <PostTile key={p.id} post={p} />} />
            </View>
          )}
          {(shotCount > SOUND_PAGE_SIZE || postCount > SOUND_PAGE_SIZE) && (
            <Text style={styles.capped}>Showing the newest {SOUND_PAGE_SIZE} of each.</Text>
          )}
        </View>
      </ScrollView>
      {filing && (
        <SoundPlaylistSheet
          track={track}
          say={(t) => say(t)}
          onClose={(changed) => {
            setFiling(false);
            // Filing a sound keeps it in the Library too.
            if (changed) setSaved(true);
          }}
        />
      )}
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: 8, textAlign: "center", paddingHorizontal: 24 },
  hero: { gap: 16, paddingHorizontal: 16, paddingTop: 16 },
  heroRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  // h-24 w-24 rounded-2xl bg-surface; the veil bg-black/35.
  art: { width: 96, height: 96, borderRadius: 16, overflow: "hidden", backgroundColor: palette.surface },
  artEmpty: { flex: 1, alignItems: "center", justifyContent: "center" },
  artVeil: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.35)" },
  words: { flex: 1, minWidth: 0 },
  // text-xl font-extrabold leading-tight tracking-tight
  title: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 20, lineHeight: 25, letterSpacing: -0.5 },
  artist: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: 14 },
  counts: { marginTop: 6, color: palette.faint, fontFamily: family.semibold, fontSize: 12 },
  buttons: { flexDirection: "row", gap: 8 },
  // h-11 flex-1 rounded-2xl bg-accent gap-2 text-sm font-extrabold text-accent-ink
  use: { height: 44, flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 16, backgroundColor: palette.accent },
  useText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 14 },
  pressed: { transform: [{ scale: 0.99 }] },
  // h-11 flex-1 rounded-2xl border px-3 text-xs font-semibold text-muted
  locked: { height: 44, flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 16, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 12 },
  lockedText: { color: palette.muted, fontFamily: family.semibold, fontSize: 12 },
  // h-11 w-11 rounded-2xl border
  square: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 16, borderWidth: 1, borderColor: palette.border },
  sections: { gap: 24, paddingTop: 24 },
  capped: { paddingHorizontal: 32, textAlign: "center", color: palette.faint, fontFamily: family.normal, fontSize: 12 },
  cta: { alignSelf: "center", height: 40, justifyContent: "center", borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 20 },
  ctaText: { color: palette.accentInk, fontFamily: family.bold, fontSize: 14 },
});
