import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { ChevronLeft, FolderOpen, Pause, Play, Plus, X } from "lucide-react-native";
import { folderPaint } from "@hypefy/core/folders";
import { loadPlaylistSounds, nextInQueue, removePlaylistSound, type PlaylistSound } from "@hypefy/core/playlists";
import type { Track } from "@hypefy/core/track";
import { supabase } from "@/supabase";
import { preview, usePlayingTrackId } from "@/music/preview";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { FolderArt } from "@/library/FolderArt";
import { Grid } from "@/library/SavedGrid";
import { SoundRow } from "@/library/SoundRow";
import { PLAYLIST_EMPTY, countLine, loadPlaylist, type PlaylistDb, type PlaylistPage } from "@/library/playlist";
import { base, palette, family } from "@/theme";

/**
 * One playlist: the web's /collections/[collectionId] (FolderScreen) — its
 * tile large, lit from above in its own colour, its name and count, its
 * sounds with "Play sounds" (one after another, stopping at the end), then
 * everything in it, newest in first. Tap a thing to open it.
 *
 * Not ported yet, each a gap and not a design choice: Add and Edit (and
 * the header's pencil), the people it is shared with (invite, leave), and
 * holding things to select them (cover, move, take out). Those come with
 * making and editing playlists.
 *
 * Forced by the platform: the light from above is an SVG radial in the
 * playlist's colour, where the web masks the tile's own CSS gradient.
 */
const db = supabase as unknown as PlaylistDb;

export default function PlaylistScreen() {
  const { collectionId } = useLocalSearchParams<{ collectionId: string }>();
  const [page, setPage] = useState<PlaylistPage | "loading" | "failed">("loading");

  useEffect(() => {
    let cancelled = false;
    loadPlaylist(db, String(collectionId))
      .then((p) => {
        if (cancelled) return;
        // Invited but not answered: back to the Library, where it is answered.
        if (p.kind === "not-member") router.replace("/library");
        else setPage(p);
      })
      .catch(() => {
        if (!cancelled) setPage("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [collectionId]);

  if (page === "loading" || page === "failed" || page.kind !== "ready") {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Playlist" />
        {page === "loading" || (page !== "failed" && page.kind === "not-member") ? (
          <View style={base.centre}>
            <ActivityIndicator color={palette.muted} />
          </View>
        ) : page === "failed" ? (
          <EmptyNote icon={FolderOpen} title="Couldn't load that playlist" text="Check your connection and try again." />
        ) : (
          <EmptyNote icon={FolderOpen} title="This playlist is gone" text="It was deleted, or it isn't shared with you." />
        )}
      </View>
    );
  }
  return <Playlist page={page} />;
}

function Playlist({ page }: { page: Extract<PlaylistPage, { kind: "ready" }> }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { folder, items, role } = page;
  const [soundCount, setSoundCount] = useState(0);
  const [notice, say] = useNotice();
  const paint = folderPaint(folder.color, folder.id);
  const art = { ...folder, covers: items.slice(0, 4).map((i) => ({ kind: i.kind, thumb: i.thumb, video: i.video })) };
  const hero = Math.min(width * 0.46, 210);
  const total = items.length + soundCount;

  return (
    <View style={base.screen}>
      {/* Light from above, in the playlist's colour: radial 75% x 70% at the top centre, h-[420px], opacity 60. */}
      <Svg width={width} height={420} style={styles.glow} pointerEvents="none">
        <Defs>
          <RadialGradient id="glow" cx={width / 2} cy={0} fx={width / 2} fy={0} rx={width * 0.75} ry={420 * 0.7} gradientUnits="userSpaceOnUse">
            <Stop offset={0.1} stopColor={`hsl(${paint.from.h}, ${paint.from.s}%, ${paint.from.l}%)`} stopOpacity={1} />
            <Stop offset={0.72} stopColor={`hsl(${paint.to.h}, ${paint.to.s}%, ${paint.to.l}%)`} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={420} fill="url(#glow)" />
      </Svg>

      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 56, paddingBottom: insets.bottom + 40 }}>
        <View style={styles.hero}>
          <FolderArt folder={art} size={hero} variant="hero" />
          <View style={styles.nameRow}>
            {folder.emoji ? <Text style={styles.name}>{folder.emoji}</Text> : null}
            <Text style={[styles.name, styles.shrink]}>{folder.name}</Text>
          </View>
          <Text style={styles.count}>{countLine(total, role === "owner", folder.ownerUsername)}</Text>
        </View>

        <PlaylistSounds playlistId={folder.id} onCount={setSoundCount} say={say} />

        {items.length === 0 && soundCount === 0 ? (
          <EmptyNote icon={Plus} title={PLAYLIST_EMPTY.title} text={PLAYLIST_EMPTY.text} />
        ) : items.length === 0 ? null : (
          <Grid items={items} selecting={false} selected={new Set()} onToggle={() => undefined} />
        )}
      </ScrollView>

      {/* No bar: the back button floats on the playlist's light, with its own backing. */}
      <View style={[styles.header, { paddingTop: insets.top, height: insets.top + 56 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/library"))}
          style={styles.back}
        >
          <ChevronLeft size={24} color={palette.foreground} />
        </Pressable>
      </View>
      <NoticeStrip text={notice} bottom={insets.bottom + 16} />
    </View>
  );
}

/** The web's PlaylistSounds: the sounds, and "Play sounds" through them, stopping at the end. */
function PlaylistSounds({ playlistId, onCount, say }: { playlistId: string; onCount: (n: number) => void; say: (t: string, tone?: "error") => void }) {
  const [sounds, setSounds] = useState<PlaylistSound[] | null>(null);
  const playingId = usePlayingTrackId();
  /** Playing through: the sound the queue last started. Null when it is not. */
  const [queued, setQueued] = useState<string | null>(null);
  const heard = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    void loadPlaylistSounds(supabase as never, playlistId).then((s) => {
      if (!live) return;
      setSounds(s);
      onCount(s.length);
    });
    return () => {
      live = false;
      preview.stop();
    };
    // onCount is the parent's setter; it does not change what is loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playlistId]);

  const tracks = (sounds ?? []).map((s) => s.track);
  const ids = tracks.map((t) => t.id);

  const start = (track: Track) => {
    heard.current = track.id;
    setQueued(track.id);
    preview.ensurePlaying(track, { restart: true });
  };

  // One has stopped. If the queue was on it and it was heard playing, the
  // next one starts; at the end the queue is over.
  useEffect(() => {
    if (!queued) return;
    if (playingId === queued) {
      heard.current = queued;
      return;
    }
    if (playingId !== null || heard.current !== queued) return;
    const nextId = nextInQueue(ids, queued);
    const next = tracks.find((t) => t.id === nextId);
    const t = setTimeout(() => {
      if (next) start(next);
      else setQueued(null);
    }, 0);
    return () => clearTimeout(t);
    // `ids`/`tracks` are rebuilt every render from `sounds`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingId, queued, sounds]);

  const remove = async (track: Track) => {
    const before = sounds;
    setSounds((s) => (s ?? []).filter((x) => x.track.id !== track.id));
    if (!(await removePlaylistSound(supabase as never, playlistId, track.id))) {
      setSounds(before);
      say("Couldn't take that out", "error");
      return;
    }
    onCount((before?.length ?? 1) - 1);
  };

  if (!sounds || sounds.length === 0) return null;
  const through = queued !== null;

  return (
    <View style={styles.sounds}>
      <View style={styles.soundsHead}>
        <Text style={styles.kicker}>SOUNDS</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: through }}
          onPress={() => {
            if (through) {
              setQueued(null);
              preview.stop();
            } else if (tracks[0]) start(tracks[0]);
          }}
          style={styles.playAll}
        >
          {through ? <Pause size={13} color={palette.accentInk} fill={palette.accentInk} /> : <Play size={13} color={palette.accentInk} fill={palette.accentInk} />}
          <Text style={styles.playAllText}>{through ? "Stop" : "Play sounds"}</Text>
        </Pressable>
      </View>
      {tracks.map((t) => (
        <SoundRow
          key={t.id}
          track={t}
          // Started by hand mid-queue: carry on from here.
          onPlay={(track) => {
            if (through) {
              heard.current = null;
              setQueued(track.id);
            }
          }}
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Take ${t.title} out of this playlist`}
              onPress={() => void remove(t)}
              style={styles.x}
            >
              <X size={16} color={palette.faint} />
            </Pressable>
          }
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { position: "absolute", top: 0, left: 0, opacity: 0.6 },
  header: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: 8 },
  // h-10 w-10 rounded-full bg-black/25
  back: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0, 0, 0, 0.25)" },
  // flex-col items-center px-6 pb-6 pt-2 text-center
  hero: { alignItems: "center", paddingHorizontal: 24, paddingBottom: 24, paddingTop: 8 },
  // mt-5 text-[26px] extrabold leading-tight tracking-[-0.02em]
  nameRow: { marginTop: 20, flexDirection: "row", alignItems: "center", gap: 8, maxWidth: "100%" },
  name: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 26, lineHeight: 32, letterSpacing: -0.52, textAlign: "center" },
  shrink: { flexShrink: 1 },
  // mt-1 text-sm tabular-nums text-muted
  count: { marginTop: 4, color: palette.muted, fontFamily: family.normal, fontSize: 14, fontVariant: ["tabular-nums"] },
  sounds: { paddingBottom: 16 },
  soundsHead: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 4 },
  // text-xs bold uppercase tracking-widest text-faint
  kicker: { flex: 1, color: palette.faint, fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2 },
  // h-8 rounded-pill bg-accent px-3.5 text-xs extrabold text-accent-ink
  playAll: { height: 32, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, backgroundColor: palette.accent, paddingHorizontal: 14 },
  playAllText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 12 },
  x: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
