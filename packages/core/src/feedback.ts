/**
 * Feedback: the private suggestion inbox (spec signed off 1 Dec 2026).
 *
 * Kept apart from reporting on purpose. A report is about someone else's
 * content and can end in a removal; feedback is about the app and acts on
 * nobody, so it has its own table, its own words and its own inbox.
 *
 * Only the web sends feedback for now. That is a deliberate exception to the
 * parity rule, approved by Naitik on 1 Dec 2026 ("web first"); the rules live
 * here rather than in the web component so the phone can call the same
 * function when it gets the form.
 *
 * Every function takes the client as an argument, so the tests drive them
 * with a fake rather than reading their source.
 */

export const FEEDBACK_KINDS = ["idea", "bug"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** What each kind is called on the form. */
export const FEEDBACK_LABELS: Record<FeedbackKind, string> = {
  idea: "Idea",
  bug: "Something's broken",
};

/** The database cuts anything longer; the form stops at the same number. */
export const MAX_FEEDBACK_LENGTH = 2000;

/** Inbox states, in the order the inbox offers them. */
export const FEEDBACK_STATUSES = ["new", "read", "done", "wont_do"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  new: "New",
  read: "Read",
  done: "Done",
  wont_do: "Won't do",
};

type Result = { data?: unknown; error: { code?: string; message?: string } | null };
export type FeedbackClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Result>;
};

export type FeedbackOutcome = { ok: true } | { ok: false; error: string };

/**
 * Sends one piece of feedback through `submit_feedback`.
 *
 * The server decides who sent it (auth.uid()), trims and caps the text and
 * rate-limits it; this refuses only what would certainly be refused, and
 * words the server's refusals so a person can act on them. Every error is
 * surfaced: a form that says "Sent" for feedback that never landed is the
 * swallowed-failure shape this project keeps finding.
 */
export async function submitFeedback(
  supabase: FeedbackClient,
  input: {
    kind: FeedbackKind | null;
    body: string;
    build?: string | null;
    platform?: "web" | "android" | null;
    userAgent?: string | null;
    fromPath?: string | null;
  },
): Promise<FeedbackOutcome> {
  if (!input.kind || !FEEDBACK_KINDS.includes(input.kind)) {
    return { ok: false, error: "Pick Idea or Something's broken." };
  }
  const body = input.body.trim();
  if (!body) return { ok: false, error: "Write something first." };

  const { error } = await supabase.rpc("submit_feedback", {
    p_kind: input.kind,
    p_body: body.slice(0, MAX_FEEDBACK_LENGTH),
    p_build: input.build ?? null,
    p_platform: input.platform ?? null,
    p_user_agent: input.userAgent ?? null,
    p_from_path: input.fromPath ?? null,
  });
  if (!error) return { ok: true };
  return { ok: false, error: feedbackErrorText(error) };
}

/** Turns a refusal from the server into words a person can act on. */
export function feedbackErrorText(error: { code?: string; message?: string }): string {
  const message = error.message ?? "";
  if (/rate limit/i.test(message)) {
    return "You've sent a lot of feedback today. Try again tomorrow.";
  }
  if (error.code === "42501" || /sign in/i.test(message)) {
    return "Sign in to send feedback.";
  }
  return "Couldn't send that. Try again.";
}
