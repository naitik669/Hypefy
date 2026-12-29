import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Animated, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { ChevronDown } from "lucide-react-native";
import { PEEK_ROWS, pollLeaders, pollPeek, pollPercents, pollRevealed, type Poll } from "@hypefy/core/post-poll";
import { supabase } from "../supabase";
import { POLL } from "../motion/figures";
import { ease, move } from "../motion/play";
import { useReducedMotion } from "../motion/reduce";
import { family, palette, type } from "../theme";
import { castVote, countsOf, loadPoll, onPolls, readPoll } from "./polls";

const LETTERS = ["A", "B", "C", "D"];

/**
 * The poll under a post: the web's PollBlock (the "Ballot card", folded to
 * two rows), with its rules in core/post-poll. The counts and your vote are
 * kept in feed/polls, so a poll scrolled away and back is not read again and
 * its bars are already grown.
 */
export function PollBlock({ postId, poll, viewerId, isOwn }: { postId: string; poll: Poll; viewerId: string | null; isOwn: boolean }) {
  const read = () => readPoll(postId);
  const card = useSyncExternalStore(onPolls, read, read);
  const [open, setOpen] = useState(false);
  useEffect(() => void loadPoll(supabase as never, postId), [postId, viewerId]);

  const loaded = card.votes !== null;
  const mine = card.mine;
  const counts = countsOf(card, poll.options.length);
  const shown = loaded && pollRevealed(isOwn, mine);
  /** Already showing when this card was drawn: nothing to grow. */
  const [still] = useState(shown);
  const total = counts.reduce((a, b) => a + b, 0);
  const pcts = pollPercents(counts);
  const leaders = pollLeaders(counts);
  const peek = open ? null : pollPeek(counts, mine, shown);
  const off = card.busy || isOwn || !loaded || !viewerId;

  function vote(i: number) {
    if (off || !viewerId) return;
    if (castVote(supabase as never, postId, viewerId, poll.options.length, i)) void Haptics.selectionAsync();
  }

  let foot: string;
  if (card.loadFailed) foot = "Couldn't load this poll";
  else if (card.saveFailed) foot = "Couldn't save your vote. Try again.";
  else if (isOwn) foot = "Your poll";
  else if (mine !== null) foot = "Tap another to change";
  else foot = "Tap to vote";
  const failed = card.loadFailed || card.saveFailed;

  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.head}>
          <Text style={styles.label}>POLL</Text>
          <Text style={[styles.label, styles.figures]}>
            {shown ? `${total} ${total === 1 ? "VOTE" : "VOTES"}` : `${poll.options.length} OPTIONS`}
          </Text>
        </View>
        {poll.options.map((opt, i) => {
          if (peek && !peek.includes(i)) return null;
          const chosen = mine === i;
          const lead = shown && leaders.has(i);
          return (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={shown ? `${opt}, ${pcts[i]}%${lead ? ", top" : ""}` : opt}
              accessibilityState={{ selected: chosen, disabled: off }}
              disabled={off}
              onPress={() => vote(i)}
              style={({ pressed }) => [styles.option, chosen && styles.optionMine, pressed && styles.pressed]}
            >
              <View style={styles.line}>
                <View style={[styles.letter, chosen && styles.letterMine]}>
                  <Text style={[styles.letterText, chosen && styles.letterTextMine]}>{LETTERS[i]}</Text>
                </View>
                <Text numberOfLines={1} style={[styles.words, shown && styles.quiet, lead && styles.lead]}>
                  {opt}
                </Text>
                {shown && lead && <TopTag still={still} />}
                {shown && <CountUp value={pcts[i]} still={still} style={[styles.percent, !lead && styles.quiet]} />}
              </View>
              {shown && <Bar percent={pcts[i]} mine={chosen} delay={i * POLL.lagMs} still={still} />}
            </Pressable>
          );
        })}
        {poll.options.length > PEEK_ROWS && (
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} style={styles.fold}>
            <Text style={styles.foldText}>{open ? "Show less" : `Show ${poll.options.length - PEEK_ROWS} more`}</Text>
            <View style={open && styles.turned}>
              <ChevronDown size={16} strokeWidth={2.2} color={palette.muted} />
            </View>
          </Pressable>
        )}
      </View>
      <Text accessibilityLiveRegion={failed ? "polite" : "none"} style={[styles.foot, failed && styles.footFailed]}>
        {foot}
      </Text>
    </View>
  );
}

/** Grows from nothing when the counts first show, and from where it was after that. */
function Bar({ percent, mine, delay, still }: { percent: number; mine: boolean; delay: number; still: boolean }) {
  const reduce = useReducedMotion();
  const [width] = useState(() => new Animated.Value(still ? percent : 0));
  useEffect(() => {
    if (reduce) return width.setValue(percent);
    // A width cannot run on the native side.
    const run = Animated.timing(width, { toValue: percent, duration: POLL.growMs, delay, easing: ease(POLL.curve), useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [percent, delay, reduce, width]);
  return (
    <View style={styles.track}>
      <Animated.View style={[styles.bar, mine && styles.barMine, { width: width.interpolate({ inputRange: [0, 100], outputRange: ["0%", "100%"] }) }]} />
    </View>
  );
}

function TopTag({ still }: { still: boolean }) {
  const reduce = useReducedMotion();
  const [here] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (reduce) return here.setValue(1);
    const run = move(here, 1, POLL.tag.ms, POLL.tag.curve, POLL.tag.lagMs);
    run.start();
    return () => run.stop();
  }, [reduce, here]);
  return (
    <Animated.View style={[styles.tag, { opacity: here, transform: [{ scale: here.interpolate({ inputRange: [0, 1], outputRange: [POLL.tag.from, 1] }) }] }]}>
      <Text style={styles.tagText}>TOP</Text>
    </Animated.View>
  );
}

/** Counts from the number on screen to the new one, so it moves with its bar. */
function CountUp({ value, still, style }: { value: number; still: boolean; style: StyleProp<TextStyle> }) {
  const reduce = useReducedMotion();
  const [drawn, setDrawn] = useState(still ? value : 0);
  const from = useRef(drawn);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    let frame = 0;
    const t0 = Date.now();
    const step = () => {
      const k = reduce ? 1 : Math.min(1, (Date.now() - t0) / POLL.countMs);
      const next = Math.round(start + (value - start) * (1 - Math.pow(1 - k, 3)));
      from.current = next;
      setDrawn(next);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, reduce]);
  return <Text style={style}>{drawn}%</Text>;
}

const styles = StyleSheet.create({
  // flex-col gap-1.5 px-4 pt-2.5
  wrap: { gap: 6, paddingHorizontal: 16, paddingTop: 10 },
  // gap-2 rounded-[18px] border border-border bg-surface p-3
  card: { gap: 8, borderRadius: 18, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 12 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 2 },
  // text-[11px] font-extrabold uppercase tracking-[0.12em] text-faint
  label: { color: palette.faint, fontFamily: family.extrabold, fontSize: 11, letterSpacing: 1.32 },
  figures: { fontVariant: ["tabular-nums"] },
  // min-h-[50px] gap-y-2 rounded-[14px] border px-3 py-[11px] bg-elevated
  option: { minHeight: 50, justifyContent: "center", gap: 8, borderRadius: 14, borderWidth: 1, borderColor: "transparent", backgroundColor: palette.elevated, paddingHorizontal: 12, paddingVertical: 11 },
  optionMine: { borderColor: "rgba(255, 255, 255, 0.14)", backgroundColor: "rgba(255, 255, 255, 0.1)" },
  pressed: { transform: [{ scale: 0.97 }] },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  letter: { width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255, 255, 255, 0.08)" },
  letterMine: { backgroundColor: palette.foreground },
  letterText: { color: "#e4e4e4", fontFamily: family.extrabold, fontSize: type.xs },
  letterTextMine: { color: palette.accentInk },
  words: { flex: 1, minWidth: 0, color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  quiet: { color: palette.muted },
  lead: { color: palette.foreground, fontFamily: family.extrabold },
  percent: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 15, fontVariant: ["tabular-nums"] },
  tag: { borderRadius: 6, backgroundColor: palette.foreground, paddingHorizontal: 7, paddingVertical: 2 },
  tagText: { color: palette.accentInk, fontFamily: family.extrabold, fontSize: 10.5, letterSpacing: 0.84 },
  track: { height: 5, overflow: "hidden", borderRadius: 999, backgroundColor: "rgba(255, 255, 255, 0.07)" },
  bar: { height: "100%", borderRadius: 999, backgroundColor: "#5c5c5c" },
  barMine: { backgroundColor: palette.foreground },
  // min-h-9 gap-1 text-[13px] font-bold text-muted
  fold: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  foldText: { color: palette.muted, fontFamily: family.bold, fontSize: 13 },
  turned: { transform: [{ rotate: "180deg" }] },
  foot: { paddingHorizontal: 4, textAlign: "right", color: palette.faint, fontFamily: family.medium, fontSize: type.xs },
  footFailed: { color: palette.danger },
});
