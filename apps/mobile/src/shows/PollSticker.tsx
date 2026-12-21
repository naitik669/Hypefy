import { useMemo, useState, type ReactNode } from "react";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { pollLeaders, pollPercents } from "@hypefy/core/post-poll";
import { voteLabel } from "@hypefy/core/chat-poll";
import { onInk, pollShade, pollTones, revealed, seeded, type Seeded } from "@hypefy/core/show-stickers";
import type { Look } from "@hypefy/core/show-looks";
import type { PollPayload, PollStyle, QuestionPayload } from "@hypefy/core/show-layers";
import { supabase } from "@/supabase";
import { family } from "@/theme";
import { Plate, ink } from "@/shows/plate";
import { castVote, chosen, pollSeed, sendAnswer, type PollState } from "@/shows/answer";

/**
 * A Show's poll and question stickers, answered: the web's ShowPoll,
 * PollFace and ShowQuestion (src/components/shows/ShowPoll.tsx), at the
 * web's sizes, in the four poll styles (Rows, Versus, Split, Columns).
 *
 * Drawn differently, because of the platform:
 * - CSS grid has no React Native form: Versus lays its tiles two to a row
 *   (an odd last one the whole row, as the web's does), Columns one row of
 *   equal columns.
 * - The fills do not slide to their size (the web's 600ms transition).
 * - The dashed bar before a Split poll is answered is drawn as dashes.
 *
 * A tap on your own poll opens its results (src/shows/ResultsSheet.tsx, via
 * LayerStack); your own question links to its answers (/show-answers).
 */

const LETTERS = "ABCDEF";

/**
 * The poll drawn as the card it is written on (the web's PollFaceEdit):
 * every line a field, an option a plain box rather than a button, so the
 * field inside it takes the tap.
 */
export type PollFaceEdit = {
  question: (text: object) => ReactNode;
  option: (index: number, text: object) => ReactNode;
  remove: (index: number) => ReactNode;
  add: ReactNode;
};

export function ShowPoll({
  showId,
  layerId,
  poll,
  look,
  state,
  isAuthor,
}: {
  showId: string;
  layerId: string;
  poll: PollPayload;
  look: Look;
  state?: PollState;
  isAuthor: boolean;
}) {
  // Memoised: the seed's identity says whether the server has spoken again.
  const seed = useMemo(() => pollSeed(state, poll.options.length), [state, poll.options.length]);
  const [held, setHeld] = useState<Seeded<PollState>>(() => ({ value: seed, seed }));
  const [touched, setTouched] = useState(false);
  const next = seeded(held, seed, touched);
  if (next !== held) setHeld(next);

  const { tally, voters, mine } = next.value;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const show = revealed(isAuthor, mine);

  async function choose(index: number) {
    if (busy || isAuthor) return;
    setBusy(true);
    setProblem(null);
    setTouched(true);
    const now = next.value;
    // The tick is a fact about your own tap, so it shows at once.
    setHeld({ value: { ...now, mine: chosen(now.mine, index) }, seed: next.seed });
    const result = await castVote(supabase as never, showId, layerId, index, now);
    setBusy(false);
    if (!result.ok) {
      setHeld({ value: now, seed: next.seed });
      setProblem(result.problem);
      return;
    }
    setHeld({ value: result.state, seed: next.seed });
  }

  return (
    <PollFace
      poll={poll}
      look={look}
      tally={tally}
      mine={mine}
      revealed={show}
      disabled={busy || isAuthor}
      onChoose={(i) => void choose(i)}
      footer={problem ?? (show ? voteLabel(voters) : "Tap to answer")}
      aside={isAuthor ? "Your poll" : mine !== null ? "Tap again to undo" : undefined}
    />
  );
}

/** A Show poll as it is drawn, in the style its creator picked (web PollFace). */
export function PollFace({
  poll,
  look,
  tally,
  mine,
  revealed: show,
  disabled,
  onChoose,
  footer,
  aside,
  edit,
  width = 236,
}: {
  poll: PollPayload;
  look: Look;
  tally: number[];
  mine: number | null;
  revealed: boolean;
  disabled: boolean;
  onChoose?: (index: number) => void;
  footer: string;
  aside?: string;
  edit?: PollFaceEdit;
  width?: number | `${number}%`;
}) {
  const style: PollStyle = poll.style ?? "rows";
  const tones = pollTones(look.ink);
  const percents = pollPercents(tally);
  const leaders = pollLeaders(tally);
  const n = poll.options.length;
  const fillsUp = style === "versus" || style === "columns";
  const quiet = (i: number) => (show && !leaders.has(i) ? 0.72 : 1);
  const others = poll.options.map((_, i) => i).filter((i) => i !== mine);
  const shade = (i: number) => (i === mine ? look.ink : pollShade(look.ink, others.indexOf(i)));

  const shell = (i: number, framed = true) => ({
    position: "relative" as const,
    overflow: "hidden" as const,
    borderWidth: 1.5,
    borderColor: framed && mine === i ? look.ink : "transparent",
    backgroundColor: tones.row,
  });

  const choice = (i: number, box: object, children: ReactNode, label?: string) =>
    edit ? (
      <View key={i} style={box}>
        {children}
      </View>
    ) : (
    <Pressable
      key={i}
      accessibilityRole="button"
      accessibilityState={{ selected: mine === i, disabled }}
      accessibilityLabel={label ?? poll.options[i]}
      disabled={disabled}
      onPress={() => onChoose?.(i)}
      style={box}
    >
      {children}
    </Pressable>
  );

  const fill = (i: number) => (
    <View
      pointerEvents="none"
      style={[
        styles.fill,
        { backgroundColor: mine === i ? tones.fillMine : tones.fill },
        fillsUp
          ? { left: 0, right: 0, bottom: 0, height: show ? `${percents[i]}%` : 0 }
          : { left: 0, top: 0, bottom: 0, width: show ? `${percents[i]}%` : 0 },
      ]}
    />
  );

  const chip = (i: number) => (
    <View style={[styles.chip, { backgroundColor: mine === i ? look.ink : tones.row }]}>
      <Text
        style={ink(look.title, 11, {
          fontFamily: family.extrabold,
          color: mine === i ? onInk(look.ink) : (look.title.color ?? "#ffffff"),
          ...(mine === i ? { textShadowRadius: 0 } : {}),
        })}
      >
        {LETTERS[i]}
      </Text>
    </View>
  );

  const words = (i: number, size: number, extra: object = {}) =>
    edit ? (
      <View style={styles.line}>{edit.option(i, ink(look.title, size, { fontFamily: family.bold, ...extra }))}</View>
    ) : (
      <Text numberOfLines={1} style={[ink(look.title, size, { fontFamily: family.bold }), styles.line, { opacity: quiet(i) }, extra]}>
        {poll.options[i]}
      </Text>
    );

  const percent = (i: number, size: number) =>
    show ? <Text style={ink(look.title, size, { fontFamily: family.extrabold, lineHeight: size, opacity: quiet(i) })}>{percents[i]}%</Text> : null;

  let options: ReactNode;
  switch (style) {
    case "versus": {
      const rows: number[][] = [];
      for (let i = 0; i < n; i += 2) rows.push(i + 1 < n ? [i, i + 1] : [i]);
      options = (
        <View style={{ gap: 7 }}>
          {rows.map((row) => (
            <View key={row[0]} style={{ flexDirection: "row", gap: 7 }}>
              {row.map((i) =>
                choice(
                  i,
                  [
                    shell(i),
                    styles.tile,
                    { minHeight: n <= 2 ? 96 : n <= 4 ? 70 : 56 },
                  ],
                  <>
                    {fill(i)}
                    {edit && <View style={styles.removeCorner}>{edit.remove(i)}</View>}
                    {percent(i, 24)}
                    {edit ? (
                      edit.option(i, ink(look.title, 13.5, { fontFamily: family.bold, lineHeight: 13.5 * 1.25 }))
                    ) : (
                      <Text style={[ink(look.title, 13.5, { fontFamily: family.bold, lineHeight: 13.5 * 1.25 }), { opacity: quiet(i) }]}>
                        {poll.options[i]}
                      </Text>
                    )}
                  </>,
                ),
              )}
            </View>
          ))}
          {n === 2 && !show && (
            <View pointerEvents="none" style={[styles.or, { backgroundColor: look.ink }]}>
              <Text style={{ fontSize: 10, fontFamily: family.extrabold, color: onInk(look.ink) }}>OR</Text>
            </View>
          )}
        </View>
      );
      break;
    }
    case "split":
      options = (
        <>
          <View style={[styles.splitBar, show ? { backgroundColor: tones.row, gap: 3 } : styles.dashes]}>
            {show
              ? tally.map((count, i) => <View key={i} style={{ flexGrow: count, flexBasis: 0, borderRadius: 8, backgroundColor: shade(i) }} />)
              : Array.from({ length: 40 }, (_, k) => <View key={k} style={{ width: 6, backgroundColor: tones.row }} />)}
          </View>
          <View style={{ gap: 2 }}>
            {poll.options.map((_, i) =>
              choice(
                i,
                [shell(i, false), styles.splitRow, { backgroundColor: mine === i ? tones.row : "transparent" }],
                <>
                  {show && <View style={[styles.swatch, { backgroundColor: shade(i) }]} />}
                  {words(i, 13)}
                  {percent(i, 14)}
                  {edit?.remove(i)}
                </>,
              ),
            )}
          </View>
        </>
      );
      break;
    case "columns": {
      const narrow = n > 4;
      options = (
        <>
          <View style={styles.columns}>
            {poll.options.map((option, i) =>
              choice(
                i,
                [shell(i), styles.column],
                <>
                  {fill(i)}
                  {edit?.remove(i)}
                  {percent(i, narrow ? 13 : 17)}
                  <View style={{ marginTop: "auto" }}>{chip(i)}</View>
                </>,
                option,
              ),
            )}
          </View>
          <View style={styles.columns} importantForAccessibility={edit ? "auto" : "no-hide-descendants"}>
            {poll.options.map((_, i) =>
              edit ? (
                <View key={i} style={{ flex: 1, minWidth: 0 }}>
                  {edit.option(i, ink(look.title, narrow ? 10 : 11.5, { fontFamily: family.bold, textAlign: "center" }))}
                </View>
              ) : (
              <Text
                key={i}
                numberOfLines={2}
                style={[
                  ink(look.title, narrow ? 10 : 11.5, { fontFamily: family.bold, lineHeight: (narrow ? 10 : 11.5) * 1.2, textAlign: "center" }),
                  { flex: 1, minWidth: 0, opacity: quiet(i) },
                ]}
              >
                {poll.options[i]}
              </Text>
              ),
            )}
          </View>
        </>
      );
      break;
    }
    case "rows":
    default:
      options = (
        <View style={{ gap: 6 }}>
          {poll.options.map((_, i) =>
            choice(
              i,
              [shell(i), styles.row],
              <>
                {fill(i)}
                {chip(i)}
                {words(i, 13)}
                {percent(i, 14)}
                {edit?.remove(i)}
              </>,
            ),
          )}
        </View>
      );
  }

  const foot = ink(look.sub, 10.5, { fontFamily: family.bold, letterSpacing: 1.05, textTransform: "uppercase" });
  return (
    <Plate css={look.box} style={{ gap: 8, width }}>
      {edit ? edit.question(ink(look.title, 14)) : <Text style={ink(look.title, 14, { lineHeight: 14 * 1.3 })}>{poll.question}</Text>}
      {options}
      {edit ? (
        edit.add
      ) : (
        <View style={styles.footer}>
          <Text style={foot}>{footer}</Text>
          {aside ? <Text style={foot}>{aside}</Text> : null}
        </View>
      )}
    </Plate>
  );
}

/**
 * The question box (web ShowQuestion). The answer goes to the author and
 * nobody else, which is the RLS policy on show_answers, not this screen.
 */
export function ShowQuestion({
  showId,
  layerId,
  question,
  look,
  isAuthor,
  mine,
  onTyping,
}: {
  showId: string;
  layerId: string;
  question: QuestionPayload;
  look: Look;
  isAuthor: boolean;
  /** What you answered before, so coming back shows it. */
  mine?: string;
  /** Typing holds the Show, as the web's focus does. */
  onTyping?: (typing: boolean) => void;
}) {
  const [body, setBody] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const already = !sent && !rewriting ? mine : undefined;
  const ready = body.trim().length > 0;

  async function send() {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    const result = await sendAnswer(supabase as never, showId, layerId, body);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setSent(true);
    setRewriting(false);
    setBody("");
  }

  const sub = (size: number, extra: object = {}) => ink(look.sub, size, extra);
  return (
    <Plate css={look.box} style={{ gap: 10, width: 230 }}>
      <Text style={ink(look.title, 12.5)}>{question.prompt}</Text>
      {isAuthor ? (
        // Your own question is a way into the answers, not a box to fill in (the web's).
        <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/show-answers/[showId]", params: { showId } })}>
          <Text style={sub(12, { fontFamily: family.bold, paddingVertical: 9 })}>Read the answers →</Text>
        </Pressable>
      ) : already ? (
        <View style={{ gap: 6 }}>
          <Text style={sub(12)}>Sent — only they see it.</Text>
          <Text style={ink(look.title, 12.5, { fontFamily: family.semibold })}>“{already}”</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setBody(already);
              setRewriting(true);
            }}
            style={{ alignSelf: "flex-start" }}
          >
            <Text style={sub(11, { fontFamily: family.extrabold, letterSpacing: 0.88, textTransform: "uppercase" })}>Change it</Text>
          </Pressable>
        </View>
      ) : sent ? (
        <Text style={sub(12, { paddingVertical: 9 })}>Sent — only they see it.</Text>
      ) : (
        <View style={{ flexDirection: "row", gap: 6 }}>
          <TextInput
            value={body}
            maxLength={300}
            onChangeText={setBody}
            onFocus={() => onTyping?.(true)}
            onBlur={() => onTyping?.(false)}
            onSubmitEditing={() => void send()}
            returnKeyType="send"
            placeholder="Type something…"
            placeholderTextColor={String(look.sub.color ?? "rgba(255,255,255,0.6)")}
            accessibilityLabel={question.prompt}
            style={[styles.input, { color: String(look.title.color ?? "#ffffff") }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={!ready || busy}
            onPress={() => void send()}
            style={[styles.send, { backgroundColor: look.ink, opacity: ready ? 1 : 0.45 }]}
          >
            <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={onInk(look.ink)} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M22 2 11 13" />
              <Path d="m22 2-7 20-4-9-9-4z" />
            </Svg>
          </Pressable>
        </View>
      )}
      {problem ? <Text style={sub(11, { fontFamily: family.bold })}>{problem}</Text> : null}
    </Plate>
  );
}

const styles = StyleSheet.create({
  fill: { position: "absolute" },
  chip: { width: 22, height: 22, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  line: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40, paddingLeft: 8, paddingRight: 10, borderRadius: 12 },
  tile: { flex: 1, justifyContent: "flex-end", gap: 2, padding: 10, borderRadius: 14 },
  or: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: 28,
    height: 28,
    marginLeft: -14,
    marginTop: -14,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  splitBar: { flexDirection: "row", height: 14, borderRadius: 8, overflow: "hidden" },
  dashes: { gap: 4 },
  splitRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36, paddingHorizontal: 6, borderRadius: 11 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  columns: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  column: { flex: 1, alignItems: "center", height: 118, paddingVertical: 7, paddingHorizontal: 3, borderRadius: 12 },
  footer: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  removeCorner: { position: "absolute", top: 4, right: 4, zIndex: 1 },
  input: {
    flex: 1,
    minWidth: 0,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 100,
    backgroundColor: "rgba(255,255,255,0.1)",
    fontFamily: family.normal,
    fontSize: 12,
  },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
