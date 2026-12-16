import { useEffect, useMemo, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
import { router } from "expo-router";
import { voteLabel } from "@hypefy/core/chat-poll";
import { countdownParts, onInk, quizMark, revealed, seeded, type Seeded } from "@hypefy/core/show-stickers";
import {
  HYPE_METER_AT,
  type AddYoursPayload,
  type CountdownPayload,
  type QuizPayload,
  type ShowLayer,
  type SliderPayload,
} from "@hypefy/core/show-layers";
import type { Look } from "@hypefy/core/show-looks";
import { supabase } from "@/supabase";
import { family } from "@/theme";
import { Plate, ink } from "@/shows/plate";
import type { PollState } from "@/shows/answer";
import { answerQuiz, joinAddYours, meterHypes, newestAdded, sendSlider, sliderAt, toggleReminder } from "@/shows/stickers";
import { carryLayer } from "@/shows/carry";

/**
 * The quiz, Hype slider, countdown and Add yours on a Show, live: the web's
 * ShowQuiz, ShowSlider, ShowCountdown and ShowAddYours
 * (src/components/shows/ShowStickers.tsx), at the web's sizes and in its
 * words.
 *
 * Drawn differently, because of the platform: the ★ does not spring back
 * past where it is let go (the web's overshoot transition), and a finished
 * countdown walks its last seconds down without the web's confetti.
 *
 * Not ported yet: the author's results sheet, and the shared Show's own
 * page (the web's /shows/collab/<id>, with its members and invites). The
 * author's "See what people added" plays what was added as one reel
 * instead; linking out to the web page would only reach the invite wall,
 * which the app can never pass (tests/relays-open.test.ts).
 */

/** The brand's lime, for the one mark that speaks for everybody (web HYPE_LIME). */
const HYPE_LIME = "#a3e635";
/** How many seconds a finished countdown walks down, and how long each takes (web). */
const RUN_FROM = 3;
const RUN_STEP_MS = 420;

/** A colour with a hex alpha appended, as the web writes `${look.ink}33`. */
function alpha(color: string, hex: string): string {
  return /^#[0-9a-f]{6}$/i.test(color) ? `${color}${hex}` : color;
}

function label(look: Look) {
  return ink(look.sub, 10.5, { fontFamily: family.bold, letterSpacing: 1.05, textTransform: "uppercase" });
}

/** A quiz: tap an answer, then see which was right. An answer is final. */
export function ShowQuiz({
  showId,
  layerId,
  quiz,
  look,
  state,
  isAuthor,
}: {
  showId: string;
  layerId: string;
  quiz: QuizPayload;
  look: Look;
  state?: PollState;
  isAuthor: boolean;
}) {
  const seed = useMemo(() => ({ mine: state?.mine ?? null, voters: state?.voters ?? 0 }), [state]);
  const [held, setHeld] = useState<Seeded<{ mine: number | null; voters: number }>>(() => ({ value: seed, seed }));
  const [touched, setTouched] = useState(false);
  const next = seeded(held, seed, touched);
  if (next !== held) setHeld(next);
  const { mine, voters } = next.value;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function choose(i: number) {
    if (busy || mine !== null || isAuthor) return;
    setBusy(true);
    setProblem(null);
    setTouched(true);
    setHeld({ value: { mine: i, voters }, seed: next.seed });
    const result = await answerQuiz(supabase as never, showId, layerId, i, voters);
    setBusy(false);
    if (!result.ok) {
      setHeld({ value: { mine: null, voters }, seed: next.seed });
      setProblem(result.problem);
      return;
    }
    setHeld({ value: { mine: i, voters: result.voters }, seed: next.seed });
  }

  return (
    <Plate css={look.box} style={{ gap: 7, width: 230 }}>
      <Text style={ink(look.title, 12.5)}>{quiz.question}</Text>
      {quiz.options.map((option, i) => {
        // The author never guessed: they are shown which one is right.
        const mark = isAuthor ? (i === quiz.answer ? "right" : null) : quizMark(i, quiz.answer, mine);
        return (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={option}
            disabled={busy || mine !== null || isAuthor}
            onPress={() => void choose(i)}
            style={[
              styles.quizRow,
              mark
                ? { backgroundColor: mark === "right" ? "#16a34a" : "#dc2626" }
                : { borderWidth: 1, borderColor: alpha(look.ink, "40") },
            ]}
          >
            <Text style={ink(look.title, 12, { fontFamily: family.bold, ...(mark ? { color: "#ffffff" } : {}) })}>{option}</Text>
            {mark ? (
              <Text
                accessibilityLabel={mark === "right" ? "Right answer" : "Your answer, wrong"}
                style={ink(look.title, 12, { fontFamily: family.bold, color: "#ffffff" })}
              >
                {mark === "right" ? "✓" : "✕"}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
      <Text style={label(look)}>{problem ?? (revealed(isAuthor, mine) ? voteLabel(voters) : "Quiz · tap to answer")}</Text>
    </Plate>
  );
}

type Hype = { pick: number; sent: { avg: number; count: number } | null };

/**
 * How hyped are you: drag the ★, let go to send, slide again to change it.
 * On a Hype meter, letting go past the lime also hypes the Show, once.
 */
export function ShowSlider({
  showId,
  layerId,
  slider,
  look,
  state,
  isAuthor,
  hyped,
  onHype,
  onDragging,
}: {
  showId: string;
  layerId: string;
  slider: SliderPayload;
  look: Look;
  state?: { avg: number; count: number; mine: number | null };
  isAuthor: boolean;
  hyped: boolean;
  onHype: () => void;
  /** A finger on the track holds the Show, as the web's pointer does. */
  onDragging?: (on: boolean) => void;
}) {
  const meter = slider.hype === true;
  const seed = useMemo<Hype>(
    () => ({
      pick: state?.mine ?? (isAuthor ? (state?.avg ?? 0) : 50),
      sent: state && (state.mine !== null || isAuthor) ? { avg: state.avg, count: state.count } : null,
    }),
    [state, isAuthor],
  );
  const [held, setHeld] = useState<Seeded<Hype>>(() => ({ value: seed, seed }));
  const [touched, setTouched] = useState(false);
  const next = seeded(held, seed, touched);
  if (next !== held) setHeld(next);
  const { pick: value, sent } = next.value;
  const [problem, setProblem] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const live = !isAuthor;

  function put(pick: number, s: Hype["sent"] = sent) {
    setTouched(true);
    setHeld({ value: { pick, sent: s }, seed: next.seed });
  }

  async function send(v: number) {
    const was = value;
    setProblem(null);
    const result = await sendSlider(supabase as never, showId, layerId, v);
    if (!result.ok) {
      put(was === v ? seed.pick : was);
      setProblem(result.problem);
      return;
    }
    put(v, result.sent);
    // After the value is recorded, so the two never disagree.
    if (meterHypes(meter, hyped, v)) onHype();
  }

  // Read through a ref-free closure: the responder is rebuilt when what it reads changes.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => live,
        onMoveShouldSetPanResponder: () => live,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e: GestureResponderEvent) => {
          onDragging?.(true);
          put(sliderAt(e.nativeEvent.locationX, width, value));
        },
        onPanResponderMove: (e: GestureResponderEvent) => put(sliderAt(e.nativeEvent.locationX, width, value)),
        onPanResponderRelease: (e: GestureResponderEvent) => {
          onDragging?.(false);
          const v = sliderAt(e.nativeEvent.locationX, width, value);
          put(v);
          void send(v);
        },
        onPanResponderTerminate: () => onDragging?.(false),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, width, value, sent, hyped, next.seed],
  );

  const fill = meter && value >= HYPE_METER_AT ? HYPE_LIME : look.ink;
  return (
    <Plate css={look.box} style={{ gap: 12, width: 230 }}>
      <Text style={ink(look.title, 12.5, { textAlign: "center" })}>{slider.prompt}</Text>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel={slider.prompt}
        accessibilityValue={{ min: 0, max: 100, now: value }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        hitSlop={{ top: 14, bottom: 14 }}
        style={[styles.track, { backgroundColor: alpha(look.ink, "33") }]}
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={[styles.trackFill, { width: `${value}%`, backgroundColor: fill }]} />
        {sent && <View pointerEvents="none" style={[styles.average, { left: `${sent.avg}%` }]} />}
        <View pointerEvents="none" style={[styles.star, { left: (value / 100) * width - 14, backgroundColor: look.ink }]}>
          <Text style={{ fontSize: 16, color: onInk(look.ink) }}>★</Text>
        </View>
      </View>
      <Text style={label(look)}>
        {isAuthor
          ? sent?.count
            ? `${sent.count} hyped · avg ${sent.avg}%`
            : `${meter ? "Hype meter" : "Hype slider"} · nobody yet`
          : (problem ??
            (sent
              ? `${sent.count} hyped · avg ${sent.avg}%`
              : meter
                ? hyped
                  ? "Drag the ★ — you hyped this"
                  : "Drag the ★ past lime to hype it"
                : "Drag the ★"))}
      </Text>
    </Plate>
  );
}

/** Something coming up, counting down, with Remind me. */
export function ShowCountdown({
  showId,
  layerId,
  countdown,
  look,
  reminded,
  isAuthor,
}: {
  showId: string;
  layerId: string;
  countdown: CountdownPayload;
  look: Look;
  reminded: boolean;
  isAuthor: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [on, setOn] = useState(reminded);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const left = countdownParts(countdown.at, now);
  // A finished countdown walks its last seconds down once, then says so.
  const [runOut, setRunOut] = useState(left.ended ? RUN_FROM : 0);
  useEffect(() => {
    if (!left.ended || runOut <= 0) return;
    const t = setTimeout(() => setRunOut((n) => n - 1), RUN_STEP_MS);
    return () => clearTimeout(t);
  }, [left.ended, runOut]);

  async function toggle() {
    if (busy || isAuthor || left.ended) return;
    setBusy(true);
    const was = on;
    setOn(!was);
    const result = await toggleReminder(supabase as never, showId, layerId);
    setBusy(false);
    setOn(result.ok ? result.on : was);
  }

  const cell = (n: number, unit: string) => (
    <View key={unit} style={{ alignItems: "center", gap: 2 }}>
      <View style={[styles.cell, { backgroundColor: alpha(look.ink, "26") }]}>
        <Text style={ink(look.title, 19, { fontVariant: ["tabular-nums"] })}>{String(n).padStart(2, "0")}</Text>
      </View>
      <Text style={ink(look.sub, 9.5, { fontFamily: family.bold })}>{unit}</Text>
    </View>
  );

  return (
    <Plate css={look.box} style={{ gap: 10, width: 230 }}>
      <Text style={ink(look.title, 13, { textAlign: "center" })}>{countdown.title}</Text>
      {left.ended ? (
        runOut > 0 ? (
          <View style={styles.cells}>
            {cell(0, "DAYS")}
            {cell(0, "HRS")}
            {cell(runOut, "SEC")}
          </View>
        ) : (
          <Text style={ink(look.title, 15, { textAlign: "center" })}>It’s happening</Text>
        )
      ) : (
        <View style={styles.cells}>
          {cell(left.days, "DAYS")}
          {cell(left.hours, "HRS")}
          {cell(left.minutes, "MIN")}
        </View>
      )}
      {!isAuthor && !left.ended && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void toggle()}
          style={[styles.remind, { backgroundColor: on ? alpha(look.ink, "33") : look.ink }]}
        >
          <Text
            style={{
              fontSize: 12,
              fontFamily: family.extrabold,
              color: on ? String(look.title.color ?? "#fff") : onInk(look.ink),
            }}
          >
            {on ? "Reminder set ✓" : "Remind me"}
          </Text>
        </Pressable>
      )}
    </Plate>
  );
}

/**
 * Add yours: the prompt, and a button that lets you into its shared Show and
 * opens the Show creator with this sticker carried onto your picture (web
 * ShowAddYours, 16 Dec 2026). The author's button plays what people added
 * instead. `preview` is the sticker on the Show creator, where it is drawn
 * but does nothing, as the web's preview does.
 */
export function ShowAddYours({
  showId,
  layer,
  look,
  added,
  isAuthor,
  preview = false,
}: {
  showId: string;
  layer: ShowLayer;
  look: Look;
  added: number;
  isAuthor: boolean;
  preview?: boolean;
}) {
  const addYours = layer.payload as AddYoursPayload;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function go() {
    if (preview || !showId || busy || !addYours.collabId) return;
    if (isAuthor) {
      setBusy(true);
      const first = await newestAdded(supabase as never, addYours.collabId);
      setBusy(false);
      if (first) router.push(`/shows/${first}`);
      else setProblem("Nobody has added one yet");
      return;
    }
    setBusy(true);
    const result = await joinAddYours(supabase as never, showId, layer.id);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    // Held under the collab the server just gave us, for the Show creator
    // on the other side of this navigation to pick up. See shows/carry.
    carryLayer(result.collabId, layer);
    router.push({ pathname: "/create", params: { mode: "show", collab: result.collabId } });
  }

  return (
    <Plate css={look.box} style={{ gap: 8, width: 210 }}>
      <Text style={[label(look), ink(look.title, 10.5, { textAlign: "center" })]}>ADD YOURS</Text>
      <Text style={ink(look.title, 14, { textAlign: "center" })}>{addYours.prompt}</Text>
      <Pressable
        accessibilityRole="button"
        disabled={preview || busy}
        onPress={() => void go()}
        style={[styles.remind, { backgroundColor: look.ink }]}
      >
        <Text style={{ fontSize: 12, fontFamily: family.extrabold, color: onInk(look.ink) }}>
          {problem ?? (isAuthor ? "See what people added" : "+ Add yours")}
        </Text>
      </Pressable>
      {added > 0 && <Text style={[label(look), { textAlign: "center" }]}>{added} added</Text>}
    </Plate>
  );
}

const styles = StyleSheet.create({
  quizRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 11,
  },
  track: { height: 10, borderRadius: 5 },
  trackFill: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 5 },
  average: {
    position: "absolute",
    top: -5,
    bottom: -5,
    width: 2,
    borderRadius: 2,
    backgroundColor: HYPE_LIME,
    shadowColor: HYPE_LIME,
    shadowOpacity: 0.8,
    shadowRadius: 4,
  },
  star: {
    position: "absolute",
    top: -9,
    width: 28,
    height: 28,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  cells: { flexDirection: "row", justifyContent: "center", gap: 8 },
  cell: { minWidth: 44, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  remind: { height: 32, borderRadius: 11, alignItems: "center", justifyContent: "center" },
});
