import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import type { ShowLayer } from "@hypefy/core/show-layers";
import {
  ANSWERS_WORDS,
  ANSWER_COLUMNS,
  KIND_WORD,
  RESULTS_WORDS,
  answerCount,
  loadAnswers,
  loadResults,
  resultHeading,
  resultOptions,
  resultSections,
  sectionLine,
  type ResultsClient,
} from "../apps/mobile/src/shows/results";

/**
 * Results and answers on your own Show, on the phone (21 Dec 2026): the
 * web's ShowResultsSheet and /shows/[showId]/answers. Driven; screens read.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}
const flat = (s: string) => s.replace(/\s+/g, " ");
const WEB_SHEET = flat(readFileSync("src/components/shows/ShowResultsSheet.tsx", "utf8"));
const WEB_ANSWERS = flat(readFileSync("src/app/(app)/shows/[showId]/answers/page.tsx", "utf8"));

type Reply = { data: unknown; error: unknown };
function fake(replies: Record<string, Reply[]> = {}, rpcReply: Reply = { data: null, error: null }) {
  const steps: string[] = [];
  const rpcs: [string, Record<string, unknown>][] = [];
  const chain = (table: string) => {
    const take = () => Promise.resolve(replies[table]?.shift() ?? { data: null, error: null });
    const c = {
      select: (s: string) => (steps.push(`${table} select ${s}`), c),
      eq: (k: string, v: string) => (steps.push(`${table} ${k}=${v}`), c),
      order: (k: string, o: { ascending: boolean }) => (steps.push(`${table} order ${k} ${o.ascending}`), c),
      limit: (n: number) => (steps.push(`${table} limit ${n}`), c),
      maybeSingle: () => take(),
      then: (ok: (r: Reply) => unknown, bad?: (e: unknown) => unknown) => take().then(ok, bad),
    };
    return c;
  };
  const client = { from: chain, rpc: (fn: string, a: Record<string, unknown>) => (rpcs.push([fn, a]), Promise.resolve(rpcReply)) };
  return { client: client as unknown as ResultsClient, steps, rpcs };
}

const layer = (id: string, type: string, payload: Record<string, unknown>): ShowLayer => ({ id, type, payload, x: 0, y: 0, scale: 1, rotation: 0 }) as unknown as ShowLayer;

describe("the results sheet's read", () => {
  it("is the web's RPC; its answer is read by core", async () => {
    const f = fake({}, { data: { L1: { kind: "poll", people: [{ id: "u", display_name: "Bea", value: 1 }] } }, error: null });
    const got = await loadResults(f.client, "s1");
    expect(f.rpcs).toEqual([["show_sticker_results", { p_show_id: "s1" }]]);
    expect(WEB_SHEET).toContain('call("show_sticker_results", { p_show_id: showId })');
    expect(got.state).toBe("ready");
    expect(got.results.L1.people[0]).toMatchObject({ id: "u", displayName: "Bea", value: 1 });
  });

  it("a missing function says so; any other refusal is nothing to show", async () => {
    expect(await loadResults(fake({}, { data: null, error: { code: "PGRST202" } }).client, "s")).toEqual({ state: "unavailable", results: {} });
    expect(await loadResults(fake({}, { data: { L1: { kind: "poll", people: [] } }, error: { code: "42501" } }).client, "s")).toEqual({ state: "ready", results: {} });
  });

  it("sections, headings, options and lines are the web's", () => {
    const poll = layer("p", "poll", { question: "Pick", options: ["A", "B"] });
    const meter = layer("m", "slider", { prompt: "", emoji: "⭐", meter: true });
    const quiz = layer("q", "quiz", { question: "Q?", options: ["x", "y"], answer: 0 });
    const text = layer("t", "text", { text: "hi" });
    expect(resultSections([text, poll, meter, quiz]).map((l) => l.id)).toEqual(["p", "m", "q"]);
    expect(resultHeading(poll)).toBe("Pick");
    expect(resultHeading(meter)).toBe("Untitled");
    expect(resultOptions(poll)).toEqual(["A", "B"]);
    expect(resultOptions(quiz)).toEqual(["x", "y"]);
    expect(resultOptions(meter)).toEqual([]);
    expect(sectionLine(poll, "poll", 3)).toBe("Poll · 3");
    expect(sectionLine(poll, "poll", 0)).toBe("Poll");
    for (const [k, w] of Object.entries(KIND_WORD)) expect(WEB_SHEET).toContain(`${k}: "${w}"`);
    for (const w of Object.values(RESULTS_WORDS)) expect(WEB_SHEET).toContain(w);
  });
});

describe("the answers page", () => {
  it("someone else's Show, or a gone one, is null and reads no answers", async () => {
    const gone = fake({ shows: [{ data: null, error: null }] });
    expect(await loadAnswers(gone.client, "s", "me")).toBeNull();
    const theirs = fake({ shows: [{ data: { user_id: "them", layers: [] }, error: null }] });
    expect(await loadAnswers(theirs.client, "s", "me")).toBeNull();
    expect(theirs.steps.some((s) => s.startsWith("show_answers"))).toBe(false);
  });

  it("asks what the web asks, groups by question, keeps answers to removed ones", async () => {
    const q1 = { id: "q1", type: "question", payload: { prompt: "Ask me" }, x: 0.5, y: 0.5, scale: 1, rotation: 0 };
    const f = fake({
      shows: [{ data: { user_id: "me", layers: [q1] }, error: null }],
      show_answers: [
        {
          data: [
            { id: "a1", layer_id: "q1", body: "hi", created_at: "t", profiles: [{ display_name: "Bea", username: null, avatar_url: null, avatar_hue: 3 }] },
            { id: "a2", layer_id: "gone", body: "old", created_at: "t", profiles: null },
          ],
          error: null,
        },
      ],
    });
    const got = await loadAnswers(f.client, "s1", "me");
    expect(f.steps).toEqual([
      "shows select id, user_id, layers, created_at",
      "shows id=s1",
      `show_answers select ${ANSWER_COLUMNS}`,
      "show_answers show_id=s1",
      "show_answers order created_at false",
      "show_answers limit 200",
    ]);
    expect(WEB_ANSWERS).toContain('.select( "id, layer_id, asker_id, body, created_at, profiles:asker_id(display_name, username, avatar_url, avatar_hue)", )');
    expect(got?.questions).toEqual([{ id: "q1", prompt: "Ask me", answers: [expect.objectContaining({ id: "a1", profiles: { display_name: "Bea", username: null, avatar_url: null, avatar_hue: 3 } })] }]);
    expect(got?.orphans.map((a) => a.id)).toEqual(["a2"]);
  });

  it("the words are the web's", () => {
    expect(answerCount(0)).toBe("Nobody yet");
    expect(answerCount(1)).toBe("1 answer");
    expect(answerCount(4)).toBe("4 answers");
    expect(WEB_ANSWERS).toContain('"Nobody yet" : `${answers.length} ${answers.length === 1 ? "answer" : "answers"}`');
    for (const w of Object.values(ANSWERS_WORDS)) expect(WEB_ANSWERS).toContain(w);
  });
});

describe("the screens", () => {
  const stack = code("apps/mobile/src/shows/LayerStack.tsx");
  const viewer = code("apps/mobile/app/shows/[showId].tsx");
  const poll = code("apps/mobile/src/shows/PollSticker.tsx");

  it("only the author's tap on an answerable sticker, never in the creator, opens results", () => {
    expect(stack).toContain("const results = !live.preview && live.isAuthor && live.onResults && isResultKind(layer.type) ? live.onResults : null;");
    expect(stack).toMatch(/\) : results \? \(\s*<Pressable accessibilityRole="button" accessibilityLabel="See results" onPress=\{\(\) => results\(layer\.id\)\}>/);
    expect(viewer).toContain("onResults: viewerId === show.user_id ? setResults : undefined,");
    expect(viewer).toMatch(/\{viewerId === show\.user_id && \(\s*<ResultsSheet showId=\{show\.id\} layers=\{show\.layers\} focus=\{results\} onClose=\{\(\) => setResults\(null\)\} \/>/);
  });

  it("your own question links to its answers", () => {
    expect(poll).toMatch(/\{isAuthor \? \(\s*<Pressable accessibilityRole="link" onPress=\{\(\) => router\.push\(\{ pathname: "\/show-answers\/\[showId\]", params: \{ showId \} \}\)\}>/);
    expect(poll).not.toContain("Read the answers on the web");
  });
});
