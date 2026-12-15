import { stickerError } from "@hypefy/core/show-stickers";
import type { ShowLayer } from "@hypefy/core/show-layers";

/**
 * The server calls behind a Show's poll and question stickers, the same
 * ones the web's ShowPoll, ShowQuestion and ShowViewer make. Each takes its
 * client as an argument so the tests drive it.
 */

/** What the server knows about one poll on this Show (web PollState). */
export type PollState = { tally: number[]; voters: number; mine: number | null };

export type AnswerClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  from(table: "show_answers"): {
    select(columns: "layer_id, body"): {
      eq(column: "show_id", value: string): {
        eq(column: "asker_id", value: string): PromiseLike<{ data: unknown; error: unknown }>;
      };
    };
  };
};

/** Whether a Show carries a poll or a quiz, the two the tallies cover. */
export function hasTallied(layers: readonly ShowLayer[]): boolean {
  return layers.some((l) => l.type === "poll" || l.type === "quiz");
}

/** Whether a Show carries a question, so your own answers are worth reading. */
export function hasQuestion(layers: readonly ShowLayer[]): boolean {
  return layers.some((l) => l.type === "question");
}

/** Every poll's counts and your vote, in one call for the whole Show. */
export async function loadTallies(client: AnswerClient, showId: string): Promise<Record<string, PollState>> {
  const { data, error } = await client.rpc("show_poll_tallies", { p_show_id: showId });
  if (error || !data || typeof data !== "object") return {};
  return data as Record<string, PollState>;
}

/**
 * What you answered each question, newest last so newest wins, read
 * straight from the table: its RLS returns only the asker's own rows (and
 * the author's), as the web's viewer reads it.
 */
export async function loadMyAnswers(client: AnswerClient, showId: string, viewerId: string | null): Promise<Record<string, string>> {
  if (!viewerId) return {};
  const { data, error } = await client.from("show_answers").select("layer_id, body").eq("show_id", showId).eq("asker_id", viewerId);
  if (error || !Array.isArray(data)) return {};
  const mine: Record<string, string> = {};
  for (const row of data as { layer_id: string; body: string }[]) mine[row.layer_id] = row.body;
  return mine;
}

/** The poll seeded from the server's answer, fitted to this poll's options (web ShowPoll's seed). */
export function pollSeed(state: PollState | undefined, options: number): PollState {
  return {
    tally: state?.tally?.length === options ? state.tally : Array.from({ length: options }, () => 0),
    voters: state?.voters ?? 0,
    mine: state?.mine ?? null,
  };
}

/**
 * A vote, as the web casts it: tapping the option you chose takes it back.
 * The tick is optimistic (`chosen`), the counts are the server's.
 */
export async function castVote(
  client: AnswerClient,
  showId: string,
  layerId: string,
  index: number,
  now: PollState,
): Promise<{ ok: true; state: PollState } | { ok: false; problem: string | null }> {
  const { data, error } = await client.rpc("cast_show_vote", { p_show_id: showId, p_layer_id: layerId, p_choice: index });
  if (error) return { ok: false, problem: stickerError(error) };
  const answer = data as { tally?: number[]; voters?: number } | null;
  return {
    ok: true,
    state: {
      tally: Array.isArray(answer?.tally) ? answer.tally : now.tally,
      voters: typeof answer?.voters === "number" ? answer.voters : now.voters,
      mine: chosen(now.mine, index),
    },
  };
}

/** What your vote becomes after a tap on `index`. */
export function chosen(was: number | null, index: number): number | null {
  return was === index ? null : index;
}

/** Your answer to a question, for its author's eyes only. Blank sends nothing. */
export async function sendAnswer(
  client: AnswerClient,
  showId: string,
  layerId: string,
  body: string,
): Promise<{ ok: true } | { ok: false; problem: string | null }> {
  const text = body.trim();
  if (!text) return { ok: false, problem: null };
  const { error } = await client.rpc("answer_show_question", { p_show_id: showId, p_layer_id: layerId, p_body: text });
  return error ? { ok: false, problem: stickerError(error) } : { ok: true };
}
