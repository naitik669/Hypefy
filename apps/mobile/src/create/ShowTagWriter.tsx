import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { MapPin } from "lucide-react-native";
import { typedValue, type LayerPayload, type LocationPayload, type ShowLayer } from "@hypefy/core/show-layers";
import { lookFor } from "@hypefy/core/show-looks";
import { Plate, ink } from "@/shows/plate";
import { Avatar } from "@/avatar";
import type { Session } from "@supabase/supabase-js";
import { tolerate } from "@hypefy/core/query";
import { supabase } from "@/supabase";
import { siteOrigin } from "@/site";
import {
  PLACE_PAUSE_MS,
  suggestPeople,
  suggestPlaces,
  suggestTags,
  type PersonSuggestion,
  type Place,
  type TagSuggestion,
} from "@/shows/tag-suggest";
import type { TagType } from "@/create/arrange";
import { palette, family } from "@/theme";

/**
 * A tag, typed on the sticker itself: the web's TagWriter
 * (src/components/shows/TagWriter.tsx). The rest of the picture dims and
 * the sticker comes up near the top as the field, in its own colours, so
 * what is typed is already what it will look like. Under it, what it might
 * be: a place with the rest of its address, a person, a tag people already
 * use. Picking one finishes it.
 *
 * Forced by the platform: the web's "Use where I am now" asks the
 * browser for the position; the phone build has no location module, so
 * the place is typed (adding one is a native build).
 */

/** The web's people search waits this long after a keystroke (useMentionHashtag). */
const PEOPLE_PAUSE_MS = 180;

export function ShowTagWriter({
  layer,
  onType,
  onPick,
  onDone,
  topInset,
}: {
  layer: ShowLayer & { type: TagType };
  onType: (value: string) => void;
  onPick: (payload: LayerPayload) => void;
  onDone: () => void;
  topInset: number;
}) {
  const [value, setValue] = useState(() => typedValue(layer));
  const look = lookFor(layer.type, layer.look, layer.tint);
  const prefix = layer.type === "hashtag" ? "#" : layer.type === "mention" ? "@" : "";
  const placeholder =
    layer.type === "location" ? "Where are you?" : layer.type === "hashtag" ? "tag" : layer.type === "mention" ? "someone" : "hypefy.app";

  return (
    <View style={styles.dim}>
      <Pressable accessibilityRole="button" onPress={onDone} style={[styles.done, { top: topInset + 14 }]}>
        <Text style={styles.doneText}>Done</Text>
      </Pressable>

      <View style={[styles.chipRow, { top: topInset + 120 }]}>
        <Plate css={look.box} style={[styles.chip, { transform: [{ rotate: "-2deg" }] }]}>
          {layer.type === "location" && <MapPin size={20} strokeWidth={2.6} color={look.ink} />}
          {prefix ? <Text style={ink(look.title, 20)}>{prefix}</Text> : null}
          <TextInput
            autoFocus
            value={value}
            onChangeText={(next) => {
              setValue(next);
              onType(next);
            }}
            onSubmitEditing={onDone}
            placeholder={placeholder}
            placeholderTextColor={withAlpha(look.ink, 0.45)}
            keyboardType={layer.type === "link" ? "url" : "default"}
            autoCapitalize={layer.type === "location" ? "words" : "none"}
            autoCorrect={false}
            spellCheck={false}
            maxLength={layer.type === "link" ? 2048 : 60}
            accessibilityLabel={layer.type === "location" ? "Place" : layer.type === "mention" ? "Username" : layer.type === "link" ? "Link" : "Tag"}
            selectionColor={look.ink}
            style={[ink(look.title, 20), styles.input]}
          />
        </Plate>
      </View>

      <View style={[styles.under, { top: topInset + 200 }]}>
        {layer.type === "location" && (
          <PlaceList query={value} onPick={(p) => onPick({ place: p.name, area: p.area } satisfies LocationPayload)} />
        )}
        {layer.type === "mention" && <PeopleRow query={value} onPick={(username) => onPick({ username })} />}
        {layer.type === "hashtag" && <TagRow query={value} onPick={(tag) => onPick({ tag })} />}
        {layer.type === "link" && <Text style={styles.note}>Only https links. People see where it goes before they tap.</Text>}
      </View>
    </View>
  );
}

/** A colour at some opacity, for the placeholder (the web's placeholder:opacity-45). */
function withAlpha(color: string, alpha: number): string {
  const m = color.match(/^#([0-9a-f]{6})$/i);
  if (!m) return `rgba(255,255,255,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Waits for typing to pause, then asks; only the newest answer is kept. */
function useAsked<T>(query: string, pause: number, ask: (q: string) => Promise<T[]>): T[] {
  const [found, setFound] = useState<{ q: string; items: T[] }>({ q: "", items: [] });
  const asked = useRef(0);
  const askRef = useRef(ask);
  useEffect(() => {
    askRef.current = ask;
  });
  useEffect(() => {
    const ticket = ++asked.current;
    const wait = setTimeout(() => {
      void askRef.current(query).then((items) => {
        if (ticket === asked.current) setFound({ q: query, items });
      });
    }, pause);
    return () => clearTimeout(wait);
  }, [query, pause]);
  return found.q === query ? found.items : [];
}

async function token(): Promise<string | null> {
  try {
    const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
    return session?.access_token ?? null;
  } catch {
    return null;
  }
}

function PlaceList({ query, onPick }: { query: string; onPick: (place: Place) => void }) {
  const places = useAsked<Place>(query.trim(), PLACE_PAUSE_MS, async (q) =>
    suggestPlaces({ fetch: (url, init) => fetch(url, init), origin: siteOrigin(), token: await token(), query: q }),
  );
  if (places.length === 0) return null;
  return (
    <View accessibilityLabel="Places" style={styles.places}>
      {places.map((p) => (
        <Pressable
          key={`${p.name}|${p.area}`}
          accessibilityRole="button"
          onPress={() => onPick(p)}
          style={({ pressed }) => [styles.place, pressed && styles.placePressed]}
        >
          <View style={styles.pin}>
            <MapPin size={18} color="#f87171" fill="#f87171" strokeWidth={0} />
          </View>
          <View style={styles.shrink}>
            <Text numberOfLines={1} style={styles.placeName}>
              {p.name}
            </Text>
            {p.area ? (
              <Text numberOfLines={1} style={styles.placeArea}>
                {p.area}
              </Text>
            ) : null}
          </View>
        </Pressable>
      ))}
      <Text style={styles.osm}>Places © OpenStreetMap contributors</Text>
    </View>
  );
}

function PeopleRow({ query, onPick }: { query: string; onPick: (username: string) => void }) {
  const people = useAsked<PersonSuggestion>(query, PEOPLE_PAUSE_MS, (q) => suggestPeople(supabase as never, q));
  if (people.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel="People" contentContainerStyle={styles.people}>
      {people.map((p) => (
        <Pressable key={p.id} accessibilityRole="button" onPress={() => onPick(p.username)} style={styles.person}>
          <View style={styles.face}>
            <Avatar name={p.display_name ?? p.username} hue={p.avatar_hue ?? 280} size={52} src={p.avatar_url} radius={17} />
          </View>
          <Text numberOfLines={1} style={styles.personName}>
            {p.username}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function TagRow({ query, onPick }: { query: string; onPick: (tag: string) => void }) {
  const tags = useAsked<TagSuggestion>(query, PEOPLE_PAUSE_MS, (q) => suggestTags(supabase as never, q));
  if (tags.length === 0) return null;
  return (
    <View accessibilityLabel="Tags" style={styles.tags}>
      {tags.slice(0, 8).map((t) => (
        <Pressable key={t.tag} accessibilityRole="button" onPress={() => onPick(t.tag)} style={styles.tag}>
          <Text style={styles.tagText}>
            #{t.tag}
            {t.count > 0 ? <Text style={styles.tagCount}> · {t.count}</Text> : null}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const shadow = { textShadowColor: "rgba(0,0,0,0.6)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 };

const styles = StyleSheet.create({
  // absolute inset-0 z-40 bg-black/45
  dim: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)" },
  // absolute right-3 top-3.5 h-10 rounded-[14px] bg-accent px-[18px] text-[15px] font-extrabold
  done: { position: "absolute", right: 12, height: 40, borderRadius: 14, paddingHorizontal: 18, backgroundColor: palette.accent, justifyContent: "center" },
  doneText: { color: palette.accentInk, fontSize: 15, fontFamily: family.extrabold },
  // absolute inset-x-0 top-[120px] flex justify-center px-6
  chipRow: { position: "absolute", left: 24, right: 24, alignItems: "center" },
  // flex max-w-full items-center gap-2 shadow-[0_12px_26px_rgba(0,0,0,0.4)]
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: "100%",
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 13,
    shadowOffset: { width: 0, height: 12 },
    elevation: 10,
  },
  input: { minWidth: 48, maxWidth: 260, padding: 0 },
  // absolute inset-x-5 top-[200px]
  under: { position: "absolute", left: 20, right: 20 },
  note: { textAlign: "center", fontSize: 12, fontFamily: family.semibold, color: "rgba(255,255,255,0.8)", ...shadow },
  // rounded-[20px] bg-neutral-900/85 p-1.5
  places: { borderRadius: 20, backgroundColor: "rgba(23,23,23,0.85)", padding: 6 },
  place: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  placePressed: { backgroundColor: "rgba(255,255,255,0.1)" },
  // h-9 w-9 rounded-xl bg-red-500/20 text-red-400
  pin: { width: 36, height: 36, borderRadius: 12, backgroundColor: "rgba(239,68,68,0.2)", alignItems: "center", justifyContent: "center" },
  shrink: { flexShrink: 1 },
  placeName: { fontSize: 15, fontFamily: family.extrabold, color: "#fff" },
  placeArea: { fontSize: 12, fontFamily: family.semibold, color: "rgba(255,255,255,0.7)" },
  // px-3 pb-1 pt-0.5 text-[10px] font-semibold text-white/50
  osm: { paddingHorizontal: 12, paddingBottom: 4, paddingTop: 2, fontSize: 10, fontFamily: family.semibold, color: "rgba(255,255,255,0.5)" },
  // flex gap-2 overflow-x-auto pb-1
  people: { gap: 8, paddingBottom: 4 },
  // flex w-[66px] shrink-0 flex-col items-center gap-1.5
  person: { width: 66, alignItems: "center", gap: 6 },
  // rounded-[19px] border-2 border-white/90
  face: { borderRadius: 19, borderWidth: 2, borderColor: "rgba(255,255,255,0.9)" },
  personName: { maxWidth: 66, fontSize: 11, fontFamily: family.bold, color: "#fff", ...shadow },
  // flex flex-wrap justify-center gap-2
  tags: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 },
  // h-10 rounded-[13px] bg-black/55 px-3.5 text-[13px] font-bold
  tag: { height: 40, borderRadius: 13, backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 14, justifyContent: "center" },
  tagText: { fontSize: 13, fontFamily: family.bold, color: "#fff" },
  tagCount: { fontFamily: family.semibold, color: "rgba(255,255,255,0.6)" },
});
