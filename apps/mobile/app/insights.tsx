import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Bookmark, Eye, UserRound, Users, Zap } from "lucide-react-native";
import Svg, { Rect } from "react-native-svg";
import { formatCount } from "@hypefy/core/format";
import { itemTitle, viewsPerPerson, type ItemKind } from "@hypefy/core/creator-insights";
import { CommentIcon, HypeIcon } from "@/glyphs";
import { followerDeltaLine, loadInsights, reachSplit, type CreatorDb, type Insights, type SeriesPoint } from "@/creator/load";
import { destinationOf } from "@/profile/activity";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote, SectionLabel } from "@/settings/controls";
import { supabase } from "@/supabase";
import { base, family, palette } from "@/theme";

/**
 * Insights — the web's /profile/insights: totals, who saw it, thirty days
 * of engagement, and every post and Shot with its numbers. At /insights,
 * not /profile/insights: /profile is a tab file here, and a route cannot
 * sit under a file in expo-router (a forced difference).
 */
const db = supabase as unknown as CreatorDb;

export default function InsightsScreen() {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<Insights | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      const me = (await supabase.auth.getUser()).data.user?.id;
      if (!me) return;
      try {
        const got = await loadInsights(db, me);
        if (!dropped) setData(got);
      } catch {
        // A refused read says so rather than drawing zeroes (src/creator/load.ts).
        if (!dropped) {
          setFailed(true);
          setData(null);
        }
      }
    })();
    return () => {
      dropped = true;
    };
  }, []);

  return (
    <View style={base.screen}>
      <SettingsHeader title="Insights" />
      {data === undefined ? (
        <ActivityIndicator style={styles.spinner} color={palette.muted} />
      ) : data === null ? (
        failed ? <Text style={styles.failed}>Couldn&apos;t load your insights. Try again later.</Text> : null
      ) : data.items.length === 0 ? (
        <View style={styles.empty}>
          <EmptyNote full icon={Eye} title="No data yet" text="Post something, your reach and engagement will show up here." />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
          <View style={styles.cards}>
            <TotalCard icon={<Eye size={16} color={palette.muted} />} label="Views" value={data.totals.views} />
            <TotalCard
              icon={<Users size={16} color={palette.muted} />}
              label="People reached"
              value={data.totals.reach}
              note={viewsPerPerson(data.totals.views, data.totals.reach)}
            />
            <TotalCard icon={<HypeIcon size={16} color={palette.hype} />} label="Hypes" value={data.totals.hypes} />
            <TotalCard icon={<CommentIcon size={16} color={palette.muted} />} label="Comments" value={data.totals.comments} />
            <TotalCard icon={<Bookmark size={16} color={palette.muted} />} label="Saves" value={data.totals.saves} />
            <TotalCard
              icon={<UserRound size={16} color={palette.muted} />}
              label="Profile visits"
              value={data.visits.visitors}
              note={data.visits.visits > data.visits.visitors ? `${formatCount(data.visits.visits)} visits in 30 days` : undefined}
            />
          </View>

          {data.totals.reach > 0 && (
            <View style={styles.section}>
              <SectionLabel gap={8}>Who saw it</SectionLabel>
              <ReachSplit following={data.totals.reachFollowing} fresh={data.totals.reachNew} />
            </View>
          )}

          <View style={styles.section}>
            <SectionLabel gap={8}>Over time</SectionLabel>
            <EngagementChart series={data.series} />
            {data.followerDelta !== null && <Text style={styles.delta}>{followerDeltaLine(data.followerDelta)}</Text>}
          </View>

          <View style={styles.section}>
            <SectionLabel gap={8}>Every post and Shot</SectionLabel>
            {data.items.map((p) => (
              <Pressable
                key={`${p.kind}:${p.id}`}
                accessibilityRole="link"
                onPress={() => router.push(destinationOf(p.kind === "shot" ? "shot" : "post", p.id))}
                style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
              >
                <View style={styles.cover}>
                  {p.cover ? (
                    <Image source={{ uri: p.cover }} alt="" contentFit="cover" style={StyleSheet.absoluteFill} />
                  ) : (
                    <Text style={styles.coverText} numberOfLines={3}>
                      {p.caption ?? "Post"}
                    </Text>
                  )}
                  {p.kind === "shot" && (
                    <View style={styles.zap}>
                      <Zap size={9} color="#fff" />
                    </View>
                  )}
                </View>
                <Text style={styles.itemTitle} numberOfLines={1}>
                  {itemTitle(p.kind as ItemKind, p.caption)}
                </Text>
                <View style={styles.stats}>
                  <View style={styles.stat}>
                    <Eye size={13} color={palette.muted} />
                    <Text style={styles.statText}>{formatCount(Number(p.views ?? 0))}</Text>
                  </View>
                  <View style={styles.stat}>
                    <HypeIcon size={13} color={palette.muted} />
                    <Text style={styles.statText}>{formatCount(p.hypes ?? 0)}</Text>
                  </View>
                  {p.avg_completion !== null && p.avg_completion !== undefined && <Text style={styles.completion}>{p.avg_completion}%</Text>}
                </View>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function TotalCard({ icon, label, value, note }: { icon: React.ReactNode; label: string; value: number; note?: string }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        {icon}
        <Text style={styles.cardLabel}>{label}</Text>
      </View>
      <Text style={styles.cardValue}>{formatCount(value)}</Text>
      {note ? <Text style={styles.cardNote}>{note}</Text> : null}
    </View>
  );
}

function ReachSplit({ following, fresh }: { following: number; fresh: number }) {
  const split = reachSplit(following, fresh);
  if (!split) return null;
  const total = following + fresh;
  return (
    <View style={styles.reach}>
      <View style={styles.bar} accessibilityLabel={`${fresh} of ${total} people who saw your posts do not follow you`}>
        <View style={{ width: `${100 - split.pct}%`, backgroundColor: palette.accent }} />
        <View style={{ width: `${split.pct}%`, backgroundColor: palette.hype }} />
      </View>
      <View style={styles.legend}>
        <View style={styles.key}>
          <View style={[styles.dot, { backgroundColor: palette.accent }]} />
          <Text style={styles.keyNumber}>{formatCount(following)}</Text>
          <Text style={styles.keyText}>follow you</Text>
        </View>
        <View style={styles.key}>
          <View style={[styles.dot, { backgroundColor: palette.hype }]} />
          <Text style={styles.keyNumber}>{formatCount(fresh)}</Text>
          <Text style={styles.keyText}>{fresh === 1 ? "is new" : "are new"}</Text>
        </View>
      </View>
      <Text style={styles.reachLine}>{split.line}</Text>
    </View>
  );
}

type MetricKey = "hypes" | "comments" | "saves" | "follows";
/** The web's InsightsChart metrics and colours. */
const METRICS: { key: MetricKey; label: string; color: string }[] = [
  { key: "hypes", label: "Hypes", color: palette.hype },
  { key: "comments", label: "Comments", color: "#5ac8fa" },
  { key: "saves", label: "Saves", color: "#bf5af2" },
  { key: "follows", label: "Follows", color: palette.accent },
];

/** The web's InsightsChart: one bar per day for the chosen metric, in a stretched 100×100 box. */
function EngagementChart({ series }: { series: SeriesPoint[] }) {
  const [metric, setMetric] = useState<MetricKey>("hypes");
  const active = METRICS.find((m) => m.key === metric)!;
  const values = series.map((p) => p[metric]);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const n = series.length || 1;
  const slot = 100 / n;
  const barW = Math.max(slot * 0.55, 0.8);
  return (
    <View style={styles.chart}>
      <View style={styles.chartHead}>
        <Text style={styles.chartDays}>Last {series.length} days</Text>
        <Text style={styles.chartTotal}>
          {total} {active.label.toLowerCase()}
        </Text>
      </View>
      <Svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height={112} style={styles.chartSvg} accessibilityLabel={`${active.label} per day for the last ${series.length} days`}>
        {series.map((p, i) => {
          const v = p[metric];
          const h = (v / max) * 100;
          return <Rect key={p.day} x={i * slot + (slot - barW) / 2} y={100 - h} width={barW} height={h === 0 ? 0.6 : h} rx={0.5} fill={v === 0 ? palette.border : active.color} />;
        })}
      </Svg>
      <View style={styles.metrics}>
        {METRICS.map((m) => {
          const on = m.key === metric;
          return (
            <Pressable key={m.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setMetric(m.key)} style={[styles.metric, on && styles.metricOn]}>
              <Text style={[styles.metricText, on && styles.metricTextOn]}>{m.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: 48 },
  failed: { marginTop: 40, textAlign: "center", color: palette.muted, fontSize: 14, fontFamily: family.normal, paddingHorizontal: 32 },
  empty: { flex: 1, justifyContent: "center", paddingBottom: 80 },
  body: { paddingHorizontal: 16, paddingTop: 12 },
  cards: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  card: { width: "48.5%", borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, paddingHorizontal: 16, paddingVertical: 12 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  cardLabel: { color: palette.muted, fontSize: 12, fontFamily: family.semibold },
  cardValue: { marginTop: 4, color: palette.foreground, fontSize: 24, fontFamily: family.black, fontVariant: ["tabular-nums"] },
  cardNote: { color: palette.faint, fontSize: 11, fontFamily: family.normal },
  section: { paddingTop: 24 },
  reach: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, paddingHorizontal: 16, paddingVertical: 14 },
  bar: { height: 8, flexDirection: "row", overflow: "hidden", borderRadius: 999, backgroundColor: palette.border },
  legend: { marginTop: 10, flexDirection: "row", justifyContent: "space-between" },
  key: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  keyNumber: { color: palette.foreground, fontSize: 12, fontFamily: family.semibold, fontVariant: ["tabular-nums"] },
  keyText: { color: palette.muted, fontSize: 12, fontFamily: family.normal },
  reachLine: { marginTop: 6, color: palette.faint, fontSize: 11, fontFamily: family.normal },
  delta: { paddingHorizontal: 4, paddingTop: 8, color: palette.muted, fontSize: 12, fontFamily: family.normal },
  chart: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 16 },
  chartHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  chartDays: { color: palette.muted, fontSize: 12, fontFamily: family.semibold },
  chartTotal: { color: palette.foreground, fontSize: 14, fontFamily: family.bold, fontVariant: ["tabular-nums"] },
  chartSvg: { marginTop: 12 },
  metrics: { marginTop: 12, flexDirection: "row", gap: 6 },
  metric: { flex: 1, alignItems: "center", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 },
  metricOn: { backgroundColor: "rgba(255,255,255,0.10)" },
  metricText: { color: palette.muted, fontSize: 11, fontFamily: family.bold },
  metricTextOn: { color: palette.foreground },
  item: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 4, paddingVertical: 8 },
  itemPressed: { backgroundColor: "rgba(255,255,255,0.03)" },
  cover: { width: 48, height: 48, overflow: "hidden", borderRadius: 8, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center", padding: 4 },
  coverText: { color: palette.faint, fontSize: 8, fontFamily: family.normal },
  zap: { position: "absolute", right: 2, bottom: 2, borderRadius: 4, backgroundColor: "rgba(0,0,0,0.6)", padding: 2 },
  itemTitle: { flex: 1, minWidth: 0, color: palette.muted, fontSize: 14, fontFamily: family.normal },
  stats: { flexDirection: "row", alignItems: "center", gap: 12 },
  stat: { flexDirection: "row", alignItems: "center", gap: 4 },
  statText: { color: palette.muted, fontSize: 12, fontFamily: family.semibold, fontVariant: ["tabular-nums"] },
  completion: { color: palette.accent, fontSize: 12, fontFamily: family.semibold, fontVariant: ["tabular-nums"] },
});
