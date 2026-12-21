import { tolerate } from "@hypefy/core/query";
import { readLayers, isHypeMeter, type PollPayload, type QuestionPayload, type QuizPayload, type ShowLayer } from "@hypefy/core/show-layers";
import { NO_RESULTS, isMissingFunction, isResultKind, readStickerResults, type ResultKind, type StickerResults } from "@hypefy/core/show-results";

/**
 * Who did what on your own Show, from the phone: the web's
 * ShowResultsSheet (src/components/shows/ShowResultsSheet.tsx) and its
 * answers page (src/app/(app)/shows/[showId]/answers/page.tsx). Every
 * function takes its client, so the tests drive them.
 *
 * Author only, by RLS: show_sticker_results and show_answers return the
 * author's rows (or the asker's own), so a stranger gets nothing back.
 */

type Answer = { data: unknown; error: unknown };
type Chain = PromiseLike<Answer> & {
  select(columns: string): Chain;
  eq(column: string, value: string): Chain;
  order(column: string, opts: { ascending: boolean }): Chain;
  limit(n: number): Chain;
  maybeSingle(): PromiseLike<Answer>;
};
export type ResultsClient = {
  from(table: string): Chain;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer>;
};

export type ResultsState = { state: "ready" | "unavailable"; results: StickerResults };

/**
 * The sheet's one read. Before 0194 the function is not there and the sheet
 * says so; any other refusal is nothing to show, as on the web.
 */
export async function loadResults(client: ResultsClient, showId: string): Promise<ResultsState> {
  const res = await client.rpc("show_sticker_results", { p_show_id: showId });
  if (res.error) return { state: isMissingFunction(res.error) ? "unavailable" : "ready", results: NO_RESULTS };
  return { state: "ready", results: readStickerResults(res.data) };
}

/** The sections, in layer order: every sticker somebody can answer. */
export function resultSections(layers: ShowLayer[]): ShowLayer[] {
  return layers.filter((l) => isResultKind(l.type));
}

/** A layer's own prompt, for its heading (the web's heading()). */
export function resultHeading(layer: ShowLayer): string {
  const p = layer.payload as unknown as Record<string, unknown>;
  const words = p.question ?? p.prompt ?? p.title;
  return typeof words === "string" && words.trim() !== "" ? words : "Untitled";
}

/** A poll's or quiz's options, so a choice reads as a word. */
export function resultOptions(layer: ShowLayer): string[] {
  if (layer.type === "poll") return (layer.payload as PollPayload).options ?? [];
  if (layer.type === "quiz") return (layer.payload as QuizPayload).options ?? [];
  return [];
}

export const KIND_WORD: Record<ResultKind, string> = {
  poll: "Poll",
  quiz: "Quiz",
  slider: "Hype slider",
  countdown: "Countdown",
  question: "Question",
  addyours: "Add yours",
};

/** "Poll · 3", or "Hype meter" for a slider placed as a meter. */
export function sectionLine(layer: ShowLayer, kind: ResultKind, count: number): string {
  return `${isHypeMeter(layer) ? "Hype meter" : KIND_WORD[kind]}${count > 0 ? ` · ${count}` : ""}`;
}

export const RESULTS_WORDS = {
  title: "Results",
  emptyTitle: "Nothing to count",
  emptyText: "This Show carries no sticker anybody can answer.",
  unavailable: "The counts are on the stickers themselves. Names appear here after the next database update.",
  readAnswers: "Read the answers",
  counting: "Counting…",
} as const;

/* ── The answers page ────────────────────────────────────────────────── */

export const ANSWER_COLUMNS = "id, layer_id, asker_id, body, created_at, profiles:asker_id(display_name, username, avatar_url, avatar_hue)";

export type AnswerRow = {
  id: string;
  layer_id: string;
  body: string;
  created_at: string;
  profiles: { display_name: string | null; username: string | null; avatar_url: string | null; avatar_hue: number | null } | null;
};
export type AnswersPage = {
  questions: { id: string; prompt: string; answers: AnswerRow[] }[];
  /** Answers to a question since taken off the Show: still somebody's words. */
  orphans: AnswerRow[];
};

/** Null when the Show is gone or isn't yours — the same answer, as on the web. */
export async function loadAnswers(client: ResultsClient, showId: string, me: string): Promise<AnswersPage | null> {
  const show = tolerate(await client.from("shows").select("id, user_id, layers, created_at").eq("id", showId).maybeSingle(), "answers show") as {
    user_id: string;
    layers: unknown;
  } | null;
  if (!show || show.user_id !== me) return null;
  const questions = readLayers(show.layers).filter((l) => l.type === "question");
  const rows = (tolerate(
    await client.from("show_answers").select(ANSWER_COLUMNS).eq("show_id", showId).order("created_at", { ascending: false }).limit(200),
    "show answers",
  ) ?? []) as AnswerRow[];
  const one = (r: AnswerRow): AnswerRow => ({ ...r, profiles: Array.isArray(r.profiles) ? (r.profiles[0] ?? null) : r.profiles });
  const all = rows.map(one);
  return {
    questions: questions.map((q) => ({ id: q.id, prompt: (q.payload as QuestionPayload).prompt, answers: all.filter((r) => r.layer_id === q.id) })),
    orphans: all.filter((r) => !questions.some((q) => q.id === r.layer_id)),
  };
}

/** "Nobody yet" / "1 answer" / "4 answers". */
export function answerCount(n: number): string {
  return n === 0 ? "Nobody yet" : `${n} ${n === 1 ? "answer" : "answers"}`;
}

export const ANSWERS_WORDS = {
  none: "This Show had no question sticker on it.",
  orphanTitle: "To a question you removed",
  orphanText: "The sticker is gone from the Show; what people wrote is not.",
} as const;
