import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Svg, { Rect } from "react-native-svg";
import { Plus, X } from "lucide-react-native";
import { describeParts } from "@hypefy/core/schedule-send";
import { MAX_POLL_OPTION, MAX_POLL_OPTIONS, MAX_POLL_QUESTION, MIN_POLL_OPTIONS } from "@hypefy/core/chat-poll";
import { lookFor, type Look } from "@hypefy/core/show-looks";
import {
  MAX_STICKER_LINE,
  POLL_STYLES,
  type AddYoursPayload,
  type CountdownPayload,
  type PollPayload,
  type PollStyle,
  type QuestionPayload,
  type QuizPayload,
} from "@hypefy/core/show-layers";
import { cardIsBlank, cardProblem, type CardLayer, type CardPayload } from "@hypefy/core/show-cards";
import { Plate, ink } from "@/shows/plate";
import { inkAlpha } from "@/shows/look-style";
import { PollFace } from "@/shows/PollSticker";
import { StyleCarousel } from "@/create/StyleCarousel";
import { CountdownWhen } from "@/create/CountdownWhen";
import { useBack } from "@/nav/use-back";
import { family } from "@/theme";

/**
 * A poll, quiz, question, Hype slider, countdown or Add yours, written on
 * the sticker itself: the web's CardEditor
 * (src/components/shows/CardEditor.tsx). The sticker is drawn in its own
 * colour at the middle of the screen and every line of it is a field.
 * What a card starts as, what is missing and how it is kept are core's
 * show-cards, the same rules the web runs.
 *
 * Forced by the platform:
 * - A field's placeholder is the ink at 55% (the web's placeholder:opacity-55
 *   has no React Native form); looks paint in hex, so the alpha is appended.
 * - The card's -2deg turn is a transform on the plate, as on the web, but
 *   the keyboard pushes the centred card up rather than over it.
 */

const POLL_STYLE_NAME: Record<PollStyle, string> = {
  rows: "Rows",
  versus: "Versus",
  split: "Split",
  columns: "Columns",
};

/** The icon for each poll style: filled, as the web's are. */
function PollStyleIcon({ style }: { style: PollStyle }) {
  const c = "#ffffff";
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24">
      {style === "rows" && (
        <>
          <Rect x={3} y={4} width={18} height={4.5} rx={2} fill={c} />
          <Rect x={3} y={10} width={13} height={4.5} rx={2} fill={c} />
          <Rect x={3} y={16} width={8} height={4.5} rx={2} fill={c} />
        </>
      )}
      {style === "versus" && (
        <>
          <Rect x={2.5} y={5} width={8.5} height={14} rx={2.5} fill={c} />
          <Rect x={13} y={5} width={8.5} height={14} rx={2.5} fill={c} opacity={0.55} />
        </>
      )}
      {style === "split" && (
        <>
          <Rect x={3} y={4} width={11} height={4} rx={2} fill={c} />
          <Rect x={15} y={4} width={6} height={4} rx={2} fill={c} opacity={0.55} />
          <Rect x={3} y={11} width={18} height={2.5} rx={1.25} fill={c} opacity={0.55} />
          <Rect x={3} y={16} width={18} height={2.5} rx={1.25} fill={c} opacity={0.55} />
        </>
      )}
      {style === "columns" && (
        <>
          <Rect x={3} y={7} width={5} height={13} rx={1.6} fill={c} />
          <Rect x={9.5} y={12} width={5} height={8} rx={1.6} fill={c} opacity={0.55} />
          <Rect x={16} y={15} width={5} height={5} rx={1.6} fill={c} opacity={0.55} />
        </>
      )}
    </Svg>
  );
}


function Field({
  value,
  onChange,
  placeholder,
  max,
  style,
  look,
  label,
  autoFocus = false,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  max: number;
  style: object;
  look: Look;
  label: string;
  autoFocus?: boolean;
}) {
  return (
    <TextInput
      accessibilityLabel={label}
      autoFocus={autoFocus}
      value={value}
      maxLength={max}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={inkAlpha(String(look.title.color ?? "#ffffff"), "8c")}
      style={[styles.field, style]}
    />
  );
}

export function ShowCardEditor({
  layer,
  onChange,
  onDone,
  topInset,
  bottomInset,
}: {
  layer: CardLayer;
  onChange: (payload: CardPayload) => void;
  onDone: () => void;
  topInset: number;
  bottomInset: number;
}) {
  const look = lookFor(layer.type, layer.look, layer.tint);
  const problem = cardProblem(layer);
  const blank = cardIsBlank(layer);
  const [when, setWhen] = useState(false);
  const stuck = !!problem && !blank;
  // Android's own Back: the clock first, then Done. A card Done would refuse
  // stays open, with what is wrong with it said under it.
  useBack(() => {
    if (when) setWhen(false);
    else if (!stuck) onDone();
    return true;
  });

  let card: ReactNode;
  if (layer.type === "poll") {
    card = <PollCard layer={layer} look={look} onChange={onChange} />;
  } else {
    let body: ReactNode;
    if (layer.type === "question" || layer.type === "slider" || layer.type === "addyours") {
      const prompt = (layer.payload as QuestionPayload).prompt;
      body = (
        <>
          {layer.type === "addyours" && (
            <Text style={[ink(look.title, 10.5, { letterSpacing: 1.05 }), styles.centred]}>ADD YOURS</Text>
          )}
          <Field
            autoFocus
            label={layer.type === "question" ? "What you are asking" : layer.type === "slider" ? "What they rate" : "The prompt"}
            value={prompt}
            max={layer.type === "addyours" ? MAX_STICKER_LINE : MAX_POLL_QUESTION}
            onChange={(text) =>
              onChange(layer.type === "addyours" ? { ...(layer.payload as AddYoursPayload), prompt: text } : { prompt: text })
            }
            placeholder={layer.type === "question" ? "Ask me anything" : layer.type === "slider" ? "How hyped are you?" : "Your desk setup"}
            style={[ink(look.title, 17), styles.centred]}
            look={look}
          />
          {layer.type === "question" && (
            <View style={styles.answerBox}>
              <Text style={ink(look.sub, 12)}>Type something…</Text>
            </View>
          )}
          {layer.type === "slider" && (
            <View style={[styles.track, { backgroundColor: inkAlpha(look.ink, "33") }]}>
              <View style={[styles.trackFill, { backgroundColor: look.ink }]} />
              <View style={[styles.knob, { backgroundColor: look.ink }]}>
                <Text style={styles.knobStar}>★</Text>
              </View>
            </View>
          )}
          {layer.type === "addyours" && (
            <View style={styles.addBox}>
              <Text style={ink(look.sub, 12)}>+ Add yours</Text>
            </View>
          )}
        </>
      );
    } else if (layer.type === "countdown") {
      const c = layer.payload as CountdownPayload;
      const parts = Number.isNaN(Date.parse(c.at)) ? null : describeParts(new Date(c.at), new Date());
      body = (
        <>
          <Field
            autoFocus
            label="What's coming"
            value={c.title}
            max={MAX_STICKER_LINE}
            onChange={(title) => onChange({ ...c, title })}
            placeholder="Trip to Goa"
            style={[ink(look.title, 17), styles.centred]}
            look={look}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={parts ? `Ends ${parts.day}, ${parts.time}` : "Pick a time"}
            onPress={() => setWhen(true)}
            style={[styles.ends, { borderColor: inkAlpha(look.ink, "40") }]}
          >
            <Text style={ink(look.sub, 11, { fontFamily: family.bold })}>Ends</Text>
            <Text numberOfLines={1} style={[ink(look.title, 14), styles.shrink]}>
              {parts ? `${parts.day}, ${parts.time}` : "Pick a time"}
            </Text>
          </Pressable>
        </>
      );
    } else {
      body = <QuizFields layer={layer} look={look} onChange={onChange} />;
    }
    card = (
      <Plate css={look.box} style={styles.card}>
        {body}
      </Plate>
    );
  }

  return (
    <View style={styles.screen}>
      <View style={[styles.top, { paddingTop: topInset + 12 }]}>
        <Text style={styles.hint}>Tap any line to change it</Text>
        <Pressable
          accessibilityRole="button"
          disabled={stuck}
          onPress={onDone}
          style={({ pressed }) => [styles.done, stuck && styles.dim, pressed && styles.pressed]}
        >
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>

      <View style={styles.middle}>
        {card}
        <Text accessibilityRole="text" style={styles.problem}>
          {problem && !blank ? problem : ""}
        </Text>
      </View>

      {/* A poll's style, picked the way a song's is, under the card it changes. */}
      {layer.type === "poll" && (
        <View style={{ paddingBottom: Math.max(24, bottomInset) }}>
          <StyleCarousel
            label="Poll style"
            options={POLL_STYLES.map((s) => ({ key: s, name: POLL_STYLE_NAME[s], icon: <PollStyleIcon style={s} /> }))}
            value={(layer.payload as PollPayload).style ?? "rows"}
            onChange={(style) => onChange({ ...(layer.payload as PollPayload), style })}
          />
        </View>
      )}

      {when && layer.type === "countdown" && (
        <CountdownWhen
          at={(layer.payload as CountdownPayload).at}
          bottomInset={bottomInset}
          onClose={() => setWhen(false)}
          onPick={(at) => onChange({ ...(layer.payload as CountdownPayload), at: at.toISOString() })}
        />
      )}
    </View>
  );
}

/** A poll written on the card it will be on the Show as: the viewer's own PollFace, every line a field. */
function PollCard({ layer, look, onChange }: { layer: CardLayer; look: Look; onChange: (payload: PollPayload) => void }) {
  const poll = layer.payload as PollPayload;
  const set = (next: Partial<PollPayload>) => onChange({ ...poll, ...next });
  /** A line still to be written is underlined, so it reads as a field. */
  const underline = inkAlpha(look.ink, "55");
  return (
    <View style={styles.pollCard}>
      <PollFace
        poll={poll}
        look={look}
        tally={poll.options.map(() => 0)}
        mine={null}
        revealed={false}
        disabled
        footer=""
        width="100%"
        edit={{
          question: (text) => (
            <Field
              autoFocus
              label="Question"
              value={poll.question}
              max={MAX_POLL_QUESTION}
              onChange={(question) => set({ question })}
              placeholder="Ask a question"
              style={[text, { fontSize: 17, paddingBottom: 4, borderBottomWidth: 2, borderBottomColor: underline }]}
              look={look}
            />
          ),
          option: (i, text) => (
            <Field
              label={`Option ${i + 1}`}
              value={poll.options[i] ?? ""}
              max={MAX_POLL_OPTION}
              onChange={(value) => set({ options: poll.options.map((o, j) => (j === i ? value : o)) })}
              placeholder={`Option ${i + 1}`}
              style={[text, poll.options[i] ? null : { borderBottomWidth: 1.5, borderStyle: "dashed", borderBottomColor: underline }]}
              look={look}
            />
          ),
          remove: (i) =>
            poll.options.length > MIN_POLL_OPTIONS ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove option ${i + 1}`}
                onPress={() => set({ options: poll.options.filter((_, j) => j !== i) })}
                style={styles.removeSmall}
              >
                <X size={13} strokeWidth={2.6} color={look.ink} />
              </Pressable>
            ) : null,
          add:
            poll.options.length < MAX_POLL_OPTIONS ? (
              <Pressable accessibilityRole="button" onPress={() => set({ options: [...poll.options, ""] })} style={styles.addOption}>
                <Plus size={14} strokeWidth={3} color={look.ink} />
                <Text style={ink(look.title, 13)}>Add option</Text>
              </Pressable>
            ) : null,
        }}
      />
    </View>
  );
}

/** A quiz: the question, then each option with the ✓ that marks the right one. */
function QuizFields({ layer, look, onChange }: { layer: CardLayer; look: Look; onChange: (payload: QuizPayload) => void }) {
  const quiz = layer.payload as QuizPayload;
  const set = (next: Partial<QuizPayload>) => onChange({ ...quiz, ...next });
  return (
    <>
      <Field
        autoFocus
        label="Question"
        value={quiz.question}
        max={MAX_POLL_QUESTION}
        onChange={(question) => set({ question })}
        placeholder="Ask a quiz question"
        style={[ink(look.title, 17), styles.centred, { paddingBottom: 4, borderBottomWidth: 2, borderBottomColor: inkAlpha(look.ink, "55") }]}
        look={look}
      />
      {quiz.options.map((option, i) => (
        <View key={i} style={[styles.option, { borderColor: inkAlpha(look.ink, "40") }]}>
          <Field
            label={`Option ${i + 1}`}
            value={option}
            max={MAX_POLL_OPTION}
            onChange={(value) => set({ options: quiz.options.map((o, j) => (j === i ? value : o)) })}
            placeholder={`Option ${i + 1}`}
            style={[ink(look.title, 14, { fontFamily: family.bold }), styles.shrink]}
            look={look}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Option ${i + 1} is the right answer`}
            accessibilityState={{ selected: quiz.answer === i }}
            onPress={() => set({ answer: i })}
            style={[styles.tick, quiz.answer === i ? styles.tickOn : { borderWidth: 2, borderColor: inkAlpha(look.ink, "55") }]}
          >
            <Text style={[styles.tickText, { color: quiz.answer === i ? "#ffffff" : look.ink }]}>✓</Text>
          </Pressable>
          {quiz.options.length > MIN_POLL_OPTIONS && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove option ${i + 1}`}
              onPress={() =>
                set({
                  options: quiz.options.filter((_, j) => j !== i),
                  // The answer follows its option; removing it unmarks it.
                  answer: quiz.answer === i ? -1 : quiz.answer > i ? quiz.answer - 1 : quiz.answer,
                })
              }
              style={styles.remove}
            >
              <X size={14} strokeWidth={2.6} color={look.ink} />
            </Pressable>
          )}
        </View>
      ))}
      {quiz.options.length < MAX_POLL_OPTIONS && (
        <Pressable accessibilityRole="button" onPress={() => set({ options: [...quiz.options, ""] })} style={styles.addOption}>
          <Plus size={14} strokeWidth={3} color={look.ink} />
          <Text style={ink(look.title, 13)}>Add option</Text>
        </Pressable>
      )}
    </>
  );
}

const SHADOW = {
  textShadowColor: "rgba(0, 0, 0, 0.6)",
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 3,
} as const;

const styles = StyleSheet.create({
  // absolute inset-0 z-30 flex flex-col bg-black/40
  screen: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 30, backgroundColor: "rgba(0, 0, 0, 0.4)" },
  // flex items-center justify-between px-4 pt-3
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
  // text-[13px] font-bold text-white, shadowed
  hint: { fontSize: 13, fontFamily: family.bold, color: "#ffffff", ...SHADOW },
  // h-10 rounded-xl bg-white px-5 text-sm font-extrabold text-black, disabled:opacity-50
  done: { height: 40, borderRadius: 12, backgroundColor: "#ffffff", paddingHorizontal: 20, alignItems: "center", justifyContent: "center" },
  doneText: { fontSize: 14, fontFamily: family.extrabold, color: "#000000" },
  dim: { opacity: 0.5 },
  pressed: { transform: [{ scale: 0.95 }] },
  // flex flex-1 flex-col items-center justify-center px-6
  middle: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  // width 100%, maxWidth 300, rotate(-2deg), flex-col gap-2.5, the web's shadow
  card: {
    width: "100%",
    maxWidth: 300,
    gap: 10,
    transform: [{ rotate: "-2deg" }],
    shadowColor: "#000000",
    shadowOpacity: 0.45,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 16 },
    elevation: 12,
  },
  pollCard: { width: "100%", maxWidth: 300, transform: [{ rotate: "-2deg" }], elevation: 12 },
  // mt-4 min-h-5 text-center text-xs font-semibold text-white, shadowed
  problem: { marginTop: 16, minHeight: 20, textAlign: "center", fontSize: 12, fontFamily: family.semibold, color: "#ffffff", ...SHADOW },
  field: { minWidth: 0, padding: 0, backgroundColor: "transparent" },
  centred: { textAlign: "center" },
  shrink: { flex: 1, minWidth: 0 },
  // flex h-10 items-center rounded-[13px] bg-white/10 px-3
  answerBox: { height: 40, justifyContent: "center", borderRadius: 13, backgroundColor: "rgba(255, 255, 255, 0.1)", paddingHorizontal: 12 },
  // relative mx-1 my-2 block h-2.5 rounded-full
  track: { marginHorizontal: 4, marginVertical: 8, height: 10, borderRadius: 5 },
  trackFill: { position: "absolute", left: 0, top: 0, bottom: 0, width: "66.667%", borderRadius: 5 },
  // h-7 w-7 rounded-[10px], centred on two thirds
  knob: { position: "absolute", left: "66.667%", top: 5, width: 28, height: 28, marginLeft: -14, marginTop: -14, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  knobStar: { fontSize: 16, color: "#0a0a0a" },
  // flex h-9 items-center justify-center rounded-[11px] bg-white/10
  addBox: { height: 36, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "rgba(255, 255, 255, 0.1)" },
  // flex h-10 items-center justify-between gap-2 rounded-[12px] px-3, border ink/40
  ends: { height: 40, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12 },
  // flex h-10 items-center gap-2 rounded-[13px] px-3, border ink/40
  option: { height: 40, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 13, borderWidth: 1, paddingHorizontal: 12 },
  // flex h-7 w-7 rounded-[9px] text-sm font-black
  tick: { width: 28, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: "#16a34a" },
  tickText: { fontSize: 14, fontFamily: family.extrabold },
  remove: { width: 28, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center", opacity: 0.7 },
  removeSmall: { width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center", opacity: 0.7 },
  // flex h-9 items-center justify-center gap-1.5 rounded-[11px]
  addOption: { height: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 11 },
});
