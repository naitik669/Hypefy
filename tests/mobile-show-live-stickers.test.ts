import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  answerQuiz,
  hasLive,
  hasMeter,
  hypeShow,
  loadShowHyped,
  loadStickerState,
  meterHypes,
  sendSlider,
  sliderAt,
  toggleReminder,
} from "../apps/mobile/src/shows/stickers";
import { HYPE_METER_AT, type LayerType, type ShowLayer } from "../packages/core/src/show-layers";

/**
 * Quizzes, Hype sliders and countdowns on a Show, from the phone, with the
 * web's calls (driven) and the web's sizes and words (read against
 * src/components/shows/ShowStickers.tsx).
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

function fake(rpc: Record<string, { data: unknown; error: unknown }>, row: { data: unknown; error: unknown } = { data: null, error: null }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const reads: string[] = [];
  const chain = {
    select: (c: string) => (reads.push(`select ${c}`), chain),
    eq: (c: string, v: string) => (reads.push(`${c}=${v}`), chain),
    maybeSingle: () => Promise.resolve(row),
  };
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve(rpc[fn] ?? { data: null, error: null });
    },
    from(table: string) {
      reads.push(table);
      return chain;
    },
  };
  return { client: client as never, calls, reads };
}

const layer = (type: LayerType, payload: unknown = {}): ShowLayer =>
  ({ id: type, type, x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload }) as ShowLayer;

describe("what is loaded", () => {
  // 16 Dec 2026: and for Add yours, whose "N added" count is in that state.
  it("sticker state only for a slider, a countdown or an Add yours", () => {
    expect(hasLive([layer("slider")])).toBe(true);
    expect(hasLive([layer("countdown")])).toBe(true);
    expect(hasLive([layer("addyours")])).toBe(true);
    expect(hasLive([layer("poll"), layer("quiz")])).toBe(false);
  });

  it("whether you hyped it only for a Hype meter", () => {
    expect(hasMeter([layer("slider", { prompt: "p", hype: true })])).toBe(true);
    expect(hasMeter([layer("slider", { prompt: "p" })])).toBe(false);
  });

  it("the state is one call, read defensively", async () => {
    const f = fake({ show_sticker_state: { data: { sliders: { a: { avg: 60, count: 2, mine: 70 } }, reminders: ["c"], added: {} }, error: null } });
    expect(await loadStickerState(f.client, "s1")).toEqual({ sliders: { a: { avg: 60, count: 2, mine: 70 } }, reminders: ["c"], added: {} });
    expect(f.calls).toEqual([{ fn: "show_sticker_state", args: { p_show_id: "s1" } }]);
    // A refusal is nothing yet, even if a body came with it.
    const bad = fake({ show_sticker_state: { data: { reminders: ["c"] }, error: { message: "x" } } });
    expect(await loadStickerState(bad.client, "s1")).toEqual({ sliders: {}, reminders: [], added: {} });
  });

  it("your hype on the Show, by your id", async () => {
    const f = fake({}, { data: { id: "h" }, error: null });
    expect(await loadShowHyped(f.client, "s1", "me")).toBe(true);
    expect(f.reads).toEqual(["hypes", "select id", "user_id=me", "target_type=show", "target_id=s1"]);
    expect(await loadShowHyped(fake({}, { data: null, error: null }).client, "s1", "me")).toBe(false);
    const out = fake({});
    expect(await loadShowHyped(out.client, "s1", null)).toBe(false);
    expect(out.reads).toHaveLength(0);
  });
});

describe("a quiz", () => {
  it("is answered on the poll machinery, and the count is the server's", async () => {
    const f = fake({ cast_show_vote: { data: { voters: 5 }, error: null } });
    expect(await answerQuiz(f.client, "s1", "q", 2, 4)).toEqual({ ok: true, voters: 5 });
    expect(f.calls).toEqual([{ fn: "cast_show_vote", args: { p_show_id: "s1", p_layer_id: "q", p_choice: 2 } }]);
  });

  it("a refusal says why", async () => {
    const f = fake({ cast_show_vote: { data: null, error: { code: "23514" } } });
    expect(await answerQuiz(f.client, "s1", "q", 0, 4)).toEqual({ ok: false, problem: "Slow down a moment" });
  });
});

describe("a Hype slider", () => {
  it("a finger's place on the track is 0 to 100, clamped", () => {
    expect(sliderAt(50, 200, 7)).toBe(25);
    expect(sliderAt(-10, 200, 7)).toBe(0);
    expect(sliderAt(300, 200, 7)).toBe(100);
    expect(sliderAt(10, 0, 7)).toBe(7);
  });

  it("the value goes with the web's call, and the average comes back", async () => {
    const f = fake({ set_show_slider: { data: { avg: 64, count: 3 }, error: null } });
    expect(await sendSlider(f.client, "s1", "h", 80)).toEqual({ ok: true, sent: { avg: 64, count: 3 } });
    expect(f.calls).toEqual([{ fn: "set_show_slider", args: { p_show_id: "s1", p_layer_id: "h", p_value: 80 } }]);
    const bad = fake({ set_show_slider: { data: null, error: { message: "x" } } });
    expect(await sendSlider(bad.client, "s1", "h", 80)).toEqual({ ok: false, problem: "Couldn't save that" });
  });

  it("a meter hypes only past the line, and only if not already", () => {
    expect(meterHypes(true, false, HYPE_METER_AT)).toBe(true);
    expect(meterHypes(true, false, HYPE_METER_AT - 1)).toBe(false);
    expect(meterHypes(true, true, 100)).toBe(false);
    expect(meterHypes(false, false, 100)).toBe(false);
  });

  it("hyping the Show is the web's toggle_hype, and its answer is believed", async () => {
    const f = fake({ toggle_hype: { data: { hyped: true, hype_count: 4 }, error: null } });
    expect(await hypeShow(f.client, { id: "s1", user_id: "them" })).toBe(true);
    expect(f.calls).toEqual([{ fn: "toggle_hype", args: { p_target_type: "show", p_target_id: "s1", p_owner_id: "them" } }]);
    expect(await hypeShow(fake({ toggle_hype: { data: null, error: { message: "x" } } }).client, { id: "s1", user_id: "t" })).toBe(false);
  });
});

describe("a countdown", () => {
  it("Remind me is the server's answer", async () => {
    const f = fake({ toggle_countdown_reminder: { data: true, error: null } });
    expect(await toggleReminder(f.client, "s1", "c")).toEqual({ ok: true, on: true });
    expect(f.calls).toEqual([{ fn: "toggle_countdown_reminder", args: { p_show_id: "s1", p_layer_id: "c" } }]);
    expect(await toggleReminder(fake({ toggle_countdown_reminder: { data: null, error: { message: "x" } } }).client, "s1", "c")).toEqual({ ok: false });
  });
});

describe("the faces are the web's", () => {
  const WEB = code("src/components/shows/ShowStickers.tsx");
  const PHONE = code("apps/mobile/src/shows/LiveSticker.tsx");

  const cases: [string, RegExp, RegExp][] = [
    ["quiz box", /gap: 7, width: 230/, /gap: 7, width: 230/],
    ["quiz rows", /height: 34,\s*padding: "0 12px",\s*borderRadius: 11,/, /height: 34,\s*paddingHorizontal: 12,\s*borderRadius: 11,/],
    ["quiz marks", /"#16a34a" : mark === "wrong" \? "#dc2626"/, /"#16a34a" : "#dc2626"/],
    ["slider box", /gap: 12, width: 230/, /gap: 12, width: 230/],
    ["slider track", /height: 10, borderRadius: 5/, /track: \{ height: 10, borderRadius: 5 \}/],
    ["the star", /width: 28,\s*height: 28,\s*borderRadius: 10,/, /width: 28,\s*height: 28,\s*borderRadius: 10,/],
    ["the lime", /const HYPE_LIME = "#a3e635";/, /const HYPE_LIME = "#a3e635";/],
    ["countdown box", /gap: 10, width: 230, alignItems: "stretch"/, /gap: 10, width: 230/],
    ["countdown cells", /minWidth: 44,\s*height: 40,\s*borderRadius: 12,/, /minWidth: 44, height: 40, borderRadius: 12/],
    ["remind button", /height: 32,\s*borderRadius: 11,/, /remind: \{ height: 32, borderRadius: 11/],
    ["run-out", /const RUN_FROM = 3;\s*const RUN_STEP_MS = 420;/, /const RUN_FROM = 3;\s*const RUN_STEP_MS = 420;/],
  ];
  for (const [name, web, phone] of cases) {
    it(name, () => {
      expect(WEB).toMatch(web);
      expect(PHONE).toMatch(phone);
    });
  }

  it("the words are the web's", () => {
    for (const words of [
      '"Quiz · tap to answer"',
      '"Drag the ★ — you hyped this"',
      '"Drag the ★ past lime to hype it"',
      '"Drag the ★"',
      '"Reminder set ✓" : "Remind me"',
      "hyped · avg ${sent.avg}%",
    ]) {
      expect(WEB).toContain(words);
      expect(PHONE).toContain(words);
    }
  });

  it("an answer to a quiz is final, and the author never guesses", () => {
    expect(PHONE).toMatch(/if \(busy \|\| mine !== null \|\| isAuthor\) return;/);
    expect(PHONE).toMatch(/isAuthor \? \(i === quiz\.answer \? "right" : null\) : quizMark\(i, quiz\.answer, mine\)/);
  });

  it("the meter hypes after the value is saved, not before", () => {
    const send = PHONE.slice(PHONE.indexOf("async function send(v: number)"), PHONE.indexOf("const pan = useMemo"));
    expect(send.indexOf("put(v, result.sent);")).toBeGreaterThan(-1);
    expect(send.indexOf("if (meterHypes(meter, hyped, v)) onHype();")).toBeGreaterThan(send.indexOf("put(v, result.sent);"));
  });

  it("the author cannot slide their own", () => {
    expect(PHONE).toMatch(/const live = !isAuthor;/);
    expect(PHONE).toMatch(/onStartShouldSetPanResponder: \(\) => live,/);
  });

  it("a finished countdown offers no reminder", () => {
    expect(PHONE).toMatch(/\{!isAuthor && !left\.ended && \(/);
  });
});

describe("the viewer feeds them", () => {
  const VIEWER = code("apps/mobile/app/shows/[showId].tsx");
  const STACK = code("apps/mobile/src/shows/LayerStack.tsx");

  it("loads sticker state and your hype only when needed", () => {
    expect(VIEWER).toMatch(/hasLive\(show\.layers\) \? loadStickerState\(supabase as never, show\.id\) : Promise\.resolve\(EMPTY_STICKER_STATE\)/);
    expect(VIEWER).toMatch(/hasMeter\(show\.layers\) \? loadShowHyped\(supabase as never, show\.id, viewerId\) : Promise\.resolve\(false\)/);
  });

  it("the meter's hype is believed from the server", () => {
    expect(VIEWER).toMatch(/void hypeShow\(supabase as never, show\)\.then\(setHyped\);/);
  });

  it("a slider's state and a countdown's reminder reach the stickers", () => {
    expect(STACK).toMatch(/state=\{live\.stickers\.sliders\[layer\.id\]\}/);
    expect(STACK).toMatch(/reminded=\{live\.stickers\.reminders\.includes\(layer\.id\)\}/);
    expect(STACK).toMatch(/onDragging=\{onTyping\}/);
  });
});
