import { stickerError } from "@hypefy/core/show-stickers";

/**
 * The server calls behind a poll, quiz, Hype slider and question in a
 * conversation: the same ones the web's PollBubble and ChatStickers make
 * (cast_poll_vote, answer_dm_quiz, set_dm_slider, answer_dm_question).
 * Each takes its client so the tests drive it. A countdown takes no
 * answers, so it has nothing here.
 *
 * Reading your own vote or answer is core's (chat-poll-votes,
 * chat-sticker-answers), shared with the web as it stands.
 */

type Rpc = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

export type Sent<T = undefined> = { ok: true; value: T } | { ok: false; problem: string };

/**
 * Your ticks after pressing option `i`, before the server answers.
 *
 * As PollBubble's choose(): pressing a ticked option takes it back; on a
 * single-choice poll a new tick replaces the old one.
 */
export function pollTicks(prev: ReadonlySet<number>, i: number, multi: boolean): Set<number> {
  const next = new Set(prev);
  if (prev.has(i)) next.delete(i);
  else {
    if (!multi) next.clear();
    next.add(i);
  }
  return next;
}

/**
 * Your ticks put back after a refused vote: exactly what was there, not
 * inverted again, so two failures in a row cannot leave it inverted twice.
 */
export function pollUndo(prev: ReadonlySet<number>, i: number, had: boolean): Set<number> {
  const next = new Set(prev);
  if (had) next.add(i);
  else next.delete(i);
  return next;
}

/**
 * A vote on a poll. The server's own words come back on a refusal, as the
 * web shows them (PollBubble passes error.message to the toast).
 */
export async function votePoll(db: Rpc, messageId: string, choice: number): Promise<Sent> {
  const { error } = await db.rpc("cast_poll_vote", { p_message_id: messageId, p_choice: choice });
  if (error) {
    const message = (error as { message?: unknown }).message;
    return { ok: false, problem: typeof message === "string" && message ? message : "Couldn't save that" };
  }
  return { ok: true, value: undefined };
}

/**
 * A quiz answer. Final, so the server's answer is the one that stands: if
 * one was already recorded from another device, that comes back as `mine`
 * and is what the card marks, not the tap.
 */
export async function answerDmQuiz(db: Rpc, messageId: string, choice: number): Promise<Sent<number>> {
  const { data, error } = await db.rpc("answer_dm_quiz", { p_message_id: messageId, p_choice: choice });
  const failed = stickerError(error);
  if (failed) return { ok: false, problem: failed };
  const got = (data as { mine?: unknown } | null)?.mine;
  return { ok: true, value: typeof got === "number" ? got : choice };
}

/** Where the star was let go, 0–100. */
export async function setDmSlider(db: Rpc, messageId: string, value: number): Promise<Sent> {
  const { error } = await db.rpc("set_dm_slider", { p_message_id: messageId, p_value: value });
  const failed = stickerError(error);
  return failed ? { ok: false, problem: failed } : { ok: true, value: undefined };
}

/** An answer to a question, trimmed; nothing is sent for an empty one. */
export async function answerDmQuestion(db: Rpc, messageId: string, body: string): Promise<Sent<string>> {
  const words = body.trim();
  if (!words) return { ok: false, problem: "Type your answer first" };
  const { error } = await db.rpc("answer_dm_question", { p_message_id: messageId, p_body: words });
  const failed = stickerError(error);
  return failed ? { ok: false, problem: failed } : { ok: true, value: words };
}

/** The slider's value under a finger `x` across a track `width` wide. */
export function sliderValue(x: number, width: number): number {
  if (!(width > 0)) return 50;
  return Math.round(Math.min(100, Math.max(0, (x / width) * 100)));
}
