import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { timeAgo } from "@hypefy/core/time";
import { Avatar } from "@/avatar";
import { SettingsHeader } from "@/settings/Header";
import { ANSWERS_WORDS, answerCount, loadAnswers, type AnswerRow, type AnswersPage } from "@/shows/results";
import { supabase } from "@/supabase";
import { base, family, palette } from "@/theme";

/**
 * What people answered on your Show's question stickers — the web's
 * /shows/[showId]/answers. At /show-answers/[showId] rather than under
 * /shows/[showId]/, because app/shows/[showId].tsx is a file and expo-router
 * cannot nest a route under a file (a forced difference, as /chat-info).
 */
export default function ShowAnswers() {
  const { showId } = useLocalSearchParams<{ showId: string }>();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<AnswersPage | null | undefined>(undefined);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      const me = (await supabase.auth.getUser()).data.user?.id;
      const got = me ? await loadAnswers(supabase as never, String(showId), me) : null;
      if (!dropped) setPage(got);
    })();
    return () => {
      dropped = true;
    };
  }, [showId]);

  return (
    <View style={base.screen}>
      <SettingsHeader title="Answers" />
      {page === undefined ? (
        <ActivityIndicator style={styles.spinner} color={palette.muted} />
      ) : page === null ? (
        // The web's GoneScreen for a Show: gone and not yours are the same answer.
        <View style={styles.gone}>
          <Text style={base.title}>{"This Show's off air"}</Text>
          <Text style={[base.body, styles.goneText]}>{"It was deleted, expired, or isn't available right now."}</Text>
        </View>
      ) : page.questions.length === 0 && page.orphans.length === 0 ? (
        <Text style={styles.none}>{ANSWERS_WORDS.none}</Text>
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 96 }]}>
          {page.questions.map((q) => (
            <View key={q.id}>
              <Text style={styles.prompt}>{q.prompt}</Text>
              <Text style={styles.count}>{answerCount(q.answers.length)}</Text>
              <AnswerList answers={q.answers} />
            </View>
          ))}
          {page.orphans.length > 0 && (
            <View>
              <Text style={styles.prompt}>{ANSWERS_WORDS.orphanTitle}</Text>
              <Text style={styles.count}>{ANSWERS_WORDS.orphanText}</Text>
              <AnswerList answers={page.orphans} />
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function AnswerList({ answers }: { answers: AnswerRow[] }) {
  if (answers.length === 0) return null;
  return (
    <View style={styles.list}>
      {answers.map((a) => {
        const name = a.profiles?.display_name || a.profiles?.username || "Someone";
        return (
          <View key={a.id} style={styles.answer}>
            <Avatar name={name} hue={a.profiles?.avatar_hue ?? 200} size={34} src={a.profiles?.avatar_url} />
            <View style={styles.answerText}>
              <View style={styles.who}>
                <Text style={styles.name} numberOfLines={1}>
                  {name}
                </Text>
                <Text style={styles.when}>{timeAgo(a.created_at)}</Text>
              </View>
              <Text style={styles.words}>{a.body}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: 48 },
  gone: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, paddingBottom: 80 },
  goneText: { marginTop: 8, textAlign: "center" },
  none: { paddingHorizontal: 20, paddingTop: 40, textAlign: "center", color: palette.muted, fontSize: 14, fontFamily: family.normal },
  body: { gap: 28, paddingHorizontal: 16, paddingTop: 16 },
  prompt: { paddingHorizontal: 4, color: palette.foreground, fontSize: 15, lineHeight: 20, fontFamily: family.bold },
  count: { marginBottom: 12, paddingHorizontal: 4, paddingTop: 4, color: palette.faint, fontSize: 12, fontFamily: family.normal },
  list: { gap: 10 },
  answer: { flexDirection: "row", gap: 12, borderRadius: 16, backgroundColor: palette.surface, padding: 12 },
  answerText: { flex: 1, minWidth: 0 },
  who: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  name: { flexShrink: 1, color: palette.foreground, fontSize: 13, fontFamily: family.semibold },
  when: { color: palette.faint, fontSize: 11, fontFamily: family.normal },
  words: { paddingTop: 2, color: palette.muted, fontSize: 14, lineHeight: 19, fontFamily: family.normal },
});
