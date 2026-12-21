import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { router } from "expo-router";
import type { ShowLayer } from "@hypefy/core/show-layers";
import { NO_RESULTS, emptyResult, resultValue, type ResultKind } from "@hypefy/core/show-results";
import { timeAgoShort } from "@hypefy/core/time";
import { Avatar } from "@/avatar";
import { Sheet } from "@/library/Sheet";
import { EmptyNote } from "@/settings/controls";
import { supabase } from "@/supabase";
import { family, palette } from "@/theme";
import { BarChart3 } from "lucide-react-native";
import { RESULTS_WORDS, loadResults, resultHeading, resultOptions, resultSections, sectionLine, type ResultsState } from "./results";

/**
 * The web's ShowResultsSheet: who did what on your own Show, one section
 * per sticker anybody can answer, scrolled to the one you tapped. A
 * question is a way through to its answers, not a list (private text).
 */
export function ResultsSheet({
  showId,
  layers,
  focus,
  onClose,
}: {
  showId: string;
  layers: ShowLayer[];
  /** The tapped sticker; the sheet is open while this is not null. */
  focus: string | null;
  onClose: () => void;
}) {
  const open = focus !== null;
  const [got, setGot] = useState<{ for: string; value: ResultsState } | null>(null);
  const tops = useRef<Record<string, number>>({});
  const scroller = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    if (!open) return;
    let dropped = false;
    void loadResults(supabase as never, showId).then((value) => {
      if (!dropped) setGot({ for: showId, value });
    });
    return () => {
      dropped = true;
    };
  }, [open, showId]);

  const loaded = got?.for === showId ? got.value : null;
  const results = loaded?.results ?? NO_RESULTS;
  const sections = resultSections(layers);

  useEffect(() => {
    if (!open || !focus || !loaded) return;
    const y = tops.current[focus];
    if (y != null) scroller.current?.scrollTo({ y, animated: true });
  }, [open, focus, loaded]);

  return (
    <Sheet open={open} onClose={onClose} title={RESULTS_WORDS.title}>
      {sections.length === 0 ? (
        <EmptyNote icon={BarChart3} title={RESULTS_WORDS.emptyTitle} text={RESULTS_WORDS.emptyText} />
      ) : (
        <ScrollView ref={scroller} style={styles.scroll} contentContainerStyle={styles.body}>
          {loaded?.state === "unavailable" && <Text style={styles.unavailable}>{RESULTS_WORDS.unavailable}</Text>}
          {sections.map((layer) => {
            const found = results[layer.id];
            const kind = (found?.kind ?? layer.type) as ResultKind;
            const people = found?.people ?? [];
            const options = resultOptions(layer);
            return (
              <View key={layer.id} onLayout={(e) => (tops.current[layer.id] = e.nativeEvent.layout.y)}>
                <Text style={styles.heading}>{resultHeading(layer)}</Text>
                <Text style={styles.kind}>{sectionLine(layer, kind, people.length)}</Text>
                {kind === "question" ? (
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => {
                      onClose();
                      router.push({ pathname: "/show-answers/[showId]", params: { showId } });
                    }}
                    style={styles.through}
                  >
                    <Text style={styles.throughText}>{RESULTS_WORDS.readAnswers}</Text>
                    <Text style={styles.throughText}>→</Text>
                  </Pressable>
                ) : !loaded ? (
                  <View style={styles.counting}>
                    <ActivityIndicator size="small" color={palette.muted} />
                    <Text style={styles.muted}>{RESULTS_WORDS.counting}</Text>
                  </View>
                ) : people.length === 0 ? (
                  <Text style={styles.muted}>{emptyResult(kind)}</Text>
                ) : (
                  people.map((p) => {
                    const name = p.displayName || p.username || "Someone";
                    const value = resultValue(kind, p, options);
                    return (
                      <View key={p.id} style={styles.person}>
                        <Avatar name={name} hue={p.hue} size={38} src={p.avatarUrl} />
                        <View style={styles.personText}>
                          <Text style={styles.name} numberOfLines={1}>
                            {name}
                          </Text>
                          {p.at && <Text style={styles.muted}>{timeAgoShort(p.at)}</Text>}
                        </View>
                        {!!value && <Text style={styles.value}>{value}</Text>}
                      </View>
                    );
                  })
                )}
              </View>
            );
          })}
        </ScrollView>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 520 },
  body: { gap: 24, paddingHorizontal: 16, paddingBottom: 16 },
  unavailable: { borderRadius: 12, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 10, color: palette.muted, fontSize: 12, fontFamily: family.normal },
  heading: { color: palette.foreground, fontSize: 15, fontFamily: family.bold },
  kind: { paddingBottom: 10, paddingTop: 2, color: palette.faint, fontSize: 12, fontFamily: family.normal },
  through: { flexDirection: "row", justifyContent: "space-between", borderRadius: 12, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 10 },
  throughText: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  counting: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, paddingVertical: 8 },
  muted: { color: palette.muted, fontSize: 12, fontFamily: family.normal },
  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  personText: { flex: 1, minWidth: 0 },
  name: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  value: { color: palette.foreground, fontSize: 14, fontFamily: family.bold, fontVariant: ["tabular-nums"] },
});
