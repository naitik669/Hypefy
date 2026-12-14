import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { Search, X } from "lucide-react-native";
import { GIF_CATEGORIES } from "@hypefy/core/gif-search";
import { family, palette, type } from "@/theme";
import { gifColumns, searchGifs, type GifPage, type PhoneGif } from "./gifs";

/**
 * The drawer's GIFs tab, as the web's GifPicker: a search box, the category
 * chips, a label, three columns of GIFs, and GIPHY's credit. Tapping one
 * sends it.
 *
 * What the web's picker has and this does not:
 *  - Faves. The web keeps them in that browser's localStorage, so they were
 *    never an account's; the phone has no such store in this build, so the
 *    Faves chip and each GIF's star are left out rather than shown and lost.
 */
const CHIPS = GIF_CATEGORIES.filter((c) => c.id !== "faves");

/** Switching chips re-uses what was already fetched, as on the web. */
const cache = new Map<string, GifPage>();

export function GifPane({
  ask,
  onPick,
}: {
  /** searchGifs with this phone's session and the site's origin bound in. */
  ask: (query: string) => ReturnType<typeof searchGifs>;
  onPick: (gif: PhoneGif) => void;
}) {
  const [cat, setCat] = useState("trending");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState<GifPage | null>(null);
  const [loading, setLoading] = useState(true);
  const gen = useRef(0);

  const query = search.trim() || (CHIPS.find((c) => c.id === cat)?.query ?? "");

  useEffect(() => {
    const mine = ++gen.current;
    const hit = cache.get(query);
    // Waits as the web's search does (240 ms), so a typed word is one
    // search, not six; a chip or the first load asks at once.
    const wait = search.trim() && !hit ? 240 : 0;
    const timer = setTimeout(async () => {
      const got = hit ?? (await ask(query));
      if (gen.current !== mine) return;
      if (!got.failed && !got.keyMissing) cache.set(query, got);
      setPage(got);
      setLoading(false);
    }, wait);
    return () => clearTimeout(timer);
  }, [query, search, ask]);

  const searching = search.trim().length > 0;
  const label = searching ? "Results" : (CHIPS.find((c) => c.id === cat)?.label ?? "Trending");
  const gifs = page?.gifs ?? [];

  return (
    <View style={styles.pane}>
      <View style={styles.searchRow}>
        <Search size={14} color={palette.faint} />
        <TextInput
          value={search}
          onChangeText={(q) => {
            setSearch(q);
            setLoading(true);
          }}
          placeholder="Search GIFs…"
          placeholderTextColor={palette.faint}
          style={styles.input}
          returnKeyType="search"
        />
        {searching && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => {
            setSearch("");
            setLoading(true);
          }}>
            <X size={14} color={palette.faint} />
          </Pressable>
        )}
      </View>

      {!searching && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipBar}>
          {CHIPS.map((c) => {
            const on = c.id === cat;
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  if (on) return;
                  setCat(c.id);
                  setLoading(true);
                }}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <Text style={styles.label}>{label.toUpperCase()}</Text>

      {page?.keyMissing ? (
        <Text style={styles.note}>GIFs not configured</Text>
      ) : loading && gifs.length === 0 ? (
        <ActivityIndicator color={palette.muted} style={styles.loading} />
      ) : gifs.length === 0 ? (
        page?.failed ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>GIFs aren’t loading</Text>
            <Text style={styles.emptyText}>The GIF service didn’t respond. Try again in a moment.</Text>
          </View>
        ) : (
          <Text style={styles.note}>No GIFs found</Text>
        )
      ) : (
        <ScrollView style={styles.grid} contentContainerStyle={[styles.columns, { opacity: loading ? 0.45 : 1 }]}>
          {gifColumns(gifs).map((col, i) => (
            <View key={i} style={styles.column}>
              {col.map((g) => (
                <Pressable
                  key={g.id}
                  accessibilityRole="button"
                  accessibilityLabel={g.title || "Send GIF"}
                  onPress={() => onPick(g)}
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <Image
                    source={{ uri: g.previewUrl }}
                    alt={g.title}
                    contentFit="cover"
                    style={[styles.gif, { aspectRatio: g.width && g.height ? g.width / g.height : 1 }]}
                  />
                </Pressable>
              ))}
            </View>
          ))}
        </ScrollView>
      )}

      {!page?.keyMissing && <Text style={styles.credit}>POWERED BY GIPHY</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  pane: { flex: 1, paddingTop: 8 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  input: { flex: 1, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm, paddingVertical: 4 },
  chipBar: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.border },
  chips: { gap: 6, paddingHorizontal: 8, paddingVertical: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: palette.surface },
  chipOn: { backgroundColor: palette.accent },
  chipText: { color: palette.muted, fontFamily: family.bold, fontSize: 11 },
  chipTextOn: { color: palette.accentInk },
  label: { color: palette.faint, fontFamily: family.bold, fontSize: type.tiny, letterSpacing: 1.5, paddingHorizontal: 12, paddingVertical: 4 },
  grid: { flex: 1 },
  columns: { flexDirection: "row", gap: 4, paddingHorizontal: 8, paddingBottom: 8 },
  column: { flex: 1, gap: 4 },
  gif: { width: "100%", borderRadius: 8, backgroundColor: palette.surface },
  pressed: { opacity: 0.6 },
  loading: { marginTop: 24 },
  note: { color: palette.faint, fontFamily: family.normal, fontSize: type.xs, textAlign: "center", marginTop: 24 },
  empty: { alignItems: "center", gap: 4, marginTop: 24, paddingHorizontal: 16 },
  emptyTitle: { color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },
  emptyText: { color: palette.faint, fontFamily: family.normal, fontSize: type.tiny, textAlign: "center" },
  credit: {
    color: palette.faint,
    opacity: 0.5,
    fontFamily: family.bold,
    fontSize: 9,
    letterSpacing: 1.5,
    textAlign: "right",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
});
