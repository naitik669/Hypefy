import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Check } from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { formatCount } from "@hypefy/core/format";
import { sendRehypeReply, type DeckPerson } from "@hypefy/core/rehype";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { VerifiedStar } from "@/glyphs";
import { Sheet } from "@/library/Sheet";
import { loadHypedBy, RELATION, type Hyper } from "@/shots/faces";
import { family, palette, type } from "@/theme";

const REACTIONS = ["🔥", "😂", "😍", "😮", "👏", "💯"];

/**
 * What a rehyper's face opens: the web's RehypeReplySheet. The Shot goes to
 * their chat with your words under it.
 *
 * Forced by the platform: a send that failed says so inside the sheet,
 * because the reel's own notice strip is under it.
 */
export function ReplySheet({ person, shotId, onClose }: { person: DeckPerson | null; shotId: string; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const self = !!person?.isMe;
  const busy = state === "sending" || state === "sent";
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  async function send(body: string) {
    if (!person || busy) return;
    setState("sending");
    if (!(await sendRehypeReply(supabase as never, "shot", shotId, person.userId, body))) {
      setState("failed");
      return;
    }
    setState("sent");
    timer.current = setTimeout(() => {
      setState("idle");
      setNote("");
      onClose();
    }, 900);
  }

  return (
    <Sheet open={!!person} onClose={onClose} title={self ? "Your rehype" : `Reply to ${person?.name}'s rehype`}>
      {person && (
        <View style={styles.head}>
          <Avatar name={person.name} hue={person.hue} src={person.avatarUrl} size={44} />
          <View style={styles.grow}>
            <Text numberOfLines={1} style={styles.name}>
              {person.name}
            </Text>
            <Text numberOfLines={1} style={styles.sub}>
              {self ? "You rehyped this" : "Rehyped this to their followers"}
            </Text>
          </View>
          {person.username && (
            <Pressable
              accessibilityRole="link"
              onPress={() => {
                onClose();
                if (self) router.push("/profile");
                else router.push({ pathname: "/u/[username]", params: { username: person.username! } });
              }}
              style={styles.profile}
            >
              <Text style={styles.profileText}>Profile</Text>
            </Pressable>
          )}
        </View>
      )}
      {person && !self && (
        <>
          <View style={styles.reactions}>
            {REACTIONS.map((emoji) => (
              <Pressable
                key={emoji}
                accessibilityRole="button"
                accessibilityLabel={`React ${emoji}`}
                disabled={busy}
                onPress={() => void send(emoji)}
                style={({ pressed }) => [styles.reaction, pressed && styles.pressed]}
              >
                <Text style={styles.emoji}>{emoji}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.write}>
            <TextInput
              value={note}
              onChangeText={setNote}
              onSubmitEditing={() => void send(note)}
              placeholder="Say something about it…"
              placeholderTextColor={palette.faint}
              maxLength={500}
              autoFocus
              returnKeyType="send"
              style={styles.input}
            />
            <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={busy} onPress={() => void send(note)} style={[styles.send, state === "sending" && styles.dim]}>
              {state === "sending" ? (
                <ActivityIndicator size={16} color={palette.accentInk} />
              ) : state === "sent" ? (
                <Check size={16} color={palette.accentInk} />
              ) : (
                <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
                  <Path d="M12 20V4.5" stroke={palette.accentInk} strokeWidth={2.6} strokeLinecap="round" />
                  <Path d="m5 11.5 7-7 7 7" stroke={palette.accentInk} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
              )}
              <Text style={styles.sendText}>{state === "sent" ? "Sent" : "Send"}</Text>
            </Pressable>
          </View>
          <Text accessibilityLiveRegion="polite" style={[styles.foot, state === "failed" && { color: palette.danger }]}>
            {state === "failed"
              ? "Couldn't send that. Try again."
              : `Either way it goes to ${person.name} as a message: the post, then what you said about it.`}
          </Text>
        </>
      )}
    </Sheet>
  );
}

/** Everyone who hyped it, your people first: the web's HypedBySheet. */
export function HypedBySheet({ open, shotId, total, friendCount, onClose }: { open: boolean; shotId: string; total: number | null; friendCount: number; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Hyped by">
      <Text style={styles.total}>
        {/* No total when the author hid it (core shotShows). */}
        {total === null ? "" : `${formatCount(total)} ${total === 1 ? "person" : "people"}`}
        {total !== null && friendCount > 0 ? " · " : ""}
        {friendCount > 0 ? `${formatCount(friendCount)} you follow` : ""}
      </Text>
      {open && <HypedByList key={shotId} shotId={shotId} onLeave={onClose} />}
    </Sheet>
  );
}

/**
 * Forced by the platform: the next thirty come from a button, not by
 * scrolling to them, because the sheet's scroll view tells nobody where it is.
 */
function HypedByList({ shotId, onLeave }: { shotId: string; onLeave: () => void }) {
  const [people, setPeople] = useState<Hyper[]>([]);
  const [state, setState] = useState<"loading" | "more" | "done" | "failed">("loading");
  const live = useRef(true);
  const take = useCallback(
    async (offset: number) => {
      try {
        const page = await loadHypedBy(supabase as never, shotId, offset);
        if (!live.current) return;
        setPeople((had) => (offset === 0 ? page.people : [...had, ...page.people]));
        setState(page.last ? "done" : "more");
      } catch {
        if (live.current) setState("failed");
      }
    },
    [shotId],
  );
  useEffect(() => {
    live.current = true;
    void (async () => take(0))();
    return () => {
      live.current = false;
    };
  }, [take]);
  const more = () => {
    setState("loading");
    void take(people.length);
  };
  const stranger = people.findIndex((p) => p.relation === "other");

  return (
    <View>
      {people.map((p, i) => (
        <View key={p.id}>
          {i === stranger && i > 0 && (
            <>
              <View style={styles.divider} />
              <Text style={styles.else}>EVERYONE ELSE</Text>
            </>
          )}
          <Pressable
            accessibilityRole="link"
            disabled={!p.username}
            onPress={() => {
              onLeave();
              router.push({ pathname: "/u/[username]", params: { username: p.username! } });
            }}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: palette.elevated }]}
          >
            <Avatar name={p.name ?? p.username ?? "?"} hue={p.hue ?? 200} size={38} src={p.avatar_url} />
            <View style={styles.grow}>
              <View style={styles.nameRow}>
                <Text numberOfLines={1} style={[styles.name, { flexShrink: 1 }]}>
                  {p.name ?? p.username}
                </Text>
                {p.is_verified && <VerifiedStar size={14} />}
              </View>
              <Text numberOfLines={1} style={styles.handle}>
                @{p.username}
                {RELATION[p.relation] ? ` · ${RELATION[p.relation]}` : ""}
              </Text>
            </View>
          </Pressable>
        </View>
      ))}
      {state === "loading" && <ActivityIndicator style={styles.wait} color={palette.accent} />}
      {state === "failed" && (
        <View style={styles.wait}>
          <Text style={styles.failed}>Couldn’t load this list.</Text>
          <Pressable accessibilityRole="button" onPress={more} style={styles.more}>
            <Text style={styles.moreText}>Try again</Text>
          </Pressable>
        </View>
      )}
      {state === "more" && (
        <Pressable accessibilityRole="button" onPress={more} style={styles.more}>
          <Text style={styles.moreText}>Show more</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 4 },
  grow: { flex: 1, minWidth: 0 },
  name: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: 13 },
  profile: { borderRadius: 16, backgroundColor: palette.surface, paddingHorizontal: 14, paddingVertical: 8 },
  profileText: { color: palette.muted, fontFamily: family.semibold, fontSize: 13 },
  reactions: { flexDirection: "row", gap: 4, paddingTop: 14 },
  reaction: { flex: 1, height: 44, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: palette.surface },
  pressed: { transform: [{ scale: 0.9 }] },
  emoji: { fontSize: 22 },
  write: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 10, paddingBottom: 4 },
  input: { flex: 1, minWidth: 0, height: 44, borderRadius: 16, backgroundColor: palette.surface, paddingHorizontal: 14, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm },
  send: { height: 44, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16, backgroundColor: palette.accent, paddingHorizontal: 16 },
  sendText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: type.sm },
  dim: { opacity: 0.6 },
  foot: { paddingBottom: 4, color: palette.faint, fontFamily: family.normal, fontSize: 12 },
  total: { paddingHorizontal: 4, paddingBottom: 8, color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 4, paddingVertical: 8 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  handle: { color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  divider: { height: 1, marginHorizontal: 4, marginVertical: 8, backgroundColor: palette.border },
  else: { paddingHorizontal: 4, paddingBottom: 4, color: palette.faint, fontFamily: family.bold, fontSize: 10, letterSpacing: 1 },
  wait: { alignItems: "center", paddingVertical: 16 },
  failed: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  more: { alignItems: "center", paddingVertical: 12 },
  moreText: { color: palette.muted, fontFamily: family.bold, fontSize: 13 },
});
