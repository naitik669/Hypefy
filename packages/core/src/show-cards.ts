import { MIN_POLL_OPTIONS, tidyOptions } from "./chat-poll";
import type {
  AddYoursPayload,
  CountdownPayload,
  PollPayload,
  QuestionPayload,
  QuizPayload,
  ShowLayer,
  SliderPayload,
} from "./show-layers";

/*
 * The rules for a Show's cards — the stickers written on the sticker
 * itself (poll, question, quiz, slider, countdown, Add yours): what one
 * starts as, what is missing, and how it is kept. Moved from the web's
 * CardEditor (17 Dec 2026) so the phone's card editor uses the same rules.
 */

/** The layers written on the sticker itself rather than in a sheet. */
export const CARD_TYPES = ["poll", "question", "quiz", "slider", "countdown", "addyours"] as const;
export type CardType = (typeof CARD_TYPES)[number];
export type CardLayer = ShowLayer & { type: CardType };
export type CardPayload = PollPayload | QuestionPayload | QuizPayload | SliderPayload | CountdownPayload | AddYoursPayload;

export function isCardType(type: string): type is CardType {
  return (CARD_TYPES as readonly string[]).includes(type);
}

export function isCard(layer: ShowLayer | null): layer is CardLayer {
  return !!layer && (CARD_TYPES as readonly string[]).includes(layer.type);
}

/** What each card starts as when it is placed: blank, to be written on. */
export function blankCard(type: CardType, now = Date.now()): CardPayload {
  switch (type) {
    case "poll":
      return { question: "", options: ["", ""] };
    case "quiz":
      return { question: "", options: ["", ""], answer: -1 };
    case "question":
      return { prompt: "" };
    case "slider":
      return { prompt: "How hyped are you?" };
    case "countdown":
      // Tomorrow at this hour: a real time to change, not an empty field.
      return { title: "", at: new Date(now + 24 * 3600_000).toISOString() };
    case "addyours":
      return { prompt: "" };
  }
}

/** A quiz's options with blanks taken out, and where its answer ends up. */
function quizKept(quiz: QuizPayload): { options: string[]; answer: number } {
  const options: string[] = [];
  let answer = -1;
  quiz.options.forEach((o, i) => {
    if (!o.trim()) return;
    if (i === quiz.answer) answer = options.length;
    options.push(o.trim());
  });
  return { options, answer };
}

/**
 * Whether what has been written is a sticker yet, and if not, what is
 * missing — said under it rather than silently refusing Done.
 */
export function cardProblem(layer: CardLayer, now = Date.now()): string | null {
  switch (layer.type) {
    case "question":
      return (layer.payload as QuestionPayload).prompt.trim() ? null : "Write what you're asking.";
    case "slider":
      return (layer.payload as SliderPayload).prompt.trim() ? null : "Write what they're rating.";
    case "addyours":
      return (layer.payload as AddYoursPayload).prompt.trim() ? null : "Write the prompt.";
    case "countdown": {
      const c = layer.payload as CountdownPayload;
      if (!c.title.trim()) return "Name what's coming.";
      if (!(Date.parse(c.at) > now)) return "Pick a time that hasn't happened yet.";
      return null;
    }
    case "quiz": {
      const quiz = layer.payload as QuizPayload;
      if (!quiz.question.trim()) return "Write the question.";
      const kept = quizKept(quiz);
      if (kept.options.length < MIN_POLL_OPTIONS) return "Give it at least two options.";
      if (tidyOptions(kept.options).length !== kept.options.length) return "Make the options different from each other.";
      if (kept.answer < 0) return "Tap ✓ next to the right answer.";
      return null;
    }
    case "poll": {
      const poll = layer.payload as PollPayload;
      if (!poll.question.trim()) return "Write the question.";
      if (tidyOptions(poll.options).length < MIN_POLL_OPTIONS) return "Give it at least two different options.";
      return null;
    }
  }
}

/** Nothing written at all: Done takes the sticker away again. */
export function cardIsBlank(layer: CardLayer): boolean {
  switch (layer.type) {
    case "question":
      return !(layer.payload as QuestionPayload).prompt.trim();
    case "addyours":
      return !(layer.payload as AddYoursPayload).prompt.trim();
    case "slider":
      return !(layer.payload as SliderPayload).prompt.trim();
    case "countdown":
      return !(layer.payload as CountdownPayload).title.trim();
    case "poll":
    case "quiz": {
      const poll = layer.payload as PollPayload;
      return !poll.question.trim() && poll.options.every((o) => !o.trim());
    }
  }
}

/** The payload as it is kept once Done is pressed: trimmed, no blanks or repeats. */
export function tidyCard(layer: CardLayer): CardLayer {
  switch (layer.type) {
    case "question":
      return { ...layer, payload: { prompt: (layer.payload as QuestionPayload).prompt.trim() } };
    case "slider":
      return { ...layer, payload: { prompt: (layer.payload as SliderPayload).prompt.trim() } };
    case "addyours":
      return { ...layer, payload: { prompt: (layer.payload as AddYoursPayload).prompt.trim() } };
    case "countdown": {
      const c = layer.payload as CountdownPayload;
      return { ...layer, payload: { title: c.title.trim(), at: new Date(c.at).toISOString() } };
    }
    case "quiz": {
      const quiz = layer.payload as QuizPayload;
      return { ...layer, payload: { question: quiz.question.trim(), ...quizKept(quiz) } };
    }
    case "poll": {
      const poll = layer.payload as PollPayload;
      return {
        ...layer,
        payload: {
          question: poll.question.trim(),
          options: tidyOptions(poll.options),
          ...(poll.style && poll.style !== "rows" ? { style: poll.style } : {}),
        },
      };
    }
  }
}

