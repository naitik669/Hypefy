import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from "react-native";
import { ArrowUp } from "lucide-react-native";
import type { HypeState } from "@hypefy/core/hype";
import { supabase } from "../supabase";
import { HypeStar } from "../feed/HypeFx";
import { useHypePress } from "../feed/useHypePress";
import { toast } from "../ui/toast";
import { family, palette, type } from "../theme";
import { REPLY_WORDS, sendShowReply } from "./react";

const SENT_MS = 2200;
const FAILED_MS = 2600;

/**
 * The foot of somebody else's Show: the web's reply box, Hype star and send
 * button (ShowViewer's "Reply + Hype bar").
 *
 * `onHold` stops the Show's clock while the box is in use. The web stops it
 * only while the box has the cursor; here it also stays stopped while there
 * are words not sent yet, because closing Android's keyboard leaves them in
 * the box and the Show moving on would throw them away.
 */
export function ReplyBar({
  show,
  name,
  hype,
  onHold,
  onTyping,
}: {
  show: { id: string; user_id: string };
  name: string;
  hype: { state: HypeState; pending: boolean; toggle: () => void };
  onHold: (held: boolean) => void;
  /** The keyboard is up for this box. */
  onTyping: (typing: boolean) => void;
}) {
  const [words, setWords] = useState("");
  const [typing, setTyping] = useState(false);
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState<{ text: string; sent: boolean } | null>(null);
  const { fx, press } = useHypePress(hype.state, hype.pending, hype.toggle);
  const box = useRef<TextInputInstance>(null);
  const left = useRef(false);
  const ready = words.trim().length > 0;
  const holding = typing || sending || ready;

  useEffect(() => onHold(holding), [holding, onHold]);
  useEffect(() => onTyping(typing), [typing, onTyping]);
  // Android's Back puts the keyboard away and leaves the cursor in the box.
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidHide", () => box.current?.blur());
    return () => sub.remove();
  }, []);
  useEffect(() => {
    left.current = false;
    return () => void (left.current = true);
  }, []);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), said.sent ? SENT_MS : FAILED_MS);
    return () => clearTimeout(t);
  }, [said]);

  async function send() {
    const text = words.trim();
    if (!text || sending) return;
    setSending(true);
    setSaid(null);
    const went = await sendShowReply(supabase as never, show, text);
    if (left.current) {
      // They moved on to another Show: a failure still has to be said.
      if (!went.ok) toast(went.problem, "error");
      return;
    }
    setSending(false);
    if (went.ok) {
      setWords("");
      Keyboard.dismiss();
      setSaid({ text: REPLY_WORDS.sent, sent: true });
    } else setSaid({ text: went.problem, sent: false });
  }

  return (
    <View pointerEvents="box-none">
      {said && (
        <View pointerEvents="none" style={styles.saidRow}>
          <View style={[styles.said, said.sent && styles.saidSent]}>
            <Text accessibilityLiveRegion="polite" style={[styles.saidText, said.sent && styles.saidTextSent]}>
              {said.text}
            </Text>
          </View>
        </View>
      )}
      <View style={styles.row}>
        <TextInput
          ref={box}
          accessibilityLabel={`Reply to ${name}`}
          placeholder={`Reply to ${name}…`}
          placeholderTextColor="rgba(255,255,255,0.45)"
          value={words}
          // Held still while it sends, but not `editable={false}`: that may drop Android's
          // keyboard, and words that fail to send should still be ready to edit.
          onChangeText={(t) => !sending && setWords(t)}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          returnKeyType="send"
          submitBehavior="submit"
          onSubmitEditing={() => void send()}
          style={[styles.input, sending && styles.dim]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hype.state.hyped ? "Remove your hype" : "Hype this Show"}
          accessibilityState={{ selected: hype.state.hyped, busy: hype.pending }}
          hitSlop={8}
          onPress={press}
          style={({ pressed }) => [styles.star, pressed && styles.pressed]}
        >
          <HypeStar size={28} hyped={hype.state.hyped} color="#fff" fx={fx} spray={11} />
          {hype.state.count > 0 && <Text style={styles.count}>{hype.state.count}</Text>}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send reply"
          accessibilityState={{ disabled: !ready || sending, busy: sending }}
          disabled={!ready || sending}
          onPress={() => void send()}
          style={({ pressed }) => [styles.send, (!ready || sending) && styles.off, pressed && styles.pressed]}
        >
          {sending ? <ActivityIndicator color={palette.accentInk} /> : <ArrowUp size={18} strokeWidth={2.6} color={palette.accentInk} />}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // mb-2 flex justify-center; rounded-full px-3 py-1 text-xs font-semibold
  saidRow: { marginBottom: 8, alignItems: "center" },
  said: { borderRadius: 999, backgroundColor: "rgba(0,0,0,0.6)", paddingHorizontal: 12, paddingVertical: 4 },
  saidSent: { backgroundColor: "rgba(163, 230, 53, 0.9)" },
  saidText: { color: "#fff", fontFamily: family.semibold, fontSize: type.xs },
  saidTextSent: { color: palette.accentInk },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  // h-11 flex-1 rounded-pill border border-white/25 bg-white/10 px-4 text-sm
  input: {
    flex: 1,
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
    backgroundColor: "rgba(255,255,255,0.1)",
    paddingHorizontal: 16,
    paddingVertical: 0,
    color: "#fff",
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  dim: { opacity: 0.6 },
  star: { alignItems: "center", gap: 2 },
  // text-[11px] font-semibold tabular-nums
  count: { color: "#fff", fontFamily: family.semibold, fontSize: 11, fontVariant: ["tabular-nums"] },
  // h-11 w-11 rounded-[14px] bg-accent
  send: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent },
  off: { opacity: 0.4 },
  pressed: { transform: [{ scale: 0.9 }] },
});
