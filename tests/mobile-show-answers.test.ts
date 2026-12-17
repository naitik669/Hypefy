import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  castVote,
  chosen,
  hasQuestion,
  hasTallied,
  loadMyAnswers,
  loadTallies,
  pollSeed,
  sendAnswer,
} from "../apps/mobile/src/shows/answer";
import type { ShowLayer, LayerType } from "../packages/core/src/show-layers";

/**
 * Polls and questions on a Show, answered from the phone with the web's
 * calls and the web's sizes. The calls are driven; the sizes, in JSX, are
 * read against src/components/shows/ShowPoll.tsx.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "{}")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

type Call = { fn: string; args: Record<string, unknown> };

function fake(rpc: Record<string, { data: unknown; error: unknown }>, rows: { data: unknown; error: unknown } = { data: [], error: null }) {
  const calls: Call[] = [];
  const reads: string[][] = [];
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve(rpc[fn] ?? { data: null, error: null });
    },
    from(table: string) {
      const q: string[] = [table];
      reads.push(q);
      return {
        select(cols: string) {
          q.push(`select ${cols}`);
          return {
            eq(c1: string, v1: string) {
              q.push(`${c1}=${v1}`);
              return {
                eq(c2: string, v2: string) {
                  q.push(`${c2}=${v2}`);
                  return Promise.resolve(rows);
                },
              };
            },
          };
        },
      };
    },
  };
  return { client: client as never, calls, reads };
}

const layer = (type: LayerType): ShowLayer => ({ id: type, type, x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload: {} }) as ShowLayer;

describe("what is loaded for a Show", () => {
  it("tallies only for polls and quizzes, answers only for questions", () => {
    expect(hasTallied([layer("poll")])).toBe(true);
    expect(hasTallied([layer("quiz")])).toBe(true);
    expect(hasTallied([layer("question"), layer("text")])).toBe(false);
    expect(hasQuestion([layer("question")])).toBe(true);
    expect(hasQuestion([layer("poll")])).toBe(false);
  });

  it("the tallies are one call for the whole Show", async () => {
    const state = { a: { tally: [1, 2], voters: 3, mine: 1 } };
    const f = fake({ show_poll_tallies: { data: state, error: null } });
    expect(await loadTallies(f.client, "s1")).toEqual(state);
    expect(f.calls).toEqual([{ fn: "show_poll_tallies", args: { p_show_id: "s1" } }]);
  });

  it("a refused tallies call is no counts, not a crash", async () => {
    const f = fake({ show_poll_tallies: { data: null, error: { message: "no" } } });
    expect(await loadTallies(f.client, "s1")).toEqual({});
  });

  it("your own answers, by the asker's id, newest winning", async () => {
    const f = fake({}, { data: [{ layer_id: "q", body: "old" }, { layer_id: "q", body: "new" }, { layer_id: "r", body: "x" }], error: null });
    expect(await loadMyAnswers(f.client, "s1", "me")).toEqual({ q: "new", r: "x" });
    expect(f.reads).toEqual([["show_answers", "select layer_id, body", "show_id=s1", "asker_id=me"]]);
  });

  it("signed out reads nothing", async () => {
    const f = fake({});
    expect(await loadMyAnswers(f.client, "s1", null)).toEqual({});
    expect(f.reads).toHaveLength(0);
  });
});

describe("a vote", () => {
  it("the seed fits the poll: a tally of the wrong length is zeros", () => {
    expect(pollSeed({ tally: [1, 2, 3], voters: 6, mine: 0 }, 2)).toEqual({ tally: [0, 0], voters: 6, mine: 0 });
    expect(pollSeed(undefined, 3)).toEqual({ tally: [0, 0, 0], voters: 0, mine: null });
    expect(pollSeed({ tally: [4, 1], voters: 5, mine: null }, 2)).toEqual({ tally: [4, 1], voters: 5, mine: null });
  });

  it("is cast with the web's call, and the counts are the server's", async () => {
    const f = fake({ cast_show_vote: { data: { tally: [3, 1], voters: 4 }, error: null } });
    const out = await castVote(f.client, "s1", "p", 0, { tally: [2, 1], voters: 3, mine: null });
    expect(f.calls).toEqual([{ fn: "cast_show_vote", args: { p_show_id: "s1", p_layer_id: "p", p_choice: 0 } }]);
    expect(out).toEqual({ ok: true, state: { tally: [3, 1], voters: 4, mine: 0 } });
  });

  it("a second tap on your choice takes it back", async () => {
    expect(chosen(1, 1)).toBeNull();
    expect(chosen(1, 0)).toBe(0);
    expect(chosen(null, 2)).toBe(2);
    const f = fake({ cast_show_vote: { data: { tally: [0, 0], voters: 0 }, error: null } });
    const out = await castVote(f.client, "s1", "p", 1, { tally: [0, 1], voters: 1, mine: 1 });
    expect(out).toEqual({ ok: true, state: { tally: [0, 0], voters: 0, mine: null } });
  });

  it("an answer without counts keeps the ones on screen", async () => {
    const f = fake({ cast_show_vote: { data: null, error: null } });
    const out = await castVote(f.client, "s1", "p", 0, { tally: [2, 1], voters: 3, mine: null });
    expect(out).toEqual({ ok: true, state: { tally: [2, 1], voters: 3, mine: 0 } });
  });

  it("a refusal says so in the web's words", async () => {
    const limited = fake({ cast_show_vote: { data: null, error: { code: "23514" } } });
    expect(await castVote(limited.client, "s1", "p", 0, { tally: [0], voters: 0, mine: null })).toEqual({ ok: false, problem: "Slow down a moment" });
    const broke = fake({ cast_show_vote: { data: null, error: { message: "x" } } });
    expect(await castVote(broke.client, "s1", "p", 0, { tally: [0], voters: 0, mine: null })).toEqual({ ok: false, problem: "Couldn't save that" });
  });
});

describe("an answer", () => {
  it("goes trimmed, with the web's call", async () => {
    const f = fake({});
    expect(await sendAnswer(f.client, "s1", "q", "  hello  ")).toEqual({ ok: true });
    expect(f.calls).toEqual([{ fn: "answer_show_question", args: { p_show_id: "s1", p_layer_id: "q", p_body: "hello" } }]);
  });

  it("a blank one sends nothing", async () => {
    const f = fake({});
    expect(await sendAnswer(f.client, "s1", "q", "   ")).toEqual({ ok: false, problem: null });
    expect(f.calls).toHaveLength(0);
  });

  it("a refused one is not left looking sent", async () => {
    const f = fake({ answer_show_question: { data: null, error: { message: "x" } } });
    expect(await sendAnswer(f.client, "s1", "q", "hi")).toEqual({ ok: false, problem: "Couldn't save that" });
  });
});

describe("the faces are the web's", () => {
  const WEB = code("src/components/shows/ShowPoll.tsx");
  const PHONE = code("apps/mobile/src/shows/PollSticker.tsx");

  const cases: [string, RegExp, RegExp][] = [
    // 17 Dec 2026: the width became a prop defaulting to 236, as the web's
    // is, so the card editor can draw the poll at the card's own width.
    ["card width", /width = 236,/, /width = 236,[\s\S]*style=\{\{ gap: 8, width \}\}/],
    ["question size", /fontSize: 14, lineHeight: 1\.3/, /ink\(look\.title, 14, \{ lineHeight: 14 \* 1\.3 \}\)/],
    ["rows", /minHeight: 40, padding: "0 10px 0 8px", borderRadius: 12/, /minHeight: 40, paddingLeft: 8, paddingRight: 10, borderRadius: 12/],
    ["versus tiles", /minHeight: n <= 2 \? 96 : n <= 4 \? 70 : 56,\s*padding: 10,\s*borderRadius: 14/, /minHeight: n <= 2 \? 96 : n <= 4 \? 70 : 56/],
    ["versus percent", /\{percent\(i, 24\)\}/, /\{percent\(i, 24\)\}/],
    ["OR badge", /width: 28,\s*height: 28,/, /width: 28,\s*height: 28,/],
    ["split bar", /height: 14,\s*borderRadius: 8,/, /height: 14, borderRadius: 8/],
    ["split rows", /minHeight: 36,\s*padding: "0 6px",\s*borderRadius: 11/, /minHeight: 36, paddingHorizontal: 6, borderRadius: 11/],
    ["columns", /height: 118,\s*padding: "7px 3px",\s*borderRadius: 12/, /height: 118, paddingVertical: 7, paddingHorizontal: 3, borderRadius: 12/],
    ["chip", /width: 22,\s*height: 22,\s*borderRadius: 7,/, /width: 22, height: 22, borderRadius: 7/],
    ["footer", /fontSize: 10\.5,\s*fontWeight: 700,\s*letterSpacing: "0\.1em"/, /ink\(look\.sub, 10\.5, \{ fontFamily: family\.bold, letterSpacing: 1\.05/],
    ["question box", /gap: 10, width: 230/, /gap: 10, width: 230/],
    ["answer field", /maxLength=\{300\}/, /maxLength=\{300\}/],
    ["send button", /width: 36,\s*height: 36,/, /send: \{ width: 36, height: 36,/],
  ];
  for (const [name, web, phone] of cases) {
    it(name, () => {
      expect(WEB).toMatch(web);
      expect(PHONE).toMatch(phone);
    });
  }

  it("the words are the web's", () => {
    for (const words of ['"Tap to answer"', '"Your poll"', '"Tap again to undo"', "Sent — only they see it.", "Change it", '"Type something…"']) {
      expect(WEB).toContain(words);
      expect(PHONE).toContain(words);
    }
  });

  it("the counts show only once you have answered, or to the author", () => {
    expect(PHONE).toMatch(/const show = revealed\(isAuthor, mine\);/);
    expect(PHONE).toMatch(/if \(busy \|\| isAuthor\) return;/);
  });

  it("a refused vote puts your choice back", () => {
    expect(PHONE).toMatch(/if \(!result\.ok\) \{\s*setHeld\(\{ value: now, seed: next\.seed \}\);\s*setProblem\(result\.problem\);/);
  });
});

describe("the viewer feeds them", () => {
  const VIEWER = code("apps/mobile/app/shows/[showId].tsx");
  const STACK = code("apps/mobile/src/shows/LayerStack.tsx");

  it("loads tallies and answers only for a Show that has them", () => {
    expect(VIEWER).toMatch(/hasTallied\(show\.layers\) \? loadTallies\(supabase as never, show\.id\) : Promise\.resolve\(\{\}\)/);
    expect(VIEWER).toMatch(/hasQuestion\(show\.layers\) \? loadMyAnswers\(supabase as never, show\.id, viewerId\) : Promise\.resolve\(\{\}\)/);
  });

  it("the author is the Show's own", () => {
    expect(VIEWER).toMatch(/isAuthor: viewerId === show\.user_id/);
  });

  it("typing an answer holds the Show", () => {
    expect(STACK).toMatch(/hold\.current\?\.\(open !== null \|\| typing\);/);
    expect(STACK).toMatch(/onTyping=\{setTyping\}/);
  });
});
