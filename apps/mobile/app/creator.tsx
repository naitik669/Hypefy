import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import {
  BarChart3,
  ChevronRight,
  Eye,
  Film,
  LayoutGrid,
  Share2,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { formatCount } from "@hypefy/core/format";
import { itemTitle, viewsPerPerson, type ItemKind } from "@hypefy/core/creator-insights";
import {
  CONTENT_SORTS,
  CREATOR_TABS,
  SHARE_DESTINATIONS,
  interactionRate,
  num,
  readTab,
  sortItems,
  watchTime,
  type CreatorTab,
  type ItemRow,
  type SortKey,
} from "@hypefy/core/creator-content";
import { bestRecent, dayLabel } from "@hypefy/core/creator-overview";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { SettingsHeader } from "@/settings/Header";
import { EmptyNote } from "@/settings/controls";
import { BarChart, Donut, LineChart, Sparkline } from "@/charts/Charts";
import {
  creatorModeOn,
  followerFigures,
  gainFoot,
  loadAudience,
  loadContent,
  loadItemDetail,
  loadOverview,
  outsideLine,
  setCreatorMode,
  type AudienceData,
  type CreatorDb,
  type Overview,
  type Watch,
} from "@/creator/load";
import { destinationOf } from "@/profile/activity";
import { base, palette, family } from "@/theme";

/**
 * Creator tools — the website's /creator: the opt-in explanation and
 * switch, then Overview / Content / Audience, one tab loaded at a time and
 * named in the address (?tab=), as on the web.
 *
 * Forced by the platform, and so different here:
 *  - **An item's numbers open in a Modal sheet**, the platform's sheet, not
 *    the web's BottomSheet; its "Open post" goes to the phone's own screens.
 *  - **A refused read says so** rather than drawing zeroes
 *    (src/creator/load.ts says why).
 *  - **The tab row scrolls with the page**; the web's rides the
 *    hide-on-scroll header, which the phone's header does not do.
 */
const db = supabase as unknown as CreatorDb;

const TAB_LABELS: Record<CreatorTab, { label: string; Icon: LucideIcon }> = {
  overview: { label: "Overview", Icon: BarChart3 },
  content: { label: "Content", Icon: LayoutGrid },
  audience: { label: "Audience", Icon: Users },
};

type Gate = { kind: "loading" } | { kind: "failed" } | { kind: "off"; viewerId: string } | { kind: "on"; viewerId: string };

export default function CreatorTools() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const tab = readTab(params.tab);
  const [gate, setGate] = useState<Gate>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let next: Gate;
      try {
        const user = signedIn(await supabase.auth.getUser());
        if (!user) {
          if (!cancelled) router.replace("/");
          return;
        }
        next = { kind: (await creatorModeOn(db)) ? "on" : "off", viewerId: user.id };
      } catch {
        next = { kind: "failed" };
      }
      if (!cancelled) setGate(next);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <View style={base.screen}>
      <SettingsHeader title="Creator tools" />
      {gate.kind === "loading" ? (
        <View style={base.centre}>
          <ActivityIndicator color={palette.muted} />
        </View>
      ) : gate.kind === "failed" ? (
        <EmptyNote icon={BarChart3} title="Couldn't load creator tools" text="Check your connection and try again." />
      ) : gate.kind === "off" ? (
        <Intro viewerId={gate.viewerId} onOn={() => setGate({ kind: "on", viewerId: gate.viewerId })} />
      ) : (
        <Dashboard tab={tab} viewerId={gate.viewerId} />
      )}
    </View>
  );
}

/* ── The explanation and the switch (CreatorModeIntro) ─────────────────── */

function Intro({ viewerId, onOn }: { viewerId: string; onOn: () => void }) {
  const { bottom } = useSafeAreaInsets();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enable = async () => {
    setError(null);
    setPending(true);
    const problem = await setCreatorMode(db, viewerId, true);
    setPending(false);
    if (problem) {
      setError(problem);
      return;
    }
    onOn();
  };

  return (
    <ScrollView contentContainerStyle={[styles.intro, { paddingBottom: bottom + 40 }]}>
      <View>
        <Text style={styles.introTitle}>Creator tools</Text>
        <Text style={styles.introLead}>
          See how far your posts travel, who they reach, and how much of your Shots people actually watch.
        </Text>
      </View>
      <View style={styles.lines}>
        <IntroLine Icon={Eye} title="Reach, not just views">
          How many people saw it, and how many of them already follow you.
        </IntroLine>
        <IntroLine Icon={Film} title="How much of a Shot gets watched">
          Whether people finish it or leave at two seconds.
        </IntroLine>
        <IntroLine Icon={Share2} title="Where it went">
          Copied, sent to a chat, or out to another app.
        </IntroLine>
        <IntroLine Icon={BarChart3} title="Profile visits">
          How many people the posts sent to your profile.
        </IntroLine>
      </View>
      <View style={styles.box}>
        <Text style={styles.boxText}>
          Views go back to September. Watch time, profile visits and shares only started being recorded recently, so
          those will be thin for a few days before they mean anything.
        </Text>
        <Text style={[styles.boxText, styles.gap8]}>
          Nothing changes on your profile and nobody is told. You see counts only — never who looked.
        </Text>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        disabled={pending}
        onPress={() => void enable()}
        style={[styles.turnOn, pending && styles.dim]}
      >
        <Text style={styles.turnOnText}>{pending ? "Turning on…" : "Turn on creator tools"}</Text>
      </Pressable>
    </ScrollView>
  );
}

function IntroLine({ Icon, title, children }: { Icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <View style={styles.line}>
      <View style={styles.lineIcon}>
        <Icon size={17} color={palette.accent} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.lineTitle}>{title}</Text>
        <Text style={styles.lineText}>{children}</Text>
      </View>
    </View>
  );
}

/* ── The dashboard ─────────────────────────────────────────────────────── */

type Loaded =
  | { tab: "overview"; data: Overview }
  | { tab: "content"; data: ItemRow[] }
  | { tab: "audience"; data: AudienceData }
  | { tab: CreatorTab; failed: true };

function Dashboard({ tab, viewerId }: { tab: CreatorTab; viewerId: string }) {
  const { bottom } = useSafeAreaInsets();
  // Keyed by the tab it was read for, so switching shows the spinner
  // without clearing state inside the effect.
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let next: Loaded;
      try {
        next =
          tab === "content"
            ? { tab, data: await loadContent(db) }
            : tab === "audience"
              ? { tab, data: await loadAudience(db, viewerId) }
              : { tab: "overview", data: await loadOverview(db, viewerId) };
      } catch {
        next = { tab, failed: true };
      }
      if (!cancelled) setLoaded(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, viewerId]);

  const here = loaded && loaded.tab === tab ? loaded : null;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: bottom + 40 }}>
      <View style={styles.bar}>
        <View style={styles.track}>
          {CREATOR_TABS.map((id) => {
            const { label, Icon } = TAB_LABELS[id];
            const on = id === tab;
            return (
              <Pressable
                key={id}
                accessibilityRole="link"
                accessibilityState={{ selected: on }}
                onPress={() => router.setParams({ tab: id === "overview" ? "" : id })}
                style={[styles.tab, on && styles.tabOn]}
              >
                <Icon size={15} strokeWidth={2.2} color={on ? palette.accentInk : palette.muted} />
                <Text numberOfLines={1} style={[styles.tabText, { color: on ? palette.accentInk : palette.muted }]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {!here ? (
        <View style={styles.wait}>
          <ActivityIndicator color={palette.muted} />
        </View>
      ) : "failed" in here ? (
        <EmptyNote icon={BarChart3} title="Couldn't load your numbers" text="Check your connection and try again." />
      ) : here.tab === "overview" ? (
        <OverviewTab overview={here.data} />
      ) : here.tab === "content" ? (
        <ContentTab items={here.data} />
      ) : (
        <AudienceTab audience={here.data} />
      )}
    </ScrollView>
  );
}

function Eyebrow({ children }: { children: string }) {
  return <Text style={styles.eyebrow}>{children.toUpperCase()}</Text>;
}

function Figure({
  Icon,
  label,
  value,
  spark,
  foot,
}: {
  Icon: LucideIcon;
  label: string;
  value: number;
  spark?: number[];
  foot?: string;
}) {
  return (
    <View style={styles.figure}>
      <View style={styles.figureHead}>
        <Icon size={15} color={palette.muted} />
        <Text style={styles.figureLabel}>{label}</Text>
      </View>
      <Text style={styles.figureValue}>{formatCount(value)}</Text>
      {foot ? <Text style={styles.figureFoot}>{foot}</Text> : null}
      {spark && spark.length > 1 ? <Sparkline values={spark} /> : <View style={styles.sparkGap} />}
    </View>
  );
}

function Cover({ uri, shot, size }: { uri: string | null | undefined; shot: boolean; size: number }) {
  return (
    <View style={[styles.cover, { width: size, height: size }]}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      {shot ? (
        <View style={styles.film}>
          <Film size={9} color="#ffffff" />
        </View>
      ) : null}
    </View>
  );
}

function statLine(row: { views?: unknown; reach?: unknown; avg_completion?: unknown }): string {
  return (
    `${formatCount(num(row.views as number))} views · ${formatCount(num(row.reach as number))} people` +
    (row.avg_completion != null ? ` · ${row.avg_completion as number}% watched` : "")
  );
}

function OverviewTab({ overview }: { overview: Overview }) {
  const { totals: t, visits: v, days } = overview;
  const series = days.map((d) => ({ label: dayLabel(d.day), value: d.views ?? 0 }));
  const { now, gain } = followerFigures(days);
  const best = bestRecent(overview.items);
  return (
    <View style={styles.page}>
      <View style={styles.grid}>
        <Figure Icon={Eye} label="Views" value={t.views ?? 0} spark={days.map((d) => d.views ?? 0)} />
        <Figure Icon={Users} label="People reached" value={t.reach ?? 0} />
        <Figure Icon={UserRound} label="Profile visits" value={v.visitors ?? 0} foot="last 30 days" />
        <Figure Icon={Users} label="Followers" value={now} spark={days.map((d) => d.followers ?? 0)} foot={gainFoot(gain)} />
      </View>
      <View>
        <Eyebrow>Views per day</Eyebrow>
        <BarChart points={series} unit="views" />
        {series.length > 0 && series.every((p) => p.value === 0) ? (
          <Text style={styles.chartNote}>No views recorded in this window.</Text>
        ) : null}
      </View>
      {best ? (
        <View>
          <Eyebrow>Doing best lately</Eyebrow>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push(destinationOf(best.kind === "shot" ? "shot" : "post", best.id))}
            style={styles.card}
          >
            <Cover uri={best.cover} shot={best.kind === "shot"} size={56} />
            <View style={styles.flex}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {itemTitle(best.kind as ItemKind, best.caption)}
              </Text>
              <Text style={styles.cardSub}>{statLine(best)}</Text>
            </View>
            <ChevronRight size={17} color={palette.faint} />
          </Pressable>
        </View>
      ) : null}
      <Pressable accessibilityRole="link" onPress={() => router.push("/insights")} style={styles.fullList}>
        <Text style={styles.fullListText}>Totals and the full list</Text>
        <ChevronRight size={17} color={palette.faint} />
      </Pressable>
    </View>
  );
}

function ContentTab({ items }: { items: ItemRow[] }) {
  const [by, setBy] = useState<SortKey>(CONTENT_SORTS[0].key);
  const [open, setOpen] = useState<ItemRow | null>(null);
  const rows = useMemo(() => sortItems(items, by), [items, by]);

  if (items.length === 0) {
    return (
      <View style={styles.contentEmpty}>
        <EmptyNote icon={LayoutGrid} title="Nothing posted yet" text="Once you share a post or a Shot, how it did shows up here." />
      </View>
    );
  }

  return (
    <View style={styles.contentPage}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sorts}>
        {CONTENT_SORTS.map((s) => {
          const on = s.key === by;
          return (
            <Pressable
              key={s.key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setBy(s.key)}
              style={[styles.sort, on ? styles.sortOn : styles.sortOff]}
            >
              <Text style={[styles.sortText, { color: on ? palette.accentInk : palette.muted }]}>{s.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.list}>
        {rows.map((row) => (
          <Pressable key={`${row.kind}-${row.id}`} accessibilityRole="button" onPress={() => setOpen(row)} style={styles.rowCard}>
            <Cover uri={row.cover} shot={row.kind === "shot"} size={56} />
            <View style={styles.flex}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {itemTitle(row.kind as ItemKind, row.caption)}
              </Text>
              <Text style={styles.cardSub}>{statLine(row)}</Text>
            </View>
          </Pressable>
        ))}
      </View>
      <ItemSheet item={open} onClose={() => setOpen(null)} />
    </View>
  );
}

function AudienceTab({ audience }: { audience: AudienceData }) {
  const { days, totals, visits } = audience;
  const { now, gain } = followerFigures(days);
  const points = days.map((d) => ({ label: dayLabel(d.day), value: d.followers ?? 0 }));
  const reach = totals.reach ?? 0;
  const line = outsideLine(totals);
  const people = visits.visitors ?? 0;
  return (
    <View style={styles.page}>
      <View style={styles.grid}>
        <Figure Icon={Users} label="Followers" value={now} foot={gainFoot(gain) ?? "no change in 30 days"} />
        <Figure
          Icon={UserRound}
          label="Profile visits"
          value={visits.visits ?? 0}
          foot={`${formatCount(people)} ${people === 1 ? "person" : "people"}, 30 days`}
        />
      </View>
      <View>
        <Eyebrow>Followers over time</Eyebrow>
        <LineChart points={points} unit="Followers" />
      </View>
      {reach > 0 ? (
        <View>
          <Eyebrow>Who saw your work</Eyebrow>
          <Donut
            centreLabel={formatCount(reach)}
            data={[
              { label: "Already follow you", value: totals.reach_following ?? 0, color: palette.accent },
              { label: "New to you", value: totals.reach_new ?? 0, color: palette.hype },
            ]}
          />
          {line ? <Text style={styles.outside}>{line}</Text> : null}
        </View>
      ) : (
        <Text style={styles.chartNote}>Nobody has seen your posts yet, so there is no audience to split.</Text>
      )}
    </View>
  );
}

/* ── One item's numbers (ItemDetailSheet) ──────────────────────────────── */

function ItemSheet({ item, onClose }: { item: ItemRow | null; onClose: () => void }) {
  const { bottom } = useSafeAreaInsets();
  const [loaded, setLoaded] = useState<{ id: string; shares: Record<string, number>; watch: Watch | null } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    let active = true;
    void loadItemDetail(db, item.kind, item.id).then(
      (got) => {
        if (active) setLoaded({ id: item.id, ...got });
      },
      () => {
        if (active) setFailed(item.id);
      },
    );
    return () => {
      active = false;
    };
  }, [item]);

  if (!item) return null;
  const ready = loaded && loaded.id === item.id ? loaded : null;
  const broke = failed === item.id;
  const views = num(item.views);
  const reach = num(item.reach);
  const rate = interactionRate(item);
  const shares = ready?.shares ?? {};
  const watch = ready?.watch ?? null;
  const sharedTotal = Object.values(shares).reduce((a, b) => a + num(b), 0);
  const waiting = broke ? (
    <Text style={styles.sheetNote}>Couldn&apos;t work this out. Try again.</Text>
  ) : (
    <View style={styles.waiting}>
      <ActivityIndicator size="small" color={palette.faint} />
      <Text style={styles.sheetNote}>Working it out…</Text>
    </View>
  );

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.sheetRoot}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.panel, { paddingBottom: bottom + 12 }]}>
          <View style={styles.grip} />
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>How it did</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={onClose} style={styles.x}>
              <X size={20} color={palette.muted} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.sheetBody}>
            <Pressable
              accessibilityRole="link"
              onPress={() => {
                onClose();
                router.push(destinationOf(item.kind === "shot" ? "shot" : "post", item.id));
              }}
              style={styles.card}
            >
              <Cover uri={item.cover} shot={false} size={48} />
              <View style={styles.flex}>
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {itemTitle(item.kind as ItemKind, item.caption)}
                </Text>
                <Text style={styles.cardSub}>Open {item.kind === "shot" ? "Shot" : "post"}</Text>
              </View>
              <ChevronRight size={17} color={palette.faint} />
            </Pressable>
            <Group title="Who saw it">
              <Row label="Views" value={formatCount(views)} />
              <Row label="People" value={formatCount(reach)} />
              <Row label="Came back" value={viewsPerPerson(views, reach)} />
            </Group>
            <Group title="What they did">
              <Row label="Hype" value={formatCount(num(item.hypes))} />
              <Row label="Comments" value={formatCount(num(item.comments))} />
              <Row label="Saves" value={formatCount(num(item.saves))} />
              <Row
                label="Per 100 people"
                value={rate == null ? "—" : `${rate}`}
                foot={rate == null ? "nobody has seen it yet" : undefined}
              />
            </Group>
            {item.kind === "shot" ? (
              <Group title="How much they watched">
                {!ready ? (
                  waiting
                ) : (
                  <>
                    <Row
                      label="Watched on average"
                      value={
                        item.avg_completion == null && !watch?.avg_completion
                          ? "—"
                          : `${watch?.avg_completion ?? item.avg_completion}%`
                      }
                    />
                    <Row label="Watched to the end" value={formatCount(num(watch?.finished))} />
                    <Row label="Replays" value={formatCount(num(watch?.replays))} />
                    <Row label="Time spent" value={watchTime(num(watch?.total_watch_ms))} />
                  </>
                )}
              </Group>
            ) : null}
            <Group title="Where it went">
              {!ready ? (
                waiting
              ) : sharedTotal === 0 ? (
                <Text style={styles.sheetNote}>Not shared anywhere yet.</Text>
              ) : (
                SHARE_DESTINATIONS.filter((d) => num(shares[d.key]) > 0).map((d) => (
                  <Row key={d.key} label={d.label} value={formatCount(num(shares[d.key]))} />
                ))
              )}
            </Group>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View>
      <Text style={styles.groupTitle}>{title.toUpperCase()}</Text>
      <View style={styles.groupBox}>{children}</View>
    </View>
  );
}

function Row({ label, value, foot }: { label: string; value: string; foot?: string }) {
  return (
    <View style={styles.dRow}>
      <View style={styles.flex}>
        <Text style={styles.dLabel}>{label}</Text>
        {foot ? <Text style={styles.dFoot}>{foot}</Text> : null}
      </View>
      <Text style={styles.dValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fullList: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, paddingHorizontal: 16, paddingVertical: 14 },
  fullListText: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  flex: { flex: 1, minWidth: 0 },
  dim: { opacity: 0.6 },
  gap8: { marginTop: 8 },
  // px-5 pb-10 pt-6 gap-5
  intro: { paddingHorizontal: 20, paddingTop: 24, gap: 20 },
  introTitle: { color: palette.foreground, fontFamily: family.black, fontSize: 20, letterSpacing: -0.4 },
  introLead: { marginTop: 6, color: palette.muted, fontFamily: family.normal, fontSize: 14, lineHeight: 20 },
  lines: { gap: 12 },
  line: { flexDirection: "row", gap: 12 },
  lineIcon: {
    marginTop: 2,
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.elevated,
  },
  lineTitle: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  lineText: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  box: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, paddingHorizontal: 16, paddingVertical: 12 },
  boxText: { color: palette.muted, fontFamily: family.normal, fontSize: 12, lineHeight: 19.5 },
  error: { color: palette.danger, fontFamily: family.normal, fontSize: 12 },
  turnOn: { height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  turnOnText: { color: palette.accentInk, fontFamily: family.black, fontSize: 14 },
  // chrome-bar border-b border/60 px-4 pb-2.5 pt-2
  bar: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.6)",
    backgroundColor: "rgba(10, 10, 10, 0.96)",
  },
  track: { flexDirection: "row", gap: 4, borderRadius: 999, backgroundColor: palette.surface, padding: 4 },
  tab: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  tabOn: { backgroundColor: palette.accent },
  tabText: { flexShrink: 1, fontFamily: family.bold, fontSize: 12 },
  wait: { paddingTop: 48, alignItems: "center" },
  // flex-col gap-6 px-4 pb-10 pt-3
  page: { paddingHorizontal: 16, paddingTop: 12, gap: 24 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  // rounded-2xl border bg-surface px-4 pb-2 pt-3
  figure: {
    flexBasis: "47%",
    flexGrow: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  figureHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  figureLabel: { color: palette.muted, fontFamily: family.semibold, fontSize: 12 },
  figureValue: { marginTop: 2, color: palette.foreground, fontFamily: family.black, fontSize: 24, fontVariant: ["tabular-nums"] },
  figureFoot: { color: palette.faint, fontFamily: family.normal, fontSize: 11 },
  sparkGap: { height: 28 },
  // px-1 pb-2 text-xs bold uppercase tracking-widest text-faint
  eyebrow: { paddingHorizontal: 4, paddingBottom: 8, color: palette.faint, fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2 },
  chartNote: { paddingHorizontal: 4, paddingTop: 4, color: palette.faint, fontFamily: family.normal, fontSize: 11 },
  outside: { paddingHorizontal: 4, paddingTop: 8, color: palette.muted, fontFamily: family.normal, fontSize: 12, lineHeight: 16 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    padding: 12,
  },
  cover: { overflow: "hidden", borderRadius: 12, backgroundColor: palette.elevated },
  film: { position: "absolute", right: 2, bottom: 2, borderRadius: 4, backgroundColor: "rgba(0,0,0,0.6)", padding: 2 },
  cardTitle: { color: palette.foreground, fontFamily: family.semibold, fontSize: 14 },
  cardSub: { color: palette.muted, fontFamily: family.normal, fontSize: 12, fontVariant: ["tabular-nums"] },
  contentEmpty: { paddingHorizontal: 16, paddingTop: 32 },
  // flex-col gap-3 px-4 pb-10 pt-3
  contentPage: { paddingTop: 12, gap: 12 },
  sorts: { paddingHorizontal: 16, gap: 6 },
  sort: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  sortOn: { borderColor: palette.accent, backgroundColor: palette.accent },
  sortOff: { borderColor: palette.border, backgroundColor: palette.surface },
  sortText: { fontFamily: family.bold, fontSize: 12 },
  list: { paddingHorizontal: 16, gap: 8 },
  rowCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    padding: 10,
  },
  sheetRoot: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0, 0, 0, 0.6)" },
  panel: {
    maxHeight: "88%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  grip: { alignSelf: "center", marginBottom: 12, height: 6, width: 40, borderRadius: 3, backgroundColor: palette.border },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 8 },
  sheetTitle: { color: palette.foreground, fontFamily: family.bold, fontSize: 16 },
  x: { height: 32, width: 32, alignItems: "center", justifyContent: "center" },
  sheetBody: { gap: 20, paddingBottom: 8 },
  groupTitle: { paddingHorizontal: 4, paddingBottom: 6, color: palette.faint, fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2 },
  groupBox: { borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, paddingHorizontal: 12 },
  dRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.6)",
  },
  dLabel: { color: palette.muted, fontFamily: family.normal, fontSize: 14 },
  dFoot: { color: palette.faint, fontFamily: family.normal, fontSize: 11 },
  dValue: { color: palette.foreground, fontFamily: family.bold, fontSize: 14, fontVariant: ["tabular-nums"] },
  waiting: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12 },
  sheetNote: { paddingVertical: 6, color: palette.faint, fontFamily: family.normal, fontSize: 12 },
});
