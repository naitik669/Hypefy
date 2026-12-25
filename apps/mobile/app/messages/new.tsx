import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Check, ChevronLeft, Search, Users, X } from "lucide-react-native";
import { layout } from "@hypefy/tokens";
import { supabase } from "@/supabase";
import { signedIn } from "@/auth/who";
import { Avatar } from "@/avatar";
import { loadChatCandidates, matchPeople, startChat, type Person } from "@/messages/new-chat";
import { base, palette, type, family, radius } from "@/theme";

/**
 * New message: the web's /messages/new, reached from the lime + on
 * Messages. Pick one person for a DM, or two or more (with an optional
 * name) for a group; the button at the foot says which.
 *
 * The web shows a refusal as a toast; the phone has none, so it is the
 * system alert with the same words.
 */
export default function NewMessage() {
  const insets = useSafeAreaInsets();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [groupName, setGroupName] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const user = signedIn(await supabase.auth.getUser());
        if (!user) {
          if (!cancelled) setPeople([]);
          return;
        }
        const list = await loadChatCandidates(supabase as never, user.id);
        if (!cancelled) setPeople(list);
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "Could not load people.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => matchPeople(people ?? [], q), [people, q]);
  const selectedPeople = (people ?? []).filter((p) => selected.has(p.id));
  const isGroup = selected.size >= 2;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function start() {
    if (creating || selected.size === 0) return;
    setCreating(true);
    const result = await startChat(supabase as never, [...selected], groupName);
    setCreating(false);
    if (result.ok) {
      router.replace({ pathname: "/messages/[id]", params: { id: result.id } });
      return;
    }
    Alert.alert(result.message);
  }

  return (
    <View style={base.screen}>
      {/* PageHeader: h-14 plus the notch, the back chevron, 17px title. */}
      <View style={[styles.bar, { height: layout.topBarHeight + insets.top, paddingTop: insets.top }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={styles.back}
        >
          <ChevronLeft size={24} color={palette.foreground} />
        </Pressable>
        <Text style={styles.barTitle} numberOfLines={1} accessibilityRole="header">
          New message
        </Text>
      </View>

      <FlatList
        data={people === null || loadError ? [] : filtered}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 140 + insets.bottom }}
        ListHeaderComponent={
          <View>
            <View style={styles.search}>
              <Search size={17} color={palette.faint} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Search people"
                placeholderTextColor={palette.faint}
                style={styles.searchInput}
                autoCorrect={false}
                autoCapitalize="none"
              />
            </View>
            {selectedPeople.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {selectedPeople.map((p) => (
                  <Pressable
                    key={p.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${p.display_name ?? p.username}`}
                    onPress={() => toggle(p.id)}
                    style={styles.chip}
                  >
                    <Avatar
                      name={p.display_name ?? p.username ?? "U"}
                      hue={p.avatar_hue ?? 280}
                      size={24}
                      src={p.avatar_url}
                      radius={12}
                    />
                    <Text style={styles.chipText}>{p.display_name ?? p.username}</Text>
                    <X size={12} color={palette.foreground} />
                  </Pressable>
                ))}
              </ScrollView>
            )}
            {isGroup && (
              <TextInput
                value={groupName}
                onChangeText={(t) => setGroupName(t.slice(0, 40))}
                placeholder="Group name (optional)"
                placeholderTextColor={palette.faint}
                style={styles.groupName}
              />
            )}
            <View style={{ height: 12 }} />
          </View>
        }
        renderItem={({ item: p }) => {
          const name = p.display_name ?? p.username ?? "User";
          const on = selected.has(p.id);
          return (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={name}
              onPress={() => toggle(p.id)}
              style={[styles.person, on && styles.personOn]}
            >
              <Avatar name={name} hue={p.avatar_hue ?? 280} size={46} src={p.avatar_url} />
              <View style={styles.personText}>
                <Text style={styles.personName} numberOfLines={1}>
                  {name}
                </Text>
                {p.username ? (
                  <Text style={styles.personUser} numberOfLines={1}>
                    @{p.username}
                  </Text>
                ) : null}
              </View>
              <View style={[styles.tick, on && styles.tickOn]}>
                <Check size={13} color={on ? palette.accentInk : "transparent"} />
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          people === null && !loadError ? (
            <View style={styles.loading}>
              <ActivityIndicator color={palette.muted} />
            </View>
          ) : (
            <Text style={styles.emptyText}>
              {loadError
                ? loadError
                : (people ?? []).length === 0
                  ? "Follow people to unlock the chat."
                  : "Nobody by that name."}
            </Text>
          )
        }
      />

      {selected.size > 0 && (
        <View style={[styles.foot, { paddingBottom: 12 + insets.bottom }]}>
          <Pressable
            accessibilityRole="button"
            disabled={creating}
            onPress={() => void start()}
            style={[styles.go, creating && { opacity: 0.6 }]}
          >
            {creating ? (
              <>
                <ActivityIndicator size="small" color={palette.accentInk} />
                <Text style={styles.goText}>Starting...</Text>
              </>
            ) : isGroup ? (
              <>
                <Users size={18} color={palette.accentInk} />
                <Text style={styles.goText}>Create group · {selected.size}</Text>
              </>
            ) : (
              <Text style={styles.goText}>Message</Text>
            )}
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: "rgba(10,10,10,0.96)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42,42,42,0.6)",
  },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  // text-[17px] font-extrabold tracking-tight.
  barTitle: {
    flex: 1,
    paddingHorizontal: 4,
    color: palette.foreground,
    fontFamily: family.extrabold,
    fontSize: 17,
    letterSpacing: -0.425,
  },
  // h-11 rounded-pill border bg-surface px-3.5.
  search: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
    paddingVertical: 0,
  },
  chips: { gap: 8, marginTop: 12 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: radius.pill,
    backgroundColor: palette.surface,
    paddingVertical: 4,
    paddingLeft: 4,
    paddingRight: 10,
  },
  chipText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.xs },
  groupName: {
    marginTop: 12,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 12,
    paddingHorizontal: 4,
    paddingVertical: 10,
  },
  // bg-accent/10.
  personOn: { backgroundColor: "rgba(163,230,53,0.10)" },
  personText: { flex: 1, minWidth: 0 },
  personName: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  personUser: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  tickOn: { borderColor: palette.accent, backgroundColor: palette.accent },
  loading: { paddingVertical: 40, alignItems: "center" },
  emptyText: {
    paddingVertical: 40,
    textAlign: "center",
    color: palette.faint,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  foot: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 16,
    backgroundColor: palette.background,
  },
  go: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 12,
    backgroundColor: palette.accent,
    paddingVertical: 14,
  },
  goText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.base },
});
