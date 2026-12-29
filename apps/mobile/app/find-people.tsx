import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { loadFirstPeople, type FirstPerson } from "@hypefy/core/first-people";
import { supabase } from "@/supabase";
import { hslToHex } from "@/avatar-color";
import { Big, FlowScreen, Message, Sub, Title } from "@/auth/flow/FlowScreen";
import { Gradient } from "@/onboarding/motion";
import { base, palette, family } from "@/theme";

/**
 * The last step of sign-up: people to follow, one at a time and large. The
 * web's /onboarding/follow. Any of them can be passed over, and so can the
 * page, and it is never the reason someone cannot get in: a list that fails
 * to load goes on to the last screen.
 */
export default function FindPeople() {
  const [people, setPeople] = useState<FirstPerson[] | null>(null);
  const [at, setAt] = useState(0);
  const [followed, setFollowed] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    void (async () => {
      let found: FirstPerson[] = [];
      try {
        const me = (await supabase.auth.getUser()).data.user;
        if (me) found = await loadFirstPeople(supabase as never, me.id);
      } catch {
        // Nobody to show, which the line below already handles.
      }
      if (gone) return;
      if (found.length === 0) router.replace("/arrive");
      else setPeople(found);
    })();
    return () => {
      gone = true;
    };
  }, []);

  if (!people) {
    return (
      <View style={[base.screen, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  const count = people.length;
  const person = people[at];
  const following = followed.has(person.id);
  function move(by: number) {
    setError(null);
    setAt((at + by + count) % count);
  }
  function mark(id: string, on: boolean) {
    setFollowed((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function toggleFollow() {
    if (pending) return;
    const { id } = person;
    setPending(true);
    setError(null);
    mark(id, !following);
    const { error: err } = await supabase.rpc(following ? "unfollow_user" : "follow_user", { p_target: id });
    // Of every follow in the app this one matters most: it is the only
    // thing seeding a brand new account's feed.
    if (err) {
      mark(id, following);
      setError(following ? "Couldn't update that. Try again." : "Couldn't follow. Try again.");
    }
    setPending(false);
  }

  const name = person.display_name ?? person.username ?? "User";
  const words = (person.profile_tags ?? []).join(", ") || person.bio || (person.username ? `@${person.username}` : "");

  return (
    <FlowScreen
      step="people"
      footer={
        <Big kind="plain" onPress={() => router.replace("/arrive")}>
          {followed.size > 0 ? "Next" : "Skip for now"}
        </Big>
      }
    >
      <Title>Find your people</Title>
      <Sub>Follow a few so Home isn{"'"}t empty.</Sub>
      <View style={styles.card}>
        <Portrait key={person.id} person={person} name={name} />
        <View style={styles.foot}>
          <View>
            <Text numberOfLines={1} style={styles.name}>{name}</Text>
            <Text numberOfLines={2} style={styles.words}>{words}</Text>
          </View>
          {person.photos.length > 0 && (
            <View style={styles.photos}>
              {person.photos.map((src) => (
                <Image key={src} source={{ uri: src }} contentFit="cover" cachePolicy="memory-disk" style={styles.photo} />
              ))}
            </View>
          )}
          <Big kind={following ? "quiet" : "primary"} onPress={() => void toggleFollow()}>
            {following ? "Following" : "Follow"}
          </Big>
        </View>
      </View>
      {error && <Message>{error}</Message>}
      {count > 1 && (
        <View style={styles.pager}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous person" onPress={() => move(-1)} style={styles.arrow}>
            <ChevronLeft size={22} color={palette.foreground} />
          </Pressable>
          <View accessible accessibilityLabel={`${at + 1} of ${count}`} style={styles.dots}>
            {people.map((p, i) => (
              <View key={p.id} style={[styles.dot, followed.has(p.id) && styles.dotFollowed, i === at && styles.dotNow]} />
            ))}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Next person" onPress={() => move(1)} style={styles.arrow}>
            <ChevronRight size={22} color={palette.foreground} />
          </Pressable>
        </View>
      )}
    </FlowScreen>
  );
}

/** Their photo across the whole card, or their colour and initial without one. */
function Portrait({ person, name }: { person: FirstPerson; name: string }) {
  const src = avatarFullUrl(person.avatar_url);
  const hue = person.avatar_hue ?? 280;
  return (
    <View style={StyleSheet.absoluteFill}>
      {src ? (
        <Image source={{ uri: src }} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} />
      ) : (
        <>
          <Gradient
            x2={1}
            y2={1}
            stops={[
              { offset: 0, color: hslToHex(hue, 45, 46), opacity: 1 },
              { offset: 1, color: hslToHex((hue + 36) % 360, 45, 34), opacity: 1 },
            ]}
          />
          <View style={styles.initialBox}>
            <Text style={styles.initial}>{name.trim()[0]?.toUpperCase()}</Text>
          </View>
        </>
      )}
      <Gradient
        x2={0}
        y2={1}
        stops={[
          { offset: 0.4, color: "#0a0a0a", opacity: 0 },
          { offset: 1, color: "#0a0a0a", opacity: 0.92 },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, minHeight: 420, marginHorizontal: -4, justifyContent: "flex-end", overflow: "hidden", borderRadius: 32, backgroundColor: "#1a1a1a" },
  foot: { gap: 14, padding: 18 },
  name: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 36, lineHeight: 42, letterSpacing: -1.4 },
  words: { marginTop: 4, color: "#e0e0e0", fontFamily: family.normal, fontSize: 15, lineHeight: 21 },
  photos: { flexDirection: "row", gap: 8 },
  photo: { flex: 1, height: 78, borderRadius: 14, backgroundColor: "#1a1a1a" },
  initialBox: { flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: 160 },
  initial: { color: "rgba(255, 255, 255, 0.9)", fontFamily: family.extrabold, fontSize: 160, lineHeight: 190 },
  pager: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  arrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: "#1e1e1e" },
  dots: { flexDirection: "row", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#4a4a4a" },
  dotFollowed: { backgroundColor: palette.accent },
  dotNow: { width: 22, backgroundColor: "#ffffff" },
});
