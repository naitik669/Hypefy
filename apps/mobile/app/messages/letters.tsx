import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, Feather } from "lucide-react-native";
import {
  readLetterRows,
  readOpenedLetter,
  type LetterRow,
  type OpenedLetter,
} from "@hypefy/core/dm-letter";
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
 * Forced by the platform, and so different here:
 *  - **The pile does not fold on scroll.** The web watches window.scrollY;
 *    a ScrollView's offset would do it, but the pile is laid out above the
 *    list rather than inside it, so folding it would resize the list under
 *    the finger. The newest three still lean on each other at the top.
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
  const pile = (here ?? []).slice(0, 3);
  const grid = (here ?? []).slice(3);

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { height: 56 + insets.top, paddingTop: insets.top }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to Messages" onPress={() => router.back()} style={styles.back}>
          <ArrowLeft size={21} color={palette.foreground} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>Letters</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: navSpace(insets.bottom) + 40 }}>
        {pile.length > 0 && (
          <View style={styles.pile}>
            {pile.map((r, i) => (
              <Pressable
                key={r.messageId}
                accessibilityRole="button"
                accessibilityLabel={`${box === "in" ? "Letter from" : "Your letter to"} @${r.withUsername ?? "them"}`}
                onPress={() => void open(r)}
                style={{
                  position: "absolute",
                  left: "50%",
                  top: 8,
                  marginLeft: -119,
                  transform: [{ translateY: i * 9 }, { rotate: `${[-4, 3, -2][i] ?? 0}deg` }, { scale: 1 - i * 0.04 }],
                  zIndex: 3 - i,
                }}
              >
                <LetterCover
                  envelope={r.envelope}
                  wax={r.wax}
                  stamp={r.stamp}
                  to={box === "in" ? mine : r.withUsername}
                  width={238}
                  broken={r.opened}
                  sealId={`p${r.messageId.replace(/-/g, "")}`}
                />
              </Pressable>
            ))}
          </View>
        )}

        <View style={styles.tabs}>
          {(["in", "out"] as const).map((k) => (
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityState={{ selected: box === k }}
              onPress={() => setBox(k)}
              style={[styles.tab, box === k && styles.tabOn]}
            >
              <Text style={[styles.tabLabel, box === k && styles.tabLabelOn]}>{k === "in" ? "Received" : "Sent"}</Text>
            </Pressable>
          ))}
        </View>

        {here === null ? null : here.length === 0 ? (
          <Text style={styles.empty}>
            {box === "in"
              ? "No letters yet. When somebody writes you one it arrives sealed."
              : "You have not sent a letter yet. Letters are written on the website for now."}
          </Text>
        ) : (
          <View style={styles.grid}>
            {grid.map((r) => (
              <Pressable key={r.messageId} accessibilityRole="button" onPress={() => void open(r)} style={styles.cell}>
                <LetterCover
                  envelope={r.envelope}
                  wax={r.wax}
                  stamp={r.stamp}
                  to={box === "in" ? mine : r.withUsername}
                  width={146}
                  broken={r.opened}
                  sealId={`g${r.messageId.replace(/-/g, "")}`}
                />
                <Text numberOfLines={1} style={styles.who}>
                  {box === "in" ? "From" : "To"} @{r.withUsername ?? "them"}
                </Text>
                <Text numberOfLines={1} style={styles.state}>
                  {busy === r.messageId
                    ? "Opening"
                    : failed === r.messageId
                      ? "Could not open it"
                      : r.opened
                        ? "Opened"
                        : box === "in"
                          ? "Sealed"
                          : "Not opened yet"}
                </Text>
              </Pressable>
            ))}
          </View>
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
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, backgroundColor: palette.background },
  back: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: family.extrabold, fontSize: 22, letterSpacing: -0.5, color: palette.foreground },
  pile: { height: 188, marginHorizontal: 16 },
  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12 },
  tab: { height: 36, paddingHorizontal: 16, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.06)" },
  tabOn: { backgroundColor: palette.foreground },
  tabLabel: { fontFamily: family.bold, fontSize: 13.5, color: palette.muted },
  tabLabelOn: { color: palette.background },
  empty: { paddingHorizontal: 24, paddingTop: 40, textAlign: "center", fontFamily: family.medium, fontSize: 14.5, lineHeight: 24, color: palette.muted },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 16 },
  cell: { width: 162, alignItems: "center", gap: 8, padding: 8, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.04)" },
  who: { alignSelf: "stretch", fontFamily: family.bold, fontSize: 13, color: palette.foreground },
  state: { alignSelf: "stretch", fontFamily: family.medium, fontSize: 11.5, color: palette.faint },
  write: { position: "absolute", right: 20, height: 56, paddingHorizontal: 20, borderRadius: 20, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: palette.foreground },
  writeLabel: { fontFamily: family.extrabold, fontSize: 15, color: palette.background },
});
