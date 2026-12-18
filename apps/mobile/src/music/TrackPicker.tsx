import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputInstance } from "react-native";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import type { Session } from "@supabase/supabase-js";
import { Music, Pause, Play, Plus, Search, X } from "lucide-react-native";
import { tolerate } from "@hypefy/core/query";
import { EMPTY_SHELF, loadSoundShelf, type SoundShelf } from "@hypefy/core/sound-shelf";
import { SOUND_CATEGORIES } from "@hypefy/core/sound-categories";
import type { Track } from "@hypefy/core/track";
import { supabase } from "@/supabase";
import { siteOrigin } from "@/site";
import { family, palette, type } from "@/theme";
import { EmptyNote } from "@/settings/controls";
import { MIN_QUERY, SEARCH_PAUSE_MS, playable, searchSongs } from "@/music/search";
import { preview, usePlayingTrackId } from "@/music/preview";

/**
 * The song sheet, as a Show uses it: the web's TrackPicker with
 * pickPart={false} (src/components/music/TrackPicker.tsx), so picking a
 * song hands it straight over and the part that plays is chosen on the
 * sticker.
 *
 * Forced by the platform, written here as the parity rule asks:
 * - No Recent searches. The web keeps them in localStorage; the phone has
 *   no synchronous store installed (@hypefy/core/kv says why), so there is
 *   nothing to keep them in. The rest of For you is the web's.
 * - Spotify songs are left out of every list: the web plays them through
 *   Spotify's browser SDK, which has no phone equivalent (search.ts).
 * - The sheet closes from its X or a tap above it (the web's also drags).
 * - The "Pick the moment" step is not here: only a Show picks songs on the
 *   phone, and a Show never takes that step.
 */

/** How many songs For you offers before "See more" (web FOR_YOU_SHOWN). */
export const FOR_YOU_SHOWN = 4;

async function token(): Promise<string | null> {
  try {
    const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
    return session?.access_token ?? null;
  } catch {
    return null;
  }
}

function SongRow({ track: t, playing, onPick }: { track: Track; playing: boolean; onPick: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${t.title} by ${t.artist}`} onPress={onPick} style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? "Pause preview" : "Play preview"}
        onPress={() => preview.playPreview(t)}
        style={styles.art}
      >
        {t.artwork ? (
          <Image alt="" source={{ uri: t.artwork }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <View style={styles.noArt}>
            <Music size={16} color={palette.faint} />
          </View>
        )}
        <View style={styles.artVeil}>
          {playing ? <Pause size={15} color="#fff" fill="#fff" /> : <Play size={15} color="#fff" fill="#fff" />}
        </View>
      </Pressable>
      <View style={styles.words}>
        <Text numberOfLines={1} style={styles.songTitle}>
          {t.title}
        </Text>
        <Text numberOfLines={1} style={styles.songArtist}>
          {t.artist}
        </Text>
      </View>
      <View style={styles.ring}>
        <Plus size={15} strokeWidth={2.6} color={palette.accent} />
      </View>
    </Pressable>
  );
}

/** A Browse tile: its two stops, and the faint artwork the web lays under them. */
function Category({ label, from, to, art, onPress }: { label: string; from: string; to: string; art?: string; onPress: () => void }) {
  const id = `cat-${label}`;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.cat, pressed && styles.catPressed]}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          {/* 135deg: top left to bottom right */}
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      {/* mix-blend-overlay has no React Native equivalent; plain 20% reads the same at this size. */}
      {art ? <Image alt="" source={{ uri: art }} style={[StyleSheet.absoluteFill, styles.catArt]} contentFit="cover" /> : null}
      <Text style={styles.catLabel}>{label}</Text>
    </Pressable>
  );
}

export function TrackPicker({
  onClose,
  onSelect,
  bottomInset,
}: {
  onClose: () => void;
  onSelect: (track: Track) => void;
  bottomInset: number;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; tracks: Track[] } | null>(null);
  const [shelf, setShelf] = useState<SoundShelf>(EMPTY_SHELF);
  const [tab, setTab] = useState<"foryou" | "saved">("foryou");
  const [focused, setFocused] = useState(false);
  const [allForYou, setAllForYou] = useState(false);
  const input = useRef<TextInputInstance>(null);
  const playingId = usePlayingTrackId();

  useEffect(() => {
    let dropped = false;
    void (async () => {
      const auth = await supabase.auth.getUser();
      const got = await loadSoundShelf(supabase as never, auth.data.user?.id ?? null);
      if (!dropped) setShelf(got);
    })().catch(() => {});
    return () => {
      dropped = true;
    };
  }, []);

  // Closing stops any preview, as the web's does.
  useEffect(() => () => preview.stop(), []);

  const q = query.trim();
  useEffect(() => {
    if (q.length < MIN_QUERY) return;
    let dropped = false;
    const wait = setTimeout(() => {
      void (async () => {
        const tracks = await searchSongs({ fetch: (url, init) => fetch(url, init), origin: siteOrigin(), token: await token(), query: q });
        if (!dropped) setFound({ q, tracks: (tracks ?? []).filter(playable) });
      })();
    }, SEARCH_PAUSE_MS);
    return () => {
      dropped = true;
      clearTimeout(wait);
    };
  }, [q]);

  const typed = q.length >= MIN_QUERY;
  const loading = typed && found?.q !== q;
  const showResults = typed;
  const showTrending = !showResults && focused;
  const browsing = !showResults && !showTrending;
  const trending = shelf.trending.filter(playable);
  const saved = shelf.saved.filter(playable);
  const forYou = allForYou ? trending : trending.slice(0, FOR_YOU_SHOWN);

  const list: { title: string | null; items: Track[] } | null = showResults
    ? loading
      ? null
      : { title: null, items: found?.tracks ?? [] }
    : showTrending
      ? trending.length > 0
        ? { title: "Trending now", items: trending }
        : null
      : tab === "saved" && saved.length > 0
        ? { title: null, items: saved }
        : null;

  function pick(track: Track) {
    preview.stop();
    onSelect(track);
    onClose();
  }

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.veil} />
      <View style={[styles.sheet, { paddingBottom: Math.max(12, bottomInset) + 12 }]}>
        <View style={styles.handle}>
          <View style={styles.grip} />
          <View style={styles.titleRow}>
            <Text style={styles.title}>Add a song</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.x}>
              <X size={18} color={palette.muted} />
            </Pressable>
          </View>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
          <View style={styles.field}>
            <Search size={16} color={palette.faint} style={styles.fieldIcon} />
            <TextInput
              ref={input}
              value={query}
              onChangeText={setQuery}
              onFocus={() => setFocused(true)}
              placeholder="Search songs or artists…"
              placeholderTextColor={palette.faint}
              autoFocus
              style={styles.input}
            />
            {(query || focused) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => {
                  setQuery("");
                  setFocused(false);
                  input.current?.blur();
                }}
                style={styles.clear}
              >
                <X size={16} color={palette.faint} />
              </Pressable>
            )}
          </View>

          {browsing && (
            <View>
              <View accessibilityRole="tablist" accessibilityLabel="Songs" style={styles.tabs}>
                {(
                  [
                    ["foryou", "For you"],
                    ["saved", "Saved"],
                  ] as const
                ).map(([k, label]) => (
                  <Pressable
                    key={k}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: tab === k }}
                    onPress={() => setTab(k)}
                    style={[styles.tab, tab === k && styles.tabOn]}
                  >
                    <Text style={[styles.tabText, tab === k && styles.tabTextOn]}>{label}</Text>
                  </Pressable>
                ))}
              </View>

              {tab === "foryou" && (
                <>
                  {forYou.length > 0 && (
                    <>
                      <View style={styles.headRow}>
                        <Text style={styles.head}>For you</Text>
                        {trending.length > FOR_YOU_SHOWN && (
                          <Pressable accessibilityRole="button" onPress={() => setAllForYou((v) => !v)}>
                            <Text style={styles.more}>{allForYou ? "Show less" : "See more"}</Text>
                          </Pressable>
                        )}
                      </View>
                      {forYou.map((t) => (
                        <SongRow key={t.id} track={t} playing={playingId === t.id} onPick={() => pick(t)} />
                      ))}
                    </>
                  )}

                  <Text style={[styles.head, styles.browseHead]}>Browse</Text>
                  <View style={styles.grid}>
                    {SOUND_CATEGORIES.map((c, i) => (
                      <View key={c.label} style={styles.cell}>
                        <Category
                          label={c.label}
                          from={c.from}
                          to={c.to}
                          art={trending[i % Math.max(1, trending.length)]?.artwork}
                          onPress={() => setQuery(c.query)}
                        />
                      </View>
                    ))}
                  </View>
                </>
              )}
            </View>
          )}

          <View style={browsing && tab === "foryou" ? styles.listOpen : styles.listHeld}>
            {loading ? (
              <View>
                {Array.from({ length: 5 }).map((_, i) => (
                  <View key={i} style={styles.skelRow}>
                    <View style={styles.skelArt} />
                    <View style={styles.skelWords}>
                      <View style={[styles.skelLine, { width: `${50 + (i % 3) * 15}%` }]} />
                      <View style={[styles.skelLine, styles.skelShort]} />
                    </View>
                  </View>
                ))}
              </View>
            ) : list && list.items.length > 0 ? (
              <View>
                {list.title && <Text style={[styles.head, styles.firstHead]}>{list.title}</Text>}
                {list.items.map((t) => (
                  <SongRow key={t.id} track={t} playing={playingId === t.id} onPick={() => pick(t)} />
                ))}
              </View>
            ) : showResults ? (
              <EmptyNote icon={Music} title="No songs found" text="Try a different title or artist." />
            ) : browsing && tab === "saved" ? (
              <EmptyNote icon={Music} title="Nothing saved yet" text="Save a sound from a Shot and it waits here." />
            ) : browsing ? (
              <Text style={styles.credit}>30-second previews provided by Apple Music</Text>
            ) : (
              <View style={styles.prompt}>
                <Music size={28} color={palette.faint} />
                <Text style={styles.promptText}>Search for a song to attach</Text>
                <Text style={styles.promptNote}>30-second previews provided by Apple Music</Text>
              </View>
            )}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  veil: { flex: 1, backgroundColor: "rgba(0, 0, 0, 0.7)" },
  sheet: { maxHeight: "88%", borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: palette.border, backgroundColor: palette.elevated },
  handle: { paddingHorizontal: 20, paddingBottom: 8, paddingTop: 12 },
  grip: { alignSelf: "center", width: 40, height: 6, borderRadius: 3, backgroundColor: palette.border, marginBottom: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: type.base, fontFamily: family.bold, color: palette.foreground },
  x: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: 20 },
  // relative pb-3; input pl-10 pr-10
  field: { marginBottom: 12, justifyContent: "center" },
  fieldIcon: { position: "absolute", left: 14, zIndex: 1 },
  input: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingLeft: 40,
    paddingRight: 40,
    fontSize: type.sm,
    fontFamily: family.normal,
    color: palette.foreground,
  },
  clear: { position: "absolute", right: 12, padding: 2 },
  // flex rounded-[13px] bg-surface p-[3px]
  tabs: { flexDirection: "row", borderRadius: 13, backgroundColor: palette.surface, padding: 3 },
  // flex-1 rounded-[10px] py-1.5 text-xs font-bold
  tab: { flex: 1, borderRadius: 10, paddingVertical: 6, alignItems: "center" },
  tabOn: { backgroundColor: palette.elevated },
  tabText: { fontSize: type.xs, fontFamily: family.bold, color: palette.muted },
  tabTextOn: { color: palette.foreground },
  // flex items-center justify-between px-1 pb-1 pt-3
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4, paddingBottom: 4, paddingTop: 12 },
  // text-xs font-bold uppercase tracking-widest text-faint
  head: { fontSize: type.xs, fontFamily: family.bold, letterSpacing: 1.2, textTransform: "uppercase", color: palette.faint },
  // px-1 pb-1.5 pt-3
  browseHead: { paddingHorizontal: 4, paddingBottom: 6, paddingTop: 12 },
  firstHead: { paddingHorizontal: 4, paddingBottom: 4 },
  // text-[11px] font-semibold text-accent
  more: { fontSize: 11, fontFamily: family.semibold, color: palette.accent },
  // grid grid-cols-2 gap-2
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4, rowGap: 8 },
  cell: { width: "50%", paddingHorizontal: 4 },
  // relative flex h-[62px] items-end overflow-hidden rounded-[14px] px-3 pb-2 text-[13px] font-bold text-accent-ink
  cat: { height: 62, borderRadius: 14, overflow: "hidden", justifyContent: "flex-end", paddingHorizontal: 12, paddingBottom: 8 },
  catPressed: { transform: [{ scale: 0.97 }] },
  catArt: { opacity: 0.2 },
  catLabel: { fontSize: 13, fontFamily: family.bold, color: palette.accentInk },
  // flex w-full items-center gap-3 rounded-xl px-1 py-2
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 4, paddingVertical: 8 },
  // h-11 w-11 rounded-lg bg-surface
  art: { width: 44, height: 44, borderRadius: 8, overflow: "hidden", backgroundColor: palette.surface },
  noArt: { flex: 1, alignItems: "center", justifyContent: "center" },
  artVeil: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0, 0, 0, 0.4)" },
  words: { flex: 1, minWidth: 0 },
  songTitle: { fontSize: type.sm, fontFamily: family.semibold, color: palette.foreground },
  songArtist: { fontSize: type.xs, fontFamily: family.normal, color: palette.muted },
  // h-[26px] w-[26px] rounded-full border-[1.5px] border-accent
  ring: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: palette.accent, alignItems: "center", justifyContent: "center" },
  listOpen: { paddingBottom: 8 },
  // min-h-[280px]
  listHeld: { paddingBottom: 8, minHeight: 280 },
  skelRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  skelArt: { width: 44, height: 44, borderRadius: 8, backgroundColor: palette.surface },
  skelWords: { flex: 1, gap: 6 },
  skelLine: { height: 12, borderRadius: 4, backgroundColor: palette.surface },
  skelShort: { width: 80, height: 10 },
  // px-1 pb-1 pt-3 text-center text-[11px] text-faint
  credit: { paddingHorizontal: 4, paddingBottom: 4, paddingTop: 12, textAlign: "center", fontSize: 11, fontFamily: family.normal, color: palette.faint },
  prompt: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 40 },
  promptText: { fontSize: type.sm, fontFamily: family.normal, color: palette.muted },
  promptNote: { fontSize: type.xs, fontFamily: family.normal, color: palette.faint },
});
