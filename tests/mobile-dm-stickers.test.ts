import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  answerDmQuestion,
  answerDmQuiz,
  pollTicks,
  pollUndo,
  setDmSlider,
  sliderValue,
  votePoll,
} from "../apps/mobile/src/messages/dm-stickers";

/**
 * Polls, quizzes, Hype sliders, questions and countdowns in a DM on the
 * phone (24 Dec 2026). Live has one of each (27 Nov); the phone drew every
 * one as "Sent a poll — open it on the web".
 */

/** Comments out, so an assertion cannot be met by one (strip block before line, as the comment trap says). */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function rpcDb(reply: { data?: unknown; error?: unknown } = {}) {
  const calls: [string, Record<string, unknown>][] = [];
  return {
    calls,
    client: {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push([fn, args]);
        return { data: reply.data ?? null, error: reply.error ?? null };
      },
    },
  };
}

describe("the calls a card makes", () => {
  it("votes on a poll through cast_poll_vote", async () => {
    const f = rpcDb();
    expect(await votePoll(f.client, "m1", 2)).toEqual({ ok: true, value: undefined });
    expect(f.calls).toEqual([["cast_poll_vote", { p_message_id: "m1", p_choice: 2 }]]);
  });

  it("hands back the server's words when a vote is refused, as the web's toast does", async () => {
    const f = rpcDb({ error: { message: "poll closed" } });
    expect(await votePoll(f.client, "m1", 0)).toEqual({ ok: false, problem: "poll closed" });
  });

  it("answers a quiz and keeps the answer the server says stands", async () => {
    const f = rpcDb({ data: { mine: 1 } });
    expect(await answerDmQuiz(f.client, "m1", 3)).toEqual({ ok: true, value: 1 });
    expect(f.calls).toEqual([["answer_dm_quiz", { p_message_id: "m1", p_choice: 3 }]]);
  });

  it("falls back to the tap when the server names no answer", async () => {
    const f = rpcDb({ data: null });
    expect(await answerDmQuiz(f.client, "m1", 3)).toEqual({ ok: true, value: 3 });
  });

  it("words a rate limit as slow down, anything else as not saved", async () => {
    expect(await answerDmQuiz(rpcDb({ error: { code: "23514" } }).client, "m1", 0)).toEqual({
      ok: false,
      problem: "Slow down a moment",
    });
    expect(await setDmSlider(rpcDb({ error: { code: "42501" } }).client, "m1", 40)).toEqual({
      ok: false,
      problem: "Couldn't save that",
    });
  });

  it("records the slider where it was let go", async () => {
    const f = rpcDb();
    expect(await setDmSlider(f.client, "m1", 73)).toEqual({ ok: true, value: undefined });
    expect(f.calls).toEqual([["set_dm_slider", { p_message_id: "m1", p_value: 73 }]]);
  });

  it("sends a question's answer trimmed, and nothing for an empty one", async () => {
    const f = rpcDb();
    expect(await answerDmQuestion(f.client, "m1", "  pizza  ")).toEqual({ ok: true, value: "pizza" });
    expect(f.calls).toEqual([["answer_dm_question", { p_message_id: "m1", p_body: "pizza" }]]);
    const g = rpcDb();
    expect((await answerDmQuestion(g.client, "m1", "   ")).ok).toBe(false);
    expect(g.calls).toEqual([]);
  });
});

describe("poll ticks", () => {
  it("replaces the tick on a single-choice poll and adds on a multi", () => {
    expect([...pollTicks(new Set([0]), 2, false)]).toEqual([2]);
    expect([...pollTicks(new Set([0]), 2, true)].sort()).toEqual([0, 2]);
  });

  it("takes a tick back when its option is pressed again", () => {
    expect([...pollTicks(new Set([1]), 1, false)]).toEqual([]);
  });

  it("puts back exactly what was there after a refusal", () => {
    // Had it: a refused un-tick puts it back. Didn't: a refused tick takes it off.
    expect([...pollUndo(new Set(), 1, true)]).toEqual([1]);
    expect([...pollUndo(new Set([1]), 1, false)]).toEqual([]);
    // Twice in a row stays put, rather than flipping back and forth.
    expect([...pollUndo(pollUndo(new Set(), 1, true), 1, true)]).toEqual([1]);
  });
});

describe("the slider's value under a finger", () => {
  it("reads across the track and clamps at the ends", () => {
    expect(sliderValue(50, 200)).toBe(25);
    expect(sliderValue(-10, 200)).toBe(0);
    expect(sliderValue(260, 200)).toBe(100);
  });

  it("sits in the middle before the track has a width", () => {
    expect(sliderValue(30, 0)).toBe(50);
  });
});

describe("the thread draws the cards", () => {
  const thread = code("apps/mobile/app/messages/[id].tsx");
  const cards = code("apps/mobile/src/messages/StickerCards.tsx");

  it("reads polls and stickers with core's readers", () => {
    const body = thread.slice(thread.indexOf("function asCard("), thread.indexOf("type CardsView"));
    expect(body).toMatch(/readPoll\(shape\)/);
    expect(body).toMatch(/readChatSticker\(shape\)/);
  });

  it("draws a card before the bubble that says open it on the web", () => {
    const bubble = thread.slice(thread.indexOf("function Bubble("));
    const card = bubble.indexOf("<PollCard");
    const sticker = bubble.indexOf("<StickerCard");
    const fallback = bubble.indexOf("open it on the web");
    expect(card).toBeGreaterThan(0);
    expect(sticker).toBeGreaterThan(0);
    expect(card).toBeLessThan(fallback);
    expect(sticker).toBeLessThan(fallback);
    expect(bubble.slice(0, card)).toMatch(/const interactive = !gone && cards \? asCard\(message\) : null;/);
  });

  it("puts the time under a card, as the web does for polls and stickers", () => {
    const fn = thread.slice(thread.indexOf("function TIME_BELOW_HERE("), thread.indexOf("type PackView"));
    expect(fn).toMatch(/if \(asCard\(m\)\) return true;/);
  });

  it("tells a group card how many members there are, and a direct chat two", () => {
    expect(thread).toMatch(/memberCount: header\.isGroup \? header\.memberCount : 2/);
  });

  it("sends each answer through its call, not straight to the client", () => {
    expect(cards).toMatch(/await votePoll\(supabase as never, messageId, i\)/);
    expect(cards).toMatch(/await answerDmQuiz\(supabase as never, messageId, i\)/);
    expect(cards).toMatch(/await setDmSlider\(supabase as never, messageId, v\)/);
    expect(cards).toMatch(/await answerDmQuestion\(supabase as never, messageId, draft\)/);
    expect(cards).not.toMatch(/\.rpc\(/);
  });

  it("opens who answered from core's results read", () => {
    expect(cards).toMatch(/readStickerResults\(supabase as never, messageId\)/);
  });
});

describe("the cards say what the web's say", () => {
  const web = readFileSync("src/components/messages/ChatStickers.tsx", "utf8") + readFileSync("src/components/messages/PollBubble.tsx", "utf8");
  const phone = readFileSync("apps/mobile/src/messages/StickerCards.tsx", "utf8");
  const words = [
    "Tap an answer. The counts show once you do.",
    "You got it right.",
    "Not that one. The right answer is marked.",
    "Drag the star and let go.",
    "Type your answer…",
    "Change your answer",
    "Nobody else sees it.",
    "Counts down live. Ends ",
    "Who voted · your poll",
    "Who answered · your quiz",
    "Who moved it · your slider",
    "Answers · your question",
    "Nobody has answered yet.",
    "Only you can open this. Everyone else sees the counts.",
    "The counts are on the card. Names appear here after the next database update.",
    "Pick any · ",
    " · you asked",
    "See who",
    "Hype slider",
  ];
  for (const w of words) {
    it(`both say "${w}"`, () => {
      expect(web).toContain(w);
      expect(phone).toContain(w);
    });
  }
});
