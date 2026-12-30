import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { loadFirstPeople, type FirstPerson } from "@hypefy/core/first-people";
import { followedWords, nextPerson } from "@hypefy/core/signup-flow";
import { cardKind } from "@hypefy/core/signup-looks";
import { supabase } from "@/supabase";
import { Big, FlowScreen, Message, Sub, Title } from "@/auth/flow/FlowScreen";
import { paperInk, PaperTop, PersonPicture, PersonWords, Why } from "@/onboarding/PersonPicture";
import { base, palette, family } from "@/theme";

const nameOf = (p: FirstPerson) => p.display_name ?? p.username ?? "User";

/**
 * The last step of sign-up: people to follow, one at a time and large. The
 * web's /onboarding/follow. Either answer brings the next person, a follow can
 * be taken back, and the page can be left at any point. It is never the reason
 * someone cannot get in: a list that fails to load goes on to the last screen.
 */
export default function FindPeople() {
  const [list, setList] = useState<FirstPerson[] | null>(null);
  const [at, setAt] = useState(0);
  const [followed, setFollowed] = useState<ReadonlySet<string>>(new Set());
  /** The one just followed, while that can be taken back in a tap. */
  const [just, setJust] = useState<FirstPerson | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** Follows go out one after another, so an Undo can't overtake its own follow. */
  const sending = useRef<Promise<unknown>>(Promise.resolve());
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
      else setList(found);
    })();
    return () => {
      gone = true;
    };
  }, []);

  if (!list) {
    return (
      <View style={[base.screen, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  const people = list;
  const person = people[at];

  function mark(id: string, on: boolean) {
    setFollowed((was) => {
      const now = new Set(was);
      if (on) now.add(id);
      else now.delete(id);
      return now;
    });
  }

  /** True once the database has it. */
  function send(fn: "follow_user" | "unfollow_user", id: string): Promise<boolean> {
    const sent = sending.current.then(async () => !(await supabase.rpc(fn, { p_target: id })).error);
    sending.current = sent;
    return sent;
  }

  async function leave() {
    setLeaving(true);
    // The next screen counts who is followed, so the last one has to be in.
    await sending.current;
    router.replace("/arrive");
  }

  function onward(now: ReadonlySet<string>) {
    const next = nextPerson(people.map((p) => p.id), at, now);
    if (next < 0) return false;
    setAt(next);
    return true;
  }

  async function follow() {
    if (leaving) return;
    const who = person;
    const was = at;
    setError(null);
    mark(who.id, true);
    setJust(who);
    const more = onward(new Set(followed).add(who.id));
    if (!more) setLeaving(true);
    // Of every follow in the app this one matters most: it is the only
    // thing seeding a brand new account's feed.
    if (await send("follow_user", who.id)) {
      if (!more) await leave();
      return;
    }
    mark(who.id, false);
    setJust((now) => (now === who ? null : now));
    setLeaving(false);
    setAt(was);
    setError(`Couldn't follow ${nameOf(who)}. Try again.`);
  }

  async function undo() {
    if (!just || leaving) return;
    const who = just;
    setError(null);
    setJust(null);
    mark(who.id, false);
    setAt(people.indexOf(who));
    if (await send("unfollow_user", who.id)) return;
    mark(who.id, true);
    setError("Couldn't update that. Try again.");
  }

  function pass() {
    if (leaving) return;
    setError(null);
    setJust(null);
    if (!onward(followed)) void leave();
  }

  const name = nameOf(person);
  const kind = cardKind(person);

  return (
    <FlowScreen
      step="people"
      footer={
        <Big kind={followed.size > 0 ? "plain" : "quiet"} disabled={leaving} onPress={() => void leave()}>
          {followed.size > 0 ? "Done" : "Skip for now"}
        </Big>
      }
    >
      <Title>Find your people.</Title>
      <Sub>{followedWords(followed.size)}</Sub>
      <View style={styles.card}>
        <PersonPicture key={person.id} person={person} />
        {just && (
          <View accessibilityLiveRegion="polite" style={styles.undoBar}>
            <Text numberOfLines={1} style={styles.undoText}>Following {nameOf(just)}</Text>
            <Pressable accessibilityRole="button" onPress={() => void undo()} style={styles.undo}>
              <Text style={styles.undoLink}>Undo</Text>
            </Pressable>
          </View>
        )}
        {kind === "paper" && <View style={[styles.onPaper, just && styles.underUndo]}><PaperTop person={person} name={name} /></View>}
        <View style={styles.foot}>
          {kind !== "paper" && <Why person={person} />}
          <PersonWords person={person} name={name} />
          {/* Without a photo of them, their posts are the card already. */}
          {kind === "photo" && person.photos.length > 0 && (
            <View style={styles.photos}>
              {person.photos.map((src) => (
                <Image key={src} source={{ uri: src }} contentFit="cover" cachePolicy="memory-disk" style={styles.photo} />
              ))}
            </View>
          )}
          <View style={styles.answers}>
            <Pressable accessibilityRole="button" disabled={leaving} onPress={pass} style={({ pressed }) => [styles.pass, kind === "paper" && { backgroundColor: paperInk(person) }, pressed && styles.pressed]}>
              <Text style={styles.passText}>Not now</Text>
            </Pressable>
            <View style={styles.follow}>
              <Big disabled={leaving} onPress={() => void follow()}>Follow</Big>
            </View>
          </View>
        </View>
      </View>
      {error && <Message>{error}</Message>}
      {people.length > 1 && (
        <View accessible accessibilityLabel={`Person ${at + 1} of ${people.length}`} style={styles.dots}>
          {people.map((p, i) => (
            <View key={p.id} style={[styles.dot, followed.has(p.id) && styles.dotFollowed, i === at && styles.dotNow]} />
          ))}
        </View>
      )}
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, minHeight: 420, marginHorizontal: -8, justifyContent: "flex-end", overflow: "hidden", borderRadius: 30, backgroundColor: "#1a1a1a" },
  foot: { gap: 12, padding: 18 },
  onPaper: { position: "absolute", left: 20, top: 20 },
  underUndo: { top: 80 },
  photos: { flexDirection: "row", gap: 8 },
  photo: { flex: 1, height: 84, borderRadius: 14, backgroundColor: "#1a1a1a" },
  undoBar: { position: "absolute", left: 14, right: 14, top: 14, height: 52, flexDirection: "row", alignItems: "center", borderRadius: 16, backgroundColor: "#0a0a0acc", paddingLeft: 16, paddingRight: 6 },
  undoText: { flex: 1, minWidth: 0, color: palette.foreground, fontFamily: family.bold, fontSize: 15 },
  undo: { height: 44, justifyContent: "center", paddingHorizontal: 12 },
  undoLink: { color: palette.foreground, fontFamily: family.bold, fontSize: 15, textDecorationLine: "underline" },
  answers: { flexDirection: "row", gap: 10 },
  pass: { flex: 1, height: 54, alignItems: "center", justifyContent: "center", borderRadius: 16, backgroundColor: "rgba(255, 255, 255, 0.15)" },
  passText: { color: palette.foreground, fontFamily: family.bold, fontSize: 16 },
  pressed: { transform: [{ scale: 0.99 }] },
  follow: { flex: 1.6 },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#4d4d4d" },
  dotFollowed: { backgroundColor: palette.accent },
  dotNow: { width: 22, backgroundColor: "#ffffff" },
});
