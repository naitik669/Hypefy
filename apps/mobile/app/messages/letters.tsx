import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, Feather } from "lucide-react-native";
import {
  letterWhen,
  readLetterRows,
  readOpenedLetter,
  type LetterRow,
  type OpenedLetter,
} from "@hypefy/core/dm-letter";
import { Avatar } from "@/avatar";
import { tolerate } from "@hypefy/core/query";
import { supabase } from "@/supabase";
import { LetterCover } from "@/letters/LetterArt";
import { LetterReader } from "@/letters/LetterReader";
import { useLetterFonts } from "@/letters/fonts";
import { family, palette, navSpace } from "@/theme";

/**
 * The letter Inbox: the web's /messages/letters.
 *
 * Envelopes only — `my_letters` is forbidden the words — so a list can
 * never show what a seal is still holding. A tap goes to `open_letter`.
 *
 * Rows, as Naitik drew it and asked for again on 31 Dec: the envelope as
 * the thumbnail, who it is from, whether the seal is still whole, and when
 * it came. The web's screen, part for part.
 */
export default function LettersScreen() {
  const insets = useSafeAreaInsets();
  useLetterFonts();
  const [box, setBox] = useState<"in" | "out">("in");
  const [rows, setRows] = useState<Record<"in" | "out", LetterRow[] | null>>({ in: null, out: null });
  const [mine, setMine] = useState<string | null>(null);
  const [reading, setReading] = useState<{ letter: OpenedLetter; from: string | null; to: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(async (which: "in" | "out") => {
    const { data, error } = await supabase.rpc("my_letters", { p_box: which });
    setRows((cur) => ({ ...cur, [which]: error ? [] : readLetterRows(data) }));
  }, []);

  useEffect(() => {
    // One async body: every setState here lands in a callback, after a
    // round trip, rather than synchronously inside the effect.
    void (async () => {
      // The union getUser() returns does not fit tolerate's shape, as in
      // ShareSheet: the user is null exactly when the error is set.
      const who: { data: { user: { id: string } | null }; error: unknown } = await supabase.auth.getUser();
      const auth = tolerate(who, "who is reading the Inbox");
      if (auth.user) {
        const me = tolerate(
          await supabase.from("profiles").select("username").eq("id", auth.user.id).maybeSingle(),
          "your username, for the letters you sent",
        );
        setMine(me?.username ?? null);
      }
      await load("in");
      await load("out");
    })();
  }, [load]);

  const open = async (r: LetterRow) => {
    setBusy(r.messageId);
    setFailed(null);
    const { data, error } = await supabase.rpc("open_letter", { p_message_id: r.messageId });
    const letter = error ? null : readOpenedLetter(data);
    setBusy(null);
    if (!letter) {
      setFailed(r.messageId);
      return;
    }
    setReading({
      letter,
      from: box === "in" ? r.withUsername : mine,
      to: box === "in" ? mine : r.withUsername,
    });
    if (box === "in") void load("in");
  };

  const here = rows[box];

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { height: 56 + insets.top, paddingTop: insets.top }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to Messages" onPress={() => router.back()} style={styles.back}>
          <ArrowLeft size={21} color={palette.foreground} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>Inbox</Text>
      </View>

      {/* Received / Sent, underlined, as on the web. */}
      <View style={styles.tabs}>
        {(["in", "out"] as const).map((k) => (
          <Pressable
            key={k}
            accessibilityRole="button"
            accessibilityState={{ selected: box === k }}
            onPress={() => setBox(k)}
            style={styles.tab}
          >
            <Text style={[styles.tabLabel, box === k && styles.tabLabelOn]}>{k === "in" ? "Received" : "Sent"}</Text>
            {box === k ? <View style={styles.tabLine} /> : null}
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: navSpace(insets.bottom) + 96, paddingTop: 12, gap: 10, paddingHorizontal: 12 }}>
        {here === null ? null : here.length === 0 ? (
          <Text style={styles.empty}>
            {box === "in"
              ? "No letters yet. When somebody writes you one it arrives sealed."
              : "You have not sent a letter yet. Letters are written on the website for now."}
          </Text>
        ) : (
          here.map((r) => (
            <Pressable key={r.messageId} accessibilityRole="button" onPress={() => void open(r)} style={styles.row}>
              <View style={styles.thumb}>
                <LetterCover
                  envelope={r.envelope}
                  wax={r.wax}
                  stamp={r.stamp}
                  width={104}
                  broken={r.opened}
                  sealId={`row${r.messageId.replace(/-/g, "")}`}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.topLine}>
                  <Text style={styles.small}>{box === "in" ? "Sent by" : "Sent to"}</Text>
                  <Text style={styles.small}>{letterWhen(r.createdAt)}</Text>
                </View>
                <View style={styles.whoLine}>
                  <Avatar name={r.withName ?? r.withUsername ?? "Someone"} hue={r.withHue} src={r.withAvatar} size={26} />
                  <Text numberOfLines={1} style={styles.who}>{r.withName ?? r.withUsername ?? "Someone"}</Text>
                </View>
                <View style={styles.stateLine}>
                  {!r.opened ? <View style={styles.dot} /> : null}
                  <Text style={[styles.state, !r.opened && styles.stateNew]}>
                    {busy === r.messageId
                      ? "Opening"
                      : failed === r.messageId
                        ? "Could not open it"
                        : r.opened
                          ? "Opened"
                          : "Not opened yet"}
                  </Text>
                </View>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>

      {/* Write: a feather, not a plus. Writing happens on the website for
          now, so it opens the chat picker rather than promising a composer
          this build does not carry. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Write a letter"
        onPress={() => router.push("/messages/new")}
        style={[styles.write, { bottom: navSpace(insets.bottom) + 16 }]}
      >
        <Feather size={19} color={palette.background} />
        <Text style={styles.writeLabel}>Write</Text>
      </Pressable>

      {reading && (
        <LetterReader letter={reading.letter} from={reading.from} to={reading.to} onClose={() => setReading(null)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  header: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, backgroundColor: palette.background },
  back: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: family.extrabold, fontSize: 22, letterSpacing: -0.5, color: palette.foreground },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.08)" },
  tab: { flex: 1, paddingTop: 4, paddingBottom: 12, alignItems: "center" },
  tabLabel: { fontFamily: family.bold, fontSize: 14.5, color: palette.muted },
  tabLabelOn: { color: palette.foreground },
  tabLine: { position: "absolute", left: 24, right: 24, bottom: 0, height: 2.5, borderRadius: 2, backgroundColor: palette.foreground },
  empty: { paddingHorizontal: 24, paddingTop: 48, textAlign: "center", fontFamily: family.medium, fontSize: 14.5, lineHeight: 24, color: palette.muted },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 18, backgroundColor: palette.elevated, padding: 10 },
  thumb: { borderRadius: 10, overflow: "hidden" },
  topLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
  small: { fontFamily: family.medium, fontSize: 12.5, color: palette.faint },
  whoLine: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  who: { flexShrink: 1, fontFamily: family.extrabold, fontSize: 15, color: palette.foreground },
  stateLine: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.accent },
  state: { fontFamily: family.medium, fontSize: 12.5, color: palette.faint },
  stateNew: { fontFamily: family.semibold, color: palette.accent },
  write: { position: "absolute", right: 20, height: 56, paddingHorizontal: 20, borderRadius: 20, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: palette.foreground },
  writeLabel: { fontFamily: family.extrabold, fontSize: 15, color: palette.background },
});
