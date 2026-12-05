import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  feedbackErrorText,
  MAX_FEEDBACK_LENGTH,
  submitFeedback,
  type FeedbackClient,
} from "@hypefy/core/feedback";

/**
 * The suggestion inbox's one write, driven with a fake client.
 *
 * Who may send, read and triage is enforced in the database and proven by
 * calling it: supabase/checks/0226_feedback (run.sh against a local
 * Postgres, every guarantee mutation-checked). These tests cover the client
 * side: what is sent, and that no refusal is ever shown as "Sent".
 */

type Call = { fn: string; args: Record<string, unknown> };
function fake(error: { code?: string; message?: string } | null = null) {
  const calls: Call[] = [];
  const client: FeedbackClient = {
    rpc(fn, args) {
      calls.push({ fn, args });
      return Promise.resolve({ data: error ? null : "id", error });
    },
  };
  return { client, calls };
}

describe("submitFeedback", () => {
  it("sends the kind, the trimmed text and the context to submit_feedback", async () => {
    const { client, calls } = fake();
    const out = await submitFeedback(client, {
      kind: "idea",
      body: "  Dark mode for Shows  ",
      build: "abc123",
      platform: "android",
      userAgent: "Pixel 8",
      fromPath: "/help",
    });
    expect(out).toEqual({ ok: true });
    expect(calls).toEqual([
      {
        fn: "submit_feedback",
        args: {
          p_kind: "idea",
          p_body: "Dark mode for Shows",
          p_build: "abc123",
          p_platform: "android",
          p_user_agent: "Pixel 8",
          p_from_path: "/help",
        },
      },
    ]);
  });

  it("sends no user id: the server decides who sent it", async () => {
    const { client, calls } = fake();
    await submitFeedback(client, { kind: "bug", body: "x" });
    expect(Object.keys(calls[0].args).some((k) => /^p_(user|uid|sender)(_id)?$/.test(k))).toBe(false);
  });

  it("cuts the text at the same length the database does", async () => {
    const { client, calls } = fake();
    await submitFeedback(client, { kind: "bug", body: "y".repeat(MAX_FEEDBACK_LENGTH + 50) });
    expect((calls[0].args.p_body as string).length).toBe(2000);
  });

  it("refuses without calling the server when there is nothing to send", async () => {
    const { client, calls } = fake();
    expect(await submitFeedback(client, { kind: "idea", body: "   " })).toEqual({
      ok: false,
      error: "Write something first.",
    });
    expect(await submitFeedback(client, { kind: null, body: "hi" })).toEqual({
      ok: false,
      error: "Pick Idea or Something's broken.",
    });
    expect(calls).toHaveLength(0);
  });

  it("never reports a refusal as sent", async () => {
    for (const error of [
      { message: "Rate limit exceeded for feedback, please slow down." },
      { code: "42501", message: "Sign in to send feedback." },
      { code: "500", message: "boom" },
    ]) {
      const { client } = fake(error);
      const out = await submitFeedback(client, { kind: "idea", body: "hello" });
      expect(out.ok, JSON.stringify(error)).toBe(false);
    }
  });
});

describe("feedbackErrorText", () => {
  it("words the rate limit so the person knows to wait", () => {
    expect(feedbackErrorText({ message: "Rate limit exceeded for feedback, please slow down." })).toBe(
      "You've sent a lot of feedback today. Try again tomorrow.",
    );
  });
  it("words a signed-out refusal", () => {
    expect(feedbackErrorText({ code: "42501", message: "Not authorised" })).toBe("Sign in to send feedback.");
  });
  it("falls back to a plain retry for anything else", () => {
    expect(feedbackErrorText({ code: "XX000", message: "connection reset" })).toBe("Couldn't send that. Try again.");
  });
});

describe("the database and the client agree", () => {
  // Strip SQL comments first: an assertion satisfied by a comment is the
  // comment/import trap.
  const sql = readFileSync("supabase/migrations/0226_feedback.sql", "utf8").replace(/--.*$/gm, "");

  it("caps the text at the length the client cuts to", () => {
    expect(sql).toMatch(/char_length\(body\) between 1 and 2000/);
    expect(sql).toMatch(/left\(btrim\(coalesce\(p_body, ''\)\), 2000\)/);
    expect(MAX_FEEDBACK_LENGTH).toBe(2000);
  });

  it("accepts exactly the kinds the client offers", () => {
    expect(sql).toMatch(/kind in \('idea', 'bug'\)/);
  });
});
