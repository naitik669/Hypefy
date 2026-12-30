import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Camera, Check, ChevronDown, ChevronRight, UserPlus, X } from "lucide-react-native";
import {
  firstThings,
  HIDE_FIRST_THINGS,
  loadFirstState,
  onFirstThing,
  wantsFirstThings,
  type FirstState,
  type FirstThing,
} from "@hypefy/core/first-things";
import { helloName } from "@hypefy/core/signup-flow";
import { HypeIcon } from "@/glyphs";
import { supabase } from "@/supabase";
import { toast } from "@/ui/toast";
import { family, palette } from "@/theme";

/** Where a tap goes. Hyping happens in the feed under the card, so that row brings the first post up. */
const GO: Record<Exclude<FirstThing["key"], "hype">, () => void> = {
  follow: () => router.push("/people"),
  post: () => router.push("/create/post"),
};
const ICON = {
  follow: <UserPlus size={18} color={palette.foreground} />,
  hype: <HypeIcon size={18} color="#ffd000" fill="#ffd000" />,
  post: <Camera size={18} color={palette.foreground} />,
};

/**
 * The first three things to do, at the top of a new account's Home: the web's
 * home/FirstThings.tsx. Gone once done, hidden, or a week old. Read again each
 * time Home comes back into view, since two of the three happen elsewhere.
 */
export function FirstThings({ toFirstPost }: { toFirstPost: () => void }) {
  const [card, setCard] = useState<{ name: string; state: FirstState } | null>(null);
  const [hidden, setHidden] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let gone = false;
      async function look() {
        const user = (await supabase.auth.getUser()).data.user;
        if (!user || !wantsFirstThings(user)) {
          if (!gone) setCard(null);
          return;
        }
        const [state, profile] = await Promise.all([
          loadFirstState(supabase as never, user.id),
          supabase.from("profiles").select("display_name, username").eq("id", user.id).maybeSingle(),
        ]);
        if (gone || !state) return;
        const who = profile.error ? null : (profile.data as { display_name: string | null; username: string | null } | null);
        setCard({ name: who?.display_name ?? who?.username ?? "you", state });
      }
      const again = () => void look().catch((e: unknown) => console.warn("[home] first things did not load", e));
      again();
      const stop = onFirstThing(again);
      return () => {
        gone = true;
        stop();
      };
    }, []),
  );

  async function hide() {
    setHidden(true);
    const { error } = await supabase.auth.updateUser(HIDE_FIRST_THINGS);
    if (!error) return;
    setHidden(false);
    toast("Couldn't hide that. Try again.", "error");
  }

  const rows = card ? firstThings(card.state) : [];
  if (hidden || !card || rows.length === 0) return null;
  return (
    <View accessibilityLabel="First things to do" style={styles.card}>
      <View style={styles.head}>
        <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>Make it yours, {helloName(card.name)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Hide this" onPress={() => void hide()} style={styles.hide}>
          <X size={18} color="#b4b4b4" />
        </Pressable>
      </View>
      {rows.map((row) => {
        const go = row.done ? null : row.key === "hype" ? toFirstPost : GO[row.key];
        return (
          <Pressable key={row.key} accessibilityRole={go ? "button" : undefined} disabled={!go} onPress={go ?? undefined} style={styles.row}>
            <View style={[styles.tile, row.done && styles.tileDone]}>
              {row.done ? <Check size={18} strokeWidth={3.2} color={palette.accentInk} /> : ICON[row.key]}
            </View>
            <View style={styles.words}>
              <Text style={[styles.what, row.done && styles.whatDone]}>{row.title}</Text>
              <Text style={styles.sub}>{row.sub}</Text>
            </View>
            {go && (row.key === "hype" ? <ChevronDown size={18} color="#b4b4b4" /> : <ChevronRight size={18} color="#b4b4b4" />)}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 8, marginBottom: 16, borderRadius: 24, backgroundColor: "#161616", paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { flexShrink: 1, color: palette.foreground, fontFamily: family.extrabold, fontSize: 21, letterSpacing: -0.52 },
  hide: { width: 44, height: 44, marginRight: -10, alignItems: "center", justifyContent: "center" },
  row: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 12 },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#2f2f2f" },
  tileDone: { backgroundColor: palette.accent },
  words: { flex: 1, minWidth: 0 },
  what: { color: palette.foreground, fontFamily: family.bold, fontSize: 15, lineHeight: 20 },
  whatDone: { color: "#a0a0a0" },
  sub: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 13, lineHeight: 18 },
});
