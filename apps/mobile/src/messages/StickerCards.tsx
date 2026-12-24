import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
} from "react-native";
import { Check, Lock, UserRound, X } from "lucide-react-native";
import { barWidth, type Poll } from "@hypefy/core/chat-poll";
import { readMyChoices } from "@hypefy/core/chat-poll-votes";
import { readMyStickerAnswer, readStickerResults, type StickerResult } from "@hypefy/core/chat-sticker-answers";
import {
  MAX_QUESTION_ANSWER,
  answeredLabel,
  percents,
  sliderScore,
  whoSees,
  type ChatCountdown,
  type ChatQuestion,
  type ChatQuiz,
  type ChatSlider,
  type ChatSticker,
  type ChatStickerKind,
} from "@hypefy/core/chat-stickers";
import { countdownParts, quizMark } from "@hypefy/core/show-stickers";
import { Avatar } from "@/avatar";
import { Sheet } from "@/library/Sheet";
import { supabase } from "@/supabase";
import { family, palette } from "@/theme";
import {
  answerDmQuestion,
  answerDmQuiz,
  pollTicks,
  pollUndo,
  setDmSlider,
  sliderValue,
  votePoll,
} from "@/messages/dm-stickers";

/**
 * Polls and the four interactive stickers in a conversation: the web's
 * PollBubble and ChatStickers (design D5 B, "one rule everywhere"). Every
 * card has the same parts: what kind it is, the question, and the line that
 * says who sees your answer. The asker's copy opens who answered.
 *
 * Forced by the platform, and so different here:
 *  - **The slider is dragged with a finger responder**, not a range input:
 *    React Native has no range input. It records where the finger lifts,
 *    as the web records on pointer-up.
 *  - **The hold** opens the message's menu from the card's edge (the
 *    Pressable around it), since the rows inside take taps, as on a voice
 *    note.
 */

export type CardContext = {
  messageId: string;
  viewerId: string;
  mine: boolean;
  /** The sender's name as this viewer knows them. Unused when `mine`. */
  askerName: string;
  /** People in the conversation, the viewer included. */
  memberCount: number;
  onError: (message: string) => void;
};

const KIND_LABEL: Record<"poll" | ChatStickerKind, string> = {
  poll: "Poll",
  quiz: "Quiz",
  slider: "Hype slider",
  question: "Question",
  countdown: "Countdown",
};

/** The shell every interactive card shares, poll included (web StickerFace). */
function StickerFace({
  kind,
  question,
  mine,
  askerName,
  foot,
  onSeeWho,
  children,
}: {
  kind: "poll" | ChatStickerKind;
  question: string;
  mine: boolean;
  askerName: string;
  foot?: string | null;
  onSeeWho?: () => void;
  children?: React.ReactNode;
}) {
  const rule = whoSees(kind, mine ? null : askerName);
  return (
    <View style={[styles.face, mine ? styles.faceMine : styles.faceTheirs]}>
      <Text style={styles.kind}>
        {KIND_LABEL[kind]}
        {mine && kind !== "countdown" ? " · you asked" : ""}
      </Text>
      <Text style={styles.question}>{question}</Text>
      {children}
      {mine && onSeeWho && kind !== "countdown" ? (
        <Pressable accessibilityRole="button" onPress={onSeeWho} style={styles.seeWho}>
          <UserRound size={13} color={palette.accent} />
          <Text style={styles.seeWhoText} numberOfLines={1}>
            {rule}
          </Text>
          <Text style={[styles.seeWhoText, styles.seeWhoLink]}>See who</Text>
        </Pressable>
      ) : (
        <View style={styles.rule}>
          <Lock size={12} color={palette.muted} />
          <Text style={styles.ruleText}>{rule}</Text>
        </View>
      )}
      {!!foot && <Text style={styles.foot}>{foot}</Text>}
    </View>
  );
}

// ── Poll ────────────────────────────────────────────────────────────────

export function PollCard({ poll, messageId, viewerId, mine, askerName, memberCount, onError }: CardContext & { poll: Poll }) {
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState<number | null>(null);
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    let live = true;
    readMyChoices(supabase as never, messageId, viewerId)
      .then((got) => {
        if (live) setChosen(got);
      })
      .catch((e: unknown) => {
        if (live) onError(e instanceof Error ? e.message : "Couldn't load your vote");
      });
    return () => {
      live = false;
    };
    // Read once per poll, as on the web: afterwards this card is the only
    // thing changing your own ticks. onError is a fresh arrow every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageId, viewerId]);

  async function choose(i: number) {
    if (busy !== null) return;
    setBusy(i);
    // Ticked straight away; the bar waits for the server, whose count is everybody's.
    const had = chosen.has(i);
    setChosen((prev) => pollTicks(prev, i, poll.multi));
    const sent = await votePoll(supabase as never, messageId, i);
    setBusy(null);
    if (!sent.ok) {
      setChosen((prev) => pollUndo(prev, i, had));
      onError(sent.problem);
    }
  }

  // The asker sees the counts without voting; everyone else once they have.
  const shown = chosen.size > 0 || mine;
  return (
    <>
      <StickerFace
        kind="poll"
        question={poll.question}
        mine={mine}
        askerName={askerName}
        onSeeWho={() => setSheet(true)}
        foot={`${poll.multi ? "Pick any · " : ""}${answeredLabel("poll", poll.voters, memberCount)}`}
      >
        <View style={styles.options}>
          {poll.options.map((option, i) => {
            const ticked = chosen.has(i);
            return (
              <Pressable
                key={`${i}-${option}`}
                accessibilityRole="button"
                accessibilityState={{ selected: ticked, disabled: busy !== null }}
                disabled={busy !== null}
                onPress={() => void choose(i)}
                style={({ pressed }) => [
                  styles.pollRow,
                  ticked && styles.pollRowTicked,
                  busy !== null && styles.dim,
                  pressed && styles.pressed,
                ]}
              >
                {/* Behind the words, as on the web: the row is both the control and the result. */}
                <View pointerEvents="none" style={[styles.pollBar, { width: `${shown ? barWidth(poll.tally, i) : 0}%` }]} />
                <View style={[styles.tick, ticked && styles.tickOn]}>
                  {ticked && <Check size={11} strokeWidth={3.2} color={palette.accentInk} />}
                </View>
                <Text style={styles.pollOption} numberOfLines={1}>
                  {option}
                </Text>
                {shown && <Text style={styles.pollCount}>{poll.tally[i]}</Text>}
              </Pressable>
            );
          })}
        </View>
      </StickerFace>
      {mine && (
        <ResultsSheet
          open={sheet}
          onClose={() => setSheet(false)}
          messageId={messageId}
          title="Who voted · your poll"
          describe={(r) => r.choices.map((c) => poll.options[c] ?? `Option ${c + 1}`).join(", ")}
        />
      )}
    </>
  );
}

/** One of the four kinds 0221 adds. */
export function StickerCard({ sticker, ...context }: CardContext & { sticker: ChatSticker }) {
  switch (sticker.kind) {
    case "quiz":
      return <QuizCard quiz={sticker} {...context} />;
    case "slider":
      return <SliderCard slider={sticker} {...context} />;
    case "question":
      return <QuestionCard question={sticker} {...context} />;
    case "countdown":
      return <CountdownCard countdown={sticker} {...context} />;
  }
}

// ── Quiz ────────────────────────────────────────────────────────────────

function QuizCard({ quiz, messageId, viewerId, mine, askerName, memberCount, onError }: CardContext & { quiz: ChatQuiz }) {
  const [answer, setAnswer] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    if (mine) return;
    let live = true;
    readMyChoices(supabase as never, messageId, viewerId)
      .then((got) => {
        if (live) setAnswer(got.size > 0 ? [...got][0] : null);
      })
      .catch((e: unknown) => {
        if (live) onError(e instanceof Error ? e.message : "Couldn't load your answer");
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageId, viewerId, mine]);

  async function choose(i: number) {
    if (mine || answer !== null || busy) return;
    setBusy(true);
    const sent = await answerDmQuiz(supabase as never, messageId, i);
    setBusy(false);
    if (!sent.ok) {
      onError(sent.problem);
      return;
    }
    setAnswer(sent.value);
  }

  // Counts for the asker at once; for everyone else once they have answered.
  const shown = mine || answer !== null;
  const pct = percents(quiz.tally, quiz.voters);
  return (
    <>
      <StickerFace
        kind="quiz"
        question={quiz.question}
        mine={mine}
        askerName={askerName}
        onSeeWho={() => setSheet(true)}
        foot={
          !mine && answer === null
            ? "Tap an answer. The counts show once you do."
            : !mine
              ? answer === quiz.answer
                ? "You got it right."
                : "Not that one. The right answer is marked."
              : answeredLabel("quiz", quiz.voters, memberCount)
        }
      >
        <View style={styles.options}>
          {quiz.options.map((option, i) => {
            const mark = mine ? (i === quiz.answer ? "right" : null) : quizMark(i, quiz.answer, answer);
            const locked = mine || answer !== null || busy;
            return (
              <Pressable
                key={`${i}-${option}`}
                accessibilityRole="button"
                accessibilityState={{ selected: answer === i, disabled: locked }}
                disabled={locked}
                onPress={() => void choose(i)}
                style={({ pressed }) => [
                  styles.quizRow,
                  mark === "right" ? styles.quizRight : mark === "wrong" ? styles.quizWrong : null,
                  pressed && !locked && styles.pressed,
                ]}
              >
                <View style={styles.quizWords}>
                  {mark === "right" && (
                    <Check size={13} strokeWidth={3} color={palette.accent} accessibilityLabel="Right answer" />
                  )}
                  {mark === "wrong" && <X size={13} strokeWidth={3} color={palette.danger} accessibilityLabel="Your answer" />}
                  <Text style={styles.quizOption} numberOfLines={1}>
                    {option}
                  </Text>
                </View>
                {shown && <Text style={[styles.quizPct, mark === "right" && styles.accentText]}>{pct[i]}%</Text>}
              </Pressable>
            );
          })}
        </View>
      </StickerFace>
      {mine && (
        <ResultsSheet
          open={sheet}
          onClose={() => setSheet(false)}
          messageId={messageId}
          title="Who answered · your quiz"
          describe={(r) => r.choices.map((c) => quiz.options[c] ?? `Option ${c + 1}`).join(", ")}
        />
      )}
    </>
  );
}

// ── Hype slider ─────────────────────────────────────────────────────────

function SliderCard({ slider, messageId, viewerId, mine, askerName, memberCount, onError }: CardContext & { slider: ChatSlider }) {
  const [saved, setSaved] = useState<number | null>(null);
  // Where the finger put the star; null until it has. Held apart from what
  // the server has so a read landing after a drag began cannot move the
  // star under the finger (the web's `touched` ref).
  const [drag, setDrag] = useState<number | null>(null);
  const value = drag ?? saved ?? 50;
  const [width, setWidth] = useState(0);
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    if (mine) return;
    let live = true;
    readMyStickerAnswer(supabase as never, messageId, viewerId)
      .then((got) => {
        if (live && got?.value != null) setSaved(got.value);
      })
      .catch((e: unknown) => {
        if (live) onError(e instanceof Error ? e.message : "Couldn't load your answer");
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageId, viewerId, mine]);

  async function commit(v: number) {
    const sent = await setDmSlider(supabase as never, messageId, v);
    if (!sent.ok) {
      // Back to what the server has, rather than a star recording nothing.
      setDrag(null);
      onError(sent.problem);
      return;
    }
    setSaved(v);
  }

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !mine,
        onMoveShouldSetPanResponder: () => !mine,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e: GestureResponderEvent) => setDrag(sliderValue(e.nativeEvent.locationX, width)),
        onPanResponderMove: (e: GestureResponderEvent) => setDrag(sliderValue(e.nativeEvent.locationX, width)),
        onPanResponderRelease: (e: GestureResponderEvent) => {
          const v = sliderValue(e.nativeEvent.locationX, width);
          setDrag(v);
          void commit(v);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mine, width],
  );

  // The asker reads the average; everyone else once they have moved it.
  const shown = mine || saved !== null;
  const at = mine ? slider.avg : value;
  return (
    <>
      <StickerFace
        kind="slider"
        question={slider.prompt}
        mine={mine}
        askerName={askerName}
        onSeeWho={() => setSheet(true)}
        foot={
          shown
            ? `Average ${sliderScore(slider.avg)} · ${answeredLabel("slider", slider.count, memberCount)}`
            : "Drag the star and let go."
        }
      >
        <View
          accessibilityRole="adjustable"
          accessibilityLabel={slider.prompt}
          accessibilityValue={{ min: 0, max: 100, now: at }}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={styles.sliderBox}
          {...pan.panHandlers}
        >
          <View pointerEvents="none" style={styles.sliderTrack}>
            <View style={[styles.sliderFill, { width: `${at}%` }]} />
          </View>
          <Text pointerEvents="none" style={[styles.star, { left: (at / 100) * width - 11 }]}>
            ★
          </Text>
        </View>
        {!mine && saved !== null && <Text style={styles.said}>You said {sliderScore(saved)} of 5.</Text>}
      </StickerFace>
      {mine && (
        <ResultsSheet
          open={sheet}
          onClose={() => setSheet(false)}
          messageId={messageId}
          title="Who moved it · your slider"
          describe={(r) => (r.value === null ? "" : `${sliderScore(r.value)} of 5`)}
        />
      )}
    </>
  );
}

// ── Question ────────────────────────────────────────────────────────────

function QuestionCard({ question, messageId, viewerId, mine, askerName, memberCount, onError }: CardContext & { question: ChatQuestion }) {
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    if (mine) return;
    let live = true;
    readMyStickerAnswer(supabase as never, messageId, viewerId)
      .then((got) => {
        if (live && got?.body) setSent(got.body);
      })
      .catch((e: unknown) => {
        if (live) onError(e instanceof Error ? e.message : "Couldn't load your answer");
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageId, viewerId, mine]);

  async function send() {
    if (!draft.trim() || busy) return;
    setBusy(true);
    const got = await answerDmQuestion(supabase as never, messageId, draft);
    setBusy(false);
    if (!got.ok) {
      // The words stay in the box, so a retry is one tap.
      onError(got.problem);
      return;
    }
    setSent(got.value);
    setEditing(false);
    setDraft("");
  }

  const asking = !mine && (sent === null || editing);
  return (
    <>
      <StickerFace
        kind="question"
        question={question.prompt}
        mine={mine}
        askerName={askerName}
        onSeeWho={() => setSheet(true)}
        foot={
          mine
            ? answeredLabel("question", question.count, memberCount)
            : sent !== null && !editing
              ? `Sent to ${askerName}. Nobody else sees it.`
              : null
        }
      >
        {asking ? (
          <View style={styles.answerRow}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              maxLength={MAX_QUESTION_ANSWER}
              multiline
              placeholder="Type your answer…"
              placeholderTextColor={palette.faint}
              accessibilityLabel={`Your answer to ${askerName}`}
              style={styles.answerBox}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={!draft.trim() || busy}
              onPress={() => void send()}
              style={[styles.send, (!draft.trim() || busy) && styles.sendOff]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={palette.accentInk} accessibilityLabel="Sending" />
              ) : (
                <Text style={styles.sendText}>Send</Text>
              )}
            </Pressable>
          </View>
        ) : !mine && sent !== null ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setDraft(sent);
              setEditing(true);
            }}
            style={styles.sentBox}
          >
            <Text style={styles.sentText}>{sent}</Text>
            <Text style={styles.change}>Change your answer</Text>
          </Pressable>
        ) : null}
      </StickerFace>
      {mine && (
        <ResultsSheet
          open={sheet}
          onClose={() => setSheet(false)}
          messageId={messageId}
          title="Answers · your question"
          longText
          describe={(r) => r.body ?? ""}
        />
      )}
    </>
  );
}

// ── Countdown ───────────────────────────────────────────────────────────

function CountdownCard({ countdown, mine, askerName }: CardContext & { countdown: ChatCountdown }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // Minutes are the smallest unit drawn, so every 20 s is never a minute behind.
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  const left = countdownParts(countdown.at, now);
  const ends = new Date(countdown.at).toLocaleString(undefined, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  return (
    <StickerFace
      kind="countdown"
      question={countdown.title}
      mine={mine}
      askerName={askerName}
      foot={left.ended ? `Ended ${ends}.` : `Counts down live. Ends ${ends}.`}
    >
      {left.ended ? (
        <Text style={styles.here}>It&apos;s here</Text>
      ) : (
        <View style={styles.clock} accessibilityLabel={`${left.days} days, ${left.hours} hours, ${left.minutes} minutes left`}>
          {(
            [
              [left.days, "days"],
              [left.hours, "hours"],
              [left.minutes, "min"],
            ] as const
          ).map(([n, unit]) => (
            <View key={unit} style={styles.clockCell}>
              <Text style={styles.clockNumber}>{String(n).padStart(2, "0")}</Text>
              <Text style={styles.clockUnit}>{unit}</Text>
            </View>
          ))}
        </View>
      )}
    </StickerFace>
  );
}

// ── Results, for the asker ──────────────────────────────────────────────

/**
 * Who answered what: the asker's only, and the server holds that line
 * (dm_sticker_results gives anyone else no rows), so this sheet is a view
 * of the rule rather than the rule.
 */
function ResultsSheet({
  open,
  onClose,
  messageId,
  title,
  describe,
  longText = false,
}: {
  open: boolean;
  onClose: () => void;
  messageId: string;
  title: string;
  describe: (r: StickerResult) => string;
  longText?: boolean;
}) {
  const [state, setState] = useState<"loading" | "ready" | "unavailable" | "failed">("loading");
  const [people, setPeople] = useState<StickerResult[]>([]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    readStickerResults(supabase as never, messageId)
      .then((got) => {
        if (!live) return;
        if (got === "unavailable") {
          setState("unavailable");
          return;
        }
        setPeople(got);
        setState("ready");
      })
      .catch(() => {
        if (live) setState("failed");
      });
    return () => {
      live = false;
    };
  }, [open, messageId]);

  return (
    <Sheet
      open={open}
      onClose={() => {
        // Back to "Counting…" for the next open, never the last open's names.
        setState("loading");
        onClose();
      }}
      title={title}
    >
      <ScrollView contentContainerStyle={styles.sheetBody}>
        {state === "loading" ? (
          <View style={styles.counting}>
            <ActivityIndicator size="small" color={palette.muted} />
            <Text style={styles.sheetMuted}>Counting…</Text>
          </View>
        ) : state === "unavailable" ? (
          <Text style={styles.sheetNote}>The counts are on the card. Names appear here after the next database update.</Text>
        ) : state === "failed" ? (
          <Text style={styles.sheetNote}>That didn&apos;t load. Close this and try again.</Text>
        ) : people.length === 0 ? (
          <Text style={[styles.sheetMuted, styles.sheetEmpty]}>Nobody has answered yet.</Text>
        ) : (
          people.map((p) => (
            <View key={p.userId} style={[styles.person, longText && styles.personTop]}>
              <Avatar name={p.name} hue={p.hue} size={36} src={p.avatarUrl} />
              {longText ? (
                <View style={styles.personText}>
                  <Text style={styles.personName} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={styles.personLong}>{describe(p)}</Text>
                </View>
              ) : (
                <>
                  <Text style={[styles.personName, styles.personText]} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={styles.personValue}>{describe(p)}</Text>
                </>
              )}
            </View>
          ))
        )}
        <Text style={styles.sheetFoot}>Only you can open this. Everyone else sees the counts.</Text>
      </ScrollView>
    </Sheet>
  );
}

const ACCENT_10 = "rgba(163,230,53,0.10)";
const ACCENT_20 = "rgba(163,230,53,0.20)";
const ACCENT_60 = "rgba(163,230,53,0.60)";
const DANGER_10 = "rgba(255,69,69,0.10)";
const DANGER_70 = "rgba(255,69,69,0.70)";
const WHITE_04 = "rgba(255,255,255,0.04)";

const styles = StyleSheet.create({
  // w-[272px] rounded-[20px] border bg-surface p-3, the corner by the sender squared (rounded-b?-md).
  face: {
    width: 272,
    maxWidth: "100%",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    padding: 12,
  },
  faceMine: { borderBottomRightRadius: 6 },
  faceTheirs: { borderBottomLeftRadius: 6 },
  kind: {
    marginHorizontal: 1,
    marginBottom: 8,
    fontFamily: family.extrabold,
    fontSize: 10,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: palette.faint,
  },
  question: {
    marginHorizontal: 1,
    marginBottom: 10,
    fontFamily: family.extrabold,
    fontSize: 14.5,
    lineHeight: 19,
    color: palette.foreground,
  },
  seeWho: {
    marginHorizontal: 1,
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 14,
    backgroundColor: ACCENT_10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  seeWhoText: { flexShrink: 1, fontFamily: family.bold, fontSize: 11.5, color: palette.accent },
  seeWhoLink: { marginLeft: "auto", flexShrink: 0, textDecorationLine: "underline" },
  rule: { marginHorizontal: 1, marginTop: 10, flexDirection: "row", alignItems: "center", gap: 6 },
  ruleText: { flexShrink: 1, fontFamily: family.bold, fontSize: 11, color: palette.muted },
  foot: { marginHorizontal: 1, marginTop: 8, fontFamily: family.semibold, fontSize: 11, color: palette.faint },
  options: { gap: 6 },
  pressed: { transform: [{ scale: 0.98 }] },
  dim: { opacity: 0.6 },
  // Poll row: rounded-[13px] border px-2.5 py-2, bar bg-accent/20 behind.
  pollRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    overflow: "hidden",
    borderRadius: 13,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  pollRowTicked: { borderColor: ACCENT_60 },
  pollBar: { position: "absolute", top: 0, bottom: 0, left: 0, backgroundColor: ACCENT_20 },
  tick: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  tickOn: { borderColor: palette.accent, backgroundColor: palette.accent },
  pollOption: { flex: 1, minWidth: 0, fontFamily: family.medium, fontSize: 13, color: palette.foreground },
  pollCount: { fontFamily: family.bold, fontSize: 11, color: palette.muted, fontVariant: ["tabular-nums"] },
  // Quiz row: rounded-2xl border-[1.5px] px-3 py-2.5.
  quizRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "transparent",
    backgroundColor: WHITE_04,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  quizRight: { borderColor: palette.accent, backgroundColor: ACCENT_10 },
  quizWrong: { borderColor: DANGER_70, backgroundColor: DANGER_10 },
  quizWords: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0 },
  quizOption: { flexShrink: 1, fontFamily: family.semibold, fontSize: 13, color: palette.foreground },
  quizPct: { fontFamily: family.extrabold, fontSize: 12, color: palette.muted, fontVariant: ["tabular-nums"] },
  accentText: { color: palette.accent },
  // Slider: h-8 box, h-1.5 track bg-white/10, fill bg-accent, ★ text-[22px].
  sliderBox: { height: 32, marginHorizontal: 1, justifyContent: "center" },
  sliderTrack: { height: 6, borderRadius: 6, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.10)" },
  sliderFill: { height: "100%", borderRadius: 6, backgroundColor: palette.accent },
  star: { position: "absolute", top: 2, fontSize: 22, lineHeight: 28, color: palette.foreground },
  said: { marginHorizontal: 1, marginTop: 4, fontFamily: family.semibold, fontSize: 11, color: palette.muted },
  // Question: textarea rounded-xl bg-white/[0.04], Send h-9 rounded-xl bg-accent.
  answerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  answerBox: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    maxHeight: 120,
    borderRadius: 12,
    backgroundColor: WHITE_04,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: family.normal,
    fontSize: 13,
    color: palette.foreground,
    textAlignVertical: "top",
  },
  send: {
    height: 36,
    borderRadius: 12,
    backgroundColor: palette.accent,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  sendOff: { opacity: 0.4 },
  sendText: { fontFamily: family.bold, fontSize: 12, color: palette.accentInk },
  sentBox: { borderRadius: 12, backgroundColor: WHITE_04, paddingHorizontal: 12, paddingVertical: 8 },
  sentText: { fontFamily: family.normal, fontSize: 13, color: palette.foreground },
  change: { marginTop: 4, fontFamily: family.bold, fontSize: 11, color: palette.muted },
  // Countdown: three cells, rounded-2xl bg-white/[0.04] py-2, text-[22px] extrabold.
  here: { marginHorizontal: 1, fontFamily: family.extrabold, fontSize: 22, color: palette.accent },
  clock: { flexDirection: "row", gap: 8 },
  clockCell: { flex: 1, alignItems: "center", borderRadius: 16, backgroundColor: WHITE_04, paddingVertical: 8 },
  clockNumber: { fontFamily: family.extrabold, fontSize: 22, color: palette.foreground, fontVariant: ["tabular-nums"] },
  clockUnit: { fontFamily: family.bold, fontSize: 10, letterSpacing: 0.25, textTransform: "uppercase", color: palette.faint },
  // Results sheet.
  sheetBody: { paddingHorizontal: 16, paddingBottom: 16 },
  counting: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12 },
  sheetMuted: { fontFamily: family.normal, fontSize: 12, color: palette.muted },
  sheetEmpty: { paddingVertical: 12 },
  sheetNote: {
    borderRadius: 12,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: family.normal,
    fontSize: 12,
    color: palette.muted,
  },
  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  personTop: { alignItems: "flex-start" },
  personText: { flex: 1, minWidth: 0 },
  personName: { fontFamily: family.bold, fontSize: 13.5, color: palette.foreground },
  personLong: { fontFamily: family.normal, fontSize: 13, color: "rgba(255,255,255,0.9)" },
  personValue: { flexShrink: 0, fontFamily: family.bold, fontSize: 11.5, color: palette.muted },
  sheetFoot: { paddingTop: 8, fontFamily: family.semibold, fontSize: 11, color: palette.faint },
});
