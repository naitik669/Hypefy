import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { CheckCheck, ChevronLeft, Flag, ShieldAlert, ShieldCheck, Sparkles, Trophy } from "lucide-react-native";
import { timeAgoShort } from "@hypefy/core/time";
import {
  actorSummary,
  groupNotifs,
  hasNoActor,
  shownNotifs,
  type NotifActor,
  type NotifGroup,
} from "@hypefy/core/notif-group";
import { needsYou, sectionOf, type ActivityPrefs } from "@hypefy/core/activity-prefs";
import { parsePrivateProfile } from "@hypefy/core/profile";
import { followRowActors, lookupFollowStates, mergeFollowStates, type FollowStates } from "@hypefy/core/activity-follow";
import { followAction, followLabel, optimisticFollow, settleFollow, type FollowState } from "@hypefy/core/follow";
import { supabase } from "@/supabase";
import { siteOrigin } from "@/site";
import { signedIn } from "@/auth/who";
import { loadNotifs, markRead, PAGE, readAll, resolveRequest, type NotifRow } from "@/notifications/load";
import { setFollow } from "@/profile/load";
import { elsewhere, mobileRoute, phoneBody, webPage } from "@/notifications/route";
import { PushNudge } from "@/notifications/PushNudge";
import { WelcomeRow } from "@/notifications/WelcomeRow";
import { Avatar } from "@/avatar";
import { usePullToRefresh } from "@/ui/PullToRefresh";
import { base, palette, type, family, radius } from "@/theme";

/**
 * Activity.
 *
 * **Reading is scoped to what was loaded**, which is the website's own
 * correction: it used to call mark_notifications_read() on open, clearing
 * every notification on the account including the hundreds never fetched or
 * rendered. The badge clears for what is on screen; "Read all" is the
 * deliberate way to clear the rest, and says so.
 *
 * **A row whose destination this app lacks is not tappable, and says where
 * the thing is.** Three of core's fifteen places exist here. The web's own
 * comment on this logic is about rows that looked tappable and did nothing,
 * three times over; a `null` route makes that a decision rather than a
 * silence. See src/notifications/route.ts.
 *
 * Drawn as the web's page (src/app/(app)/notifications/page.tsx), 14 Dec:
 * its PageHeader with "Read all", "Needs you" on its own card, the section
 * labels, the rows (unread tint and lime edge, the dot, the cluster, the
 * badge tiles), Approve/Deny under a follow request, Follow back on a
 * follow row, older pages as you scroll, its skeleton and its empty scene.
 *
 * What the website has here and this does not, and why:
 *  - the Tune sheet and the Follow requests link: neither screen is ported
 *    (the Tune switches are obeyed, not offered — a sheet that cannot save
 *    is worse than none);
 *  - swipe to clear or mute: the row gesture is not ported yet;
 *  - the Spotlight question; new rows arriving live (pull to refresh);
 *  - the empty scene's drawing, which is a web animation: its words and
 *    button are here.
 */
type Group = NotifGroup<NotifActor>;

export default function Notifications() {
  const insets = useSafeAreaInsets();
  const [notifs, setNotifs] = useState<NotifRow[] | null>(null);
  const [prefs, setPrefs] = useState<ActivityPrefs>({});
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  /** Where I stand with each follow row's actor, looked up NOW. Missing
   *  means not known yet, and the row draws no button rather than a guess. */
  const [followStates, setFollowStates] = useState<FollowStates>({});

  const fetchAll = useCallback(async () => {
    try {
      const user = signedIn(await supabase.auth.getUser());
      if (!user) return { kind: "signed-out" as const };
      const [list, me] = await Promise.all([
        loadNotifs(supabase as never, user.id),
        supabase.rpc("my_private_profile"),
      ]);
      return {
        kind: "ok" as const,
        userId: user.id,
        list,
        prefs: (parsePrivateProfile(me.data)?.notifPrefs ?? {}) as ActivityPrefs,
      };
    } catch (e) {
      return {
        kind: "failed" as const,
        message: e instanceof Error ? e.message : "Could not load your activity.",
      };
    }
  }, []);

  /** One lookup per batch of rows — the first page and every older one. */
  const lookFollows = useCallback(async (list: NotifRow[], myId: string) => {
    const ids = followRowActors(list);
    if (ids.length === 0) return;
    const found = await lookupFollowStates(supabase as never, myId, ids);
    setFollowStates((prev) => mergeFollowStates(prev, found));
  }, []);

  const apply = useCallback(
    (result: Awaited<ReturnType<typeof fetchAll>>) => {
      if (result.kind === "signed-out") {
        router.replace("/");
        return;
      }
      if (result.kind === "failed") {
        setError(result.message);
        return;
      }
      setError(null);
      setMe(result.userId);
      setPrefs(result.prefs);
      setNotifs(result.list);
      setHasMore(result.list.length === PAGE);
      void lookFollows(result.list, result.userId);
      // Only what arrived. Marking more than was rendered is how the website
      // silently cleared notifications nobody had seen.
      const unread = result.list.filter((n) => !n.is_read).map((n) => n.id);
      void markRead(supabase as never, unread);
    },
    [lookFollows],
  );

  const reload = useCallback(async () => {
    apply(await fetchAll());
  }, [fetchAll, apply]);
  // The web's pull to refresh, not Android's spinner (ui/PullToRefresh).
  const pull = usePullToRefresh(reload);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await fetchAll();
      if (!cancelled) apply(result);
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchAll, apply]);

  /** The web's infinite scroll: the fifty older than the oldest shown. */
  const loadOlder = useCallback(async () => {
    if (!hasMore || loadingMore || !me || !notifs?.length) return;
    setLoadingMore(true);
    try {
      const older = await loadNotifs(supabase as never, me, notifs[notifs.length - 1].created_at);
      setNotifs((prev) => [...(prev ?? []), ...older]);
      setHasMore(older.length === PAGE);
      void lookFollows(older, me);
      // These are on screen now too, so they are read now — and no sooner.
      void markRead(supabase as never, older.filter((n) => !n.is_read).map((n) => n.id));
    } catch {
      setNote("Couldn't load older activity.");
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore, me, notifs, lookFollows]);

  const visible = useMemo(() => shownNotifs(notifs ?? [], prefs), [notifs, prefs]);
  const groups = useMemo(() => groupNotifs<NotifRow, NotifActor>(visible), [visible]);
  // What needs an answer first, then the rest by when it happened — the
  // website's order.
  const needs = useMemo(() => groups.filter((g) => needsYou(g.type, g.isRead)), [groups]);
  const rest = useMemo(() => groups.filter((g) => !needsYou(g.type, g.isRead)), [groups]);

  const rows = useMemo(() => {
    const out: Item[] = [];
    if (needs.length > 0) {
      out.push({ sort: "head", label: "Needs you" });
      needs.forEach((g, i) =>
        out.push({ sort: "row", group: g, card: i === 0 ? (needs.length === 1 ? "only" : "first") : i === needs.length - 1 ? "last" : "mid" }),
      );
    }
    for (const section of ["today", "week", "earlier"] as const) {
      const inSection = rest.filter((g) => sectionOf(g.latestAt) === section);
      if (inSection.length === 0) continue;
      out.push({
        sort: "head",
        label: section === "today" ? "Today" : section === "week" ? "This week" : "Earlier",
      });
      for (const g of inSection) out.push({ sort: "row", group: g, card: null });
    }
    return out;
  }, [needs, rest]);

  const clearEverything = useCallback(async () => {
    setNote(null);
    const before = notifs;
    setNotifs((prev) => prev?.map((n) => (n.is_read ? n : { ...n, is_read: true })) ?? prev);
    const result = await readAll(supabase as never);
    if ("error" in result) {
      // Put it back: a badge that cleared on a failed write disagrees with
      // the next refresh and with the bell.
      setNotifs(before);
      setNote("Couldn't mark everything read.");
    }
  }, [notifs]);

  /** Approve or deny from the row; the RPC removes the notification itself. */
  const answerRequest = useCallback(
    async (g: Group, approve: boolean) => {
      if (!g.actorId) return;
      setNote(null);
      const prior = notifs;
      setNotifs((prev) => prev?.filter((n) => !g.ids.includes(n.id)) ?? prev);
      const result = await resolveRequest(supabase as never, g.actorId, approve);
      if ("error" in result) {
        // Was silent on the web once: the row vanished, the request stayed.
        setNotifs(prior);
        setNote(result.error);
      }
    },
    [notifs],
  );

  /** Follow back, as the web's inline FollowButton: optimistic, then settled. */
  const toggleFollow = useCallback(
    async (id: string) => {
      const prev: FollowState = followStates[id] ?? "none";
      setNote(null);
      setFollowStates((s) => ({ ...s, [id]: optimisticFollow(prev) }));
      const rpc = followAction(prev);
      const result = await setFollow(supabase as never, rpc, id);
      if ("error" in result) {
        setFollowStates((s) => ({ ...s, [id]: prev }));
        setNote(rpc === "follow_user" ? "Couldn't follow. Try again." : "Couldn't update that. Try again.");
        return;
      }
      if (rpc === "follow_user") setFollowStates((s) => ({ ...s, [id]: settleFollow(result.raw) }));
    },
    [followStates],
  );

  const anyUnread = groups.some((g) => !g.isRead);

  return (
    <View style={base.screen}>
      {/* The web's PageHeader: back, the title, and Read all on the right. */}
      <View style={[styles.bar, { paddingTop: insets.top, height: 56 + insets.top }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/home"))}
          style={styles.back}
        >
          <ChevronLeft size={24} color={palette.foreground} />
        </Pressable>
        <Text style={styles.heading} accessibilityRole="header" numberOfLines={1}>
          Activity
        </Text>
        {anyUnread && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mark everything read"
            onPress={() => void clearEverything()}
            style={styles.readAll}
          >
            <CheckCheck size={15} color={palette.accent} />
            <Text style={styles.readAllText}>Read all</Text>
          </Pressable>
        )}
      </View>

      {note && <Text style={styles.note}>{note}</Text>}

      {error ? (
        <View style={base.centre}>
          <Text style={base.title}>Could not load your activity</Text>
          <Text style={[base.body, styles.gap]}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            style={styles.retry}
            onPress={() => void reload()}
          >
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : !notifs ? (
        // Shimmer rows shaped like real notifications, as the web's skeleton.
        <View style={styles.skeleton}>
          {Array.from({ length: 7 }).map((_, i) => (
            <View key={i} style={styles.skelRow}>
              <View style={styles.skelFace} />
              <View style={styles.skelLines}>
                <View style={[styles.skelLine, { width: `${55 + (i % 3) * 12}%` }]} />
                <View style={styles.skelShort} />
              </View>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.pullBox} {...pull.panHandlers}>
        {pull.indicator}
        <FlatList
          data={rows}
          onScroll={pull.track}
          scrollEventThrottle={16}
          overScrollMode="never"
          keyExtractor={(r) => (r.sort === "head" ? `head-${r.label}` : r.group.key)}
          renderItem={({ item }) =>
            item.sort === "head" ? (
              <Text style={styles.section}>{item.label.toUpperCase()}</Text>
            ) : (
              <Row
                group={item.group}
                card={item.card}
                followState={item.group.actorId ? followStates[item.group.actorId] : undefined}
                onFollow={() => item.group.actorId && void toggleFollow(item.group.actorId)}
                onResolve={(approve) => void answerRequest(item.group, approve)}
              />
            )
          }
          contentContainerStyle={[styles.list, { paddingBottom: 16 + insets.bottom }]}
          // Asked here because this is who wants it, which is the
          // website's reasoning in PushNudge's own comment.
          ListHeaderComponent={
            <>
              <PushNudge />
              <WelcomeRow />
            </>
          }
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.more}>
                <ActivityIndicator size="small" color={palette.faint} />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            // The web's EmptyScene: its words and its button. The drawing is
            // a web animation and is not ported.
            <View style={styles.empty}>
              <Text style={styles.emptyHead}>Hello? …hello?</Text>
              <Text style={styles.emptyText}>Post something to get hypes.</Text>
              <Pressable accessibilityRole="button" onPress={() => router.push("/create/post")} style={styles.cta}>
                <Text style={styles.ctaText}>Make a post</Text>
              </Pressable>
            </View>
          }
        />
        </View>
      )}
    </View>
  );
}

type Card = "only" | "first" | "mid" | "last" | null;
type Item = { sort: "head"; label: string } | { sort: "row"; group: Group; card: Card };

function Row({
  group: g,
  card,
  followState,
  onFollow,
  onResolve,
}: {
  group: Group;
  /** Where this row sits on the "Needs you" card, or null on the page. */
  card: Card;
  followState?: FollowState;
  onFollow: () => void;
  onResolve: (approve: boolean) => void;
}) {
  const route = mobileRoute(g.target);
  const onWeb = elsewhere(g.target);
  const page = webPage(g.target);
  const words = phoneBody(g.type, g.body);
  const name = actorSummary(g);
  const noActor = hasNoActor(g.type);
  const cluster = g.actors.length > 1;
  const isFollowType = g.type === "follow" || g.type === "follow_accepted";
  const ground = card ? styles.onCard : styles.onPage;

  const inner = (
    <>
      {!g.isRead && <View style={styles.edge} />}
      <View style={styles.face}>
        {g.type === "trial_reminder" ? (
          <View style={styles.badgeTile}>
            <Sparkles size={22} color={palette.accent} />
          </View>
        ) : g.type === "milestone" ? (
          <View style={styles.badgeTile}>
            <Trophy size={21} color={palette.accent} />
          </View>
        ) : g.type === "report_received" ? (
          // No actor on purpose: the reporter is not named on this row.
          <View style={styles.badgeTile}>
            <Flag size={21} color={palette.accent} />
          </View>
        ) : g.type === "content_removed" || g.type === "content_restored" ? (
          // No actor: Hypefy decided, and the moderator is not named.
          <View style={g.type === "content_removed" ? styles.alertTile : styles.badgeTile}>
            {g.type === "content_removed" ? (
              <ShieldAlert size={22} color={palette.danger} />
            ) : (
              <ShieldCheck size={22} color={palette.accent} />
            )}
          </View>
        ) : g.type === "security_alert" ? (
          // Nobody did this to you; it happened to your account. A face here
          // is a stranger's initial beside "New sign-in", which reads as an
          // accusation of the wrong person.
          <View style={styles.alertTile}>
            <ShieldAlert size={22} color={palette.danger} />
          </View>
        ) : cluster ? (
          <View style={styles.stack}>
            {g.actors.slice(0, 3).map((a, i) => (
              <View
                key={i}
                style={[
                  styles.stacked,
                  // ring-2 ring-background: drawn outside the face, so the
                  // box grows by 2 on each side and shifts back by 2.
                  i === 0 ? styles.stackLead : i === 1 ? styles.stackTwo : styles.stackThree,
                ]}
              >
                <Avatar
                  name={a.display_name ?? a.username ?? "?"}
                  hue={a.avatar_hue ?? 280}
                  size={i === 0 ? 34 : 22}
                  src={a.avatar_url}
                />
              </View>
            ))}
          </View>
        ) : (
          <Avatar name={name} hue={g.actors[0]?.avatar_hue ?? 280} size={44} src={g.actors[0]?.avatar_url} />
        )}
        {!g.isRead && <View style={styles.dot} />}
      </View>

      <View style={styles.text}>
        <Text style={styles.body}>
          {!noActor && <Text style={styles.who}>{name} </Text>}
          <Text style={noActor ? styles.who : styles.what}>{words}</Text>
          <Text style={styles.when}> {timeAgoShort(g.latestAt)}</Text>
        </Text>
        {onWeb && (
          // Said, not hidden: this row is about something real, and the one
          // useful thing to know is that it is on the website.
          <Text style={styles.onWeb}>Open this on the web</Text>
        )}
      </View>

      {/* Follow back without leaving the list, only where there is nothing
          else to open, and only once where I stand is known. */}
      {isFollowType && g.actorId && !g.thumb && followState && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={followLabel(followState)}
          onPress={onFollow}
          style={[styles.follow, followState === "none" ? styles.followFilled : styles.followHollow]}
        >
          <Text style={[styles.followText, followState === "none" ? null : styles.followTextHollow]}>
            {followLabel(followState)}
          </Text>
        </Pressable>
      )}

      {g.thumb && <Image source={{ uri: g.thumb.url }} style={styles.thumb} accessibilityIgnoresInvertColors />}
    </>
  );

  const shape = [
    styles.row,
    ground,
    !g.isRead && styles.unread,
    card === "only" || card === "first" ? styles.cardTop : null,
    (card === "only" || card === "last") && g.type !== "follow_request" ? styles.cardBottom : null,
  ];

  const main = !route && !page ? (
    // Not a Pressable at all. A disabled button still reports itself as a
    // button to a screen reader and still flashes under a finger.
    <View style={[styles.row, ...shape.slice(1)]}>{inner}</View>
  ) : (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${noActor ? "" : `${name} `}${words ?? ""}`.trim()}
      onPress={() => (page ? void Linking.openURL(`${siteOrigin()}${page}`) : router.push(route as never))}
      style={({ pressed }) => [...shape, pressed && styles.pressed]}
    >
      {inner}
    </Pressable>
  );

  return (
    <View style={card ? styles.cardWrap : null}>
      {main}
      {g.type === "follow_request" && (
        <View style={[styles.requestRow, ground, card === "only" || card === "last" ? styles.cardBottom : null]}>
          <Pressable accessibilityRole="button" onPress={() => onResolve(true)} style={styles.approve}>
            <Text style={styles.approveText}>Approve</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => onResolve(false)} style={styles.deny}>
            <Text style={styles.denyText}>Deny</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pullBox: { flex: 1 },
  // PageHeader: h-14, chrome-bar background, border/60 hairline below.
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: "rgba(10, 10, 10, 0.96)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.6)",
  },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  heading: { flex: 1, paddingHorizontal: 4, color: palette.foreground, fontFamily: family.extrabold, fontSize: 17, letterSpacing: -0.425 },
  // rounded-pill px-3 py-1.5 text-xs font-bold text-accent, gap-1.5
  readAll: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  readAllText: { color: palette.accent, fontFamily: family.bold, fontSize: type.xs },

  // pb-4 pt-1
  list: { paddingTop: 4 },
  // px-4 pb-1 pt-3 text-[11px] font-bold uppercase tracking-widest text-faint
  section: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    color: palette.faint,
    fontFamily: family.bold,
    fontSize: 11,
    letterSpacing: 1.1,
  },

  // The "Needs you" card: mx-3 rounded-[18px] bg-surface, overflow hidden.
  cardWrap: { marginHorizontal: 12, overflow: "hidden" },
  cardTop: { borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  cardBottom: { borderBottomLeftRadius: 18, borderBottomRightRadius: 18 },
  onCard: { backgroundColor: palette.surface },
  onPage: { backgroundColor: palette.background },

  // flex items-center gap-3 py-3 pl-4 pr-4
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    overflow: "hidden",
  },
  // bg-accent/[0.04] over the ground, and a 3px lime edge inset-y-1 rounded-r.
  unread: { backgroundColor: "rgba(163, 230, 53, 0.04)" },
  edge: { position: "absolute", left: 0, top: 4, bottom: 4, width: 3, borderTopRightRadius: 999, borderBottomRightRadius: 999, backgroundColor: palette.accent },
  pressed: { opacity: 0.7 },

  face: { width: 44, height: 44 },
  stack: { width: 44, height: 44 },
  stacked: { position: "absolute", borderRadius: 999, borderWidth: 2, borderColor: palette.background },
  stackLead: { left: -2, top: -2, zIndex: 1 },
  stackTwo: { right: -2, bottom: -2, zIndex: 2 },
  stackThree: { left: -2, bottom: -2, zIndex: 2 },
  // h-11 w-11 rounded-[14px] bg-accent/15
  badgeTile: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(163, 230, 53, 0.15)",
  },
  alertTile: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 69, 69, 0.15)",
  },
  // h-2.5 w-2.5 at -right-0.5 -top-0.5 with ring-2 ring-background: 14px box.
  dot: {
    position: "absolute",
    right: -4,
    top: -4,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: palette.background,
    backgroundColor: palette.accent,
  },

  text: { flex: 1, minWidth: 0 },
  // text-sm leading-snug
  body: { fontFamily: family.normal, fontSize: type.sm, lineHeight: 19 },
  who: { color: palette.foreground, fontFamily: family.semibold },
  what: { color: palette.muted },
  when: { color: palette.faint, fontSize: type.xs },
  onWeb: {
    marginTop: 3,
    color: palette.faint,
    fontFamily: family.normal,
    fontSize: type.tiny,
  },

  // FollowButton inline: h-8 rounded-[10px] px-4 text-xs font-bold.
  follow: { height: 32, borderRadius: 10, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  followFilled: { backgroundColor: palette.elevated, borderColor: "rgba(255, 255, 255, 0.14)" },
  followHollow: { backgroundColor: "transparent", borderColor: palette.border },
  followText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.xs },
  followTextHollow: { color: palette.muted },

  // h-11 w-11 rounded-lg
  thumb: { width: 44, height: 44, borderRadius: 8, backgroundColor: palette.surface },

  // flex gap-2 px-4 pb-3 pl-[68px]
  requestRow: { flexDirection: "row", gap: 8, paddingLeft: 68, paddingRight: 16, paddingBottom: 12 },
  approve: { flex: 1, height: 36, borderRadius: 12, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  approveText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  deny: { flex: 1, height: 36, borderRadius: 12, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  denyText: { color: palette.muted, fontFamily: family.semibold, fontSize: type.sm },

  more: { paddingVertical: 8, alignItems: "center" },

  // flex flex-col gap-1 px-4 pt-1; rows gap-3 py-2.5
  skeleton: { gap: 4, paddingHorizontal: 16, paddingTop: 4 },
  skelRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  skelFace: { width: 44, height: 44, borderRadius: 13, backgroundColor: palette.surface },
  skelLines: { flex: 1, minWidth: 0, gap: 6 },
  skelLine: { height: 12, borderRadius: 4, backgroundColor: palette.surface },
  skelShort: { width: 64, height: 10, borderRadius: 4, backgroundColor: palette.surface },

  // EmptyScene: centred column, gap 10; head 21 extrabold; sub 13 muted.
  empty: { paddingTop: 80, paddingHorizontal: 24, alignItems: "center", gap: 10 },
  emptyHead: { marginTop: 6, color: palette.foreground, fontFamily: family.extrabold, fontSize: 21, letterSpacing: -0.42, textAlign: "center" },
  emptyText: { maxWidth: 240, color: palette.muted, fontFamily: family.normal, fontSize: 13, lineHeight: 17, textAlign: "center" },
  // ctaClass: rounded-[14px] bg-accent px-5 py-2.5 text-sm font-extrabold
  cta: { marginTop: 6, borderRadius: 14, backgroundColor: palette.accent, paddingHorizontal: 20, paddingVertical: 10 },
  ctaText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: type.sm },

  note: {
    paddingHorizontal: 16,
    paddingTop: 10,
    color: palette.danger,
    fontFamily: family.normal,
    fontSize: type.xs,
  },
  gap: { marginTop: 10 },
  retry: {
    marginTop: 24,
    backgroundColor: palette.accent,
    borderRadius: radius.pill,
    paddingHorizontal: 22,
    minHeight: 44,
    minWidth: 120,
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
});
