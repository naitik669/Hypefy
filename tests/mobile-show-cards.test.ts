import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { cardFor, clockIn, finishCardIn, isCardKey, writeCardIn } from "../apps/mobile/src/create/arrange";
import { snapIndex } from "../apps/mobile/src/ui/snap";
import { inkAlpha } from "../apps/mobile/src/shows/look-style";
import type { ShowLayer } from "../packages/core/src/show-layers";

/**
 * Show editor step 2 on the phone (17 Dec 2026): the cards — poll, quiz,
 * question, Hype slider, countdown, Add yours and the Hype meter — placed
 * from the tray's board and written on the sticker itself, as the web's
 * CardEditor does. The rules (blank, problem, tidy) are core's show-cards,
 * the same module the web now imports.
 *
 * The placing and keeping are in arrange.ts and are driven here; JSX and
 * styles are read as text with comments stripped.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function card(id: string, over: Partial<ShowLayer> = {}): ShowLayer {
  return { id, type: "poll", x: 0.5, y: 0.45, scale: 1, rotation: -3, look: 0, payload: { question: "", options: ["", ""] }, ...over } as ShowLayer;
}

const WEB_TRAY = code("src/components/shows/StickerTray.tsx");
const TRAY = code("apps/mobile/src/create/ShowTray.tsx");
const ARRANGE = code("apps/mobile/src/create/ShowArrange.tsx");
const EDITOR = code("apps/mobile/src/create/ShowCardEditor.tsx");
const WEB_EDITOR = code("src/components/shows/CardEditor.tsx");
const FACE = code("apps/mobile/src/shows/PollSticker.tsx");
const WHEN = code("apps/mobile/src/create/CountdownWhen.tsx");
const WEB_WHEN = code("src/components/shows/CountdownWhen.tsx");

describe("placing a card", () => {
  it("each card key places its own blank card", () => {
    const now = Date.parse("2026-12-17T10:00:00Z");
    expect(cardFor("poll", now)).toEqual({ type: "poll", payload: { question: "", options: ["", ""] } });
    expect(cardFor("quiz", now)).toEqual({ type: "quiz", payload: { question: "", options: ["", ""], answer: -1 } });
    expect(cardFor("question", now)).toEqual({ type: "question", payload: { prompt: "" } });
    expect(cardFor("addyours", now)).toEqual({ type: "addyours", payload: { prompt: "" } });
    expect(cardFor("slider", now)).toEqual({ type: "slider", payload: { prompt: "How hyped are you?" } });
    // Tomorrow at this hour: a real time to change, not an empty field.
    expect(cardFor("countdown", now)).toEqual({ type: "countdown", payload: { title: "", at: "2026-12-18T10:00:00.000Z" } });
  });

  it("the Hype meter is a slider carrying the hype flag, as on the web", () => {
    expect(cardFor("hypemeter")).toEqual({ type: "slider", payload: { prompt: "How hyped are you?", hype: true } });
  });

  it("only the board's keys are card keys", () => {
    for (const k of ["poll", "quiz", "question", "slider", "countdown", "addyours", "hypemeter"]) expect(isCardKey(k), k).toBe(true);
    for (const k of ["time", "mention", "link", "location", "hashtag", "sticker", "hypecard", "embed", "music"]) expect(isCardKey(k), k).toBe(false);
  });
});

describe("Done on a card", () => {
  it("left empty, it goes, and the selection with it", () => {
    const out = finishCardIn([card("a"), card("b", { type: "text", payload: { text: "hi" } })], "a");
    expect(out.gone).toBe(true);
    expect(out.layers.map((l) => l.id)).toEqual(["b"]);
  });

  it("written, it is kept trimmed, blank and repeated options gone", () => {
    const written = card("a", { payload: { question: "  Which?  ", options: [" Tea ", "", "Coffee", "tea"] } });
    const out = finishCardIn([written], "a");
    expect(out.gone).toBe(false);
    expect(out.layers[0].payload).toEqual({ question: "Which?", options: ["Tea", "Coffee"] });
    // Where it sits is untouched.
    expect(out.layers[0]).toMatchObject({ x: 0.5, y: 0.45, rotation: -3 });
  });

  it("a quiz's answer follows its option through the tidy", () => {
    const quiz = card("q", { type: "quiz", payload: { question: "Age?", options: ["", "19", "22"], answer: 2 } });
    expect(finishCardIn([quiz], "q").layers[0].payload).toEqual({ question: "Age?", options: ["19", "22"], answer: 1 });
  });

  it("anything that is not a card is left as it is", () => {
    const words = card("t", { type: "text", payload: { text: "" } });
    expect(finishCardIn([words], "t")).toEqual({ layers: [words], gone: false });
    expect(finishCardIn([words], "missing")).toEqual({ layers: [words], gone: false });
  });

  it("typing writes the payload of that card only", () => {
    const layers = [card("a"), card("b")];
    const out = writeCardIn(layers, "b", { question: "Q", options: ["x", "y"] });
    expect(out[0]).toBe(layers[0]);
    expect(out[1].payload).toEqual({ question: "Q", options: ["x", "y"] });
  });
});

describe("the editor screen is wired", () => {
  it("a card tile places its card and opens the editor; Done keeps or drops it", () => {
    expect(ARRANGE).toMatch(/if \(isCardKey\(key\)\) \{\s*const card = cardFor\(key\);\s*const id = add\(card\.type, card\.payload\);\s*if \(id\) setCarding\(id\);/);
    expect(ARRANGE).toMatch(/else if \(as === "card"\) setCarding\(end\.id\);/);
    expect(ARRANGE).toMatch(/const out = finishCardIn\(layers, cardLayer\.id\);\s*setLayers\(out\.layers\);\s*if \(out\.gone\) setSelected\(null\);\s*setCarding\(null\);/);
    expect(ARRANGE).toMatch(/onChange=\{\(payload\) => setLayers\(\(l\) => writeCardIn\(l, cardLayer\.id, payload\)\)\}/);
    // While writing, nothing else is on screen (the rail, Next).
    // 17 Dec 2026: the embed styler and picker hold the tray too.
    // 18 Dec 2026: and the song sheet and the song tuner; then drawing.
    expect(ARRANGE).toMatch(/const editingAny = !!tagging \|\| writing !== null \|\| !!carding \|\| !!clocking \|\| !!styling \|\| embedding \|\| !!tuning \|\| songs \|\| drawing;/);
  });

  it("Done is held while something is missing, unless nothing was written", () => {
    expect(WEB_EDITOR).toContain("disabled={!!problem && !blank}");
    expect(EDITOR).toContain("const stuck = !!problem && !blank;");
    expect(EDITOR).toContain("disabled={stuck}");
    expect(EDITOR).toContain("{problem && !blank ? problem : \"\"}");
    expect(EDITOR).toMatch(/const problem = cardProblem\(layer\);\s*const blank = cardIsBlank\(layer\);/);
  });

  it("the web's words and placeholders, field for field", () => {
    for (const words of [
      "Tap any line to change it",
      "Ask me anything",
      "How hyped are you?",
      "Your desk setup",
      "Type something…",
      "+ Add yours",
      "Trip to Goa",
      "Ask a question",
      "Ask a quiz question",
      "Add option",
      "ADD YOURS",
      '"Pick a time"',
      "Option ${i + 1}",
      "Option ${i + 1} is the right answer",
      "Remove option ${i + 1}",
    ]) {
      expect(WEB_EDITOR, words).toContain(words);
      expect(EDITOR, words).toContain(words);
    }
  });

  it("the card is the web's: max 300 wide, turned -2deg, gap 10; Done white h-10 px-5", () => {
    expect(WEB_EDITOR).toContain('width: "100%", maxWidth: 300, boxSizing: "border-box", transform: "rotate(-2deg)"');
    expect(EDITOR).toMatch(/card: \{\s*width: "100%",\s*maxWidth: 300,\s*gap: 10,\s*transform: \[\{ rotate: "-2deg" \}\]/);
    expect(WEB_EDITOR).toContain("h-10 rounded-xl bg-white px-5 text-sm font-extrabold text-black");
    expect(EDITOR).toMatch(/done: \{ height: 40, borderRadius: 12, backgroundColor: "#ffffff", paddingHorizontal: 20,/);
    expect(EDITOR).toMatch(/tickOn: \{ backgroundColor: "#16a34a" \}/);
  });

  it("a poll is written on the viewer's own PollFace, in the style picked, with the poll style carousel", () => {
    expect(EDITOR).toMatch(/<PollFace[\s\S]*?edit=\{\{/);
    expect(EDITOR).toMatch(/options=\{POLL_STYLES\.map\(\(s\) => \(\{ key: s, name: POLL_STYLE_NAME\[s\]/);
    expect(EDITOR).toMatch(/onChange=\{\(style\) => onChange\(\{ \.\.\.\(layer\.payload as PollPayload\), style \}\)\}/);
    // The face takes the slots: a box, not a button, around each option.
    expect(FACE).toMatch(/edit \? \(\s*<View key=\{i\} style=\{box\}>/);
    expect(FACE).toMatch(/\{edit \? edit\.question\(ink\(look\.title, 14\)\)/);
    expect(FACE).toMatch(/\{edit \? \(\s*edit\.add\s*\) : \(/);
  });

  it("removing a quiz option moves the answer with it", () => {
    expect(EDITOR).toContain("answer: quiz.answer === i ? -1 : quiz.answer > i ? quiz.answer - 1 : quiz.answer,");
    expect(WEB_EDITOR).toContain("answer: poll.answer === i ? -1 : poll.answer > i ? poll.answer - 1 : poll.answer");
  });
});

describe("the tray's board", () => {
  // 17 Dec 2026: the Hype card and Post/Shot/page are drawn and placed now,
  // so the board is the web's whole order.
  it("the web's BOARD_ORDER, all of it", () => {
    const order = (src: string) => [...(src.match(/const BOARD_ORDER[^=]*= \[([\s\S]*?)\];/)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1]);
    const web = order(WEB_TRAY);
    expect(web).toContain("hypecard");
    expect(web).toContain("embed");
    expect(order(TRAY)).toEqual(web);
  });

  it("each tile's sample, colour, zoom and tilt are the web's line for line", () => {
    for (const key of ["poll", "quiz", "question", "slider", "countdown", "addyours"]) {
      const line = (src: string) => src.match(new RegExp(`\\{ key: "${key}", label: [^\\n]*`))?.[0];
      expect(line(TRAY), key).toBeTruthy();
      expect(line(TRAY), key).toBe(line(WEB_TRAY));
    }
    expect(TRAY).toContain('layer: sample("slider", { prompt: "How hyped are you?", hype: true }, 0, "tray-hypemeter"),');
    expect(TRAY).toContain('export const PINS = ["#a3e635", "#38bdf8", "#f472b6", "#fde047"];');
    expect(WEB_TRAY).toContain('const PINS = ["#a3e635", "#38bdf8", "#f472b6", "#fde047"];');
    // An odd last tile takes the whole row, as the web's col-span-2.
    expect(TRAY).toMatch(/BOARD\.length % 2 === 1 && i === BOARD\.length - 1 \? styles\.boardWhole : styles\.boardHalf/);
  });
});

describe("when a countdown ends", () => {
  it("the same quick picks, bounds and words as the web's sheet", () => {
    for (const words of ["When it ends", "Pick a date", "Pick a date and time", "Set countdown", "Back to the date"]) {
      expect(WEB_WHEN, words).toContain(words);
      expect(WHEN, words).toContain(words);
    }
    // The checks are core's schedule-send, not a copy.
    expect(WHEN).toContain('} from "@hypefy/core/schedule-send";');
    expect(WHEN).toMatch(/const problem = canSchedule\(chosen, now\);/);
    expect(WHEN).toMatch(/disabled=\{problem !== null\}\s*onPress=\{\(\) => \{\s*onPick\(chosen\);\s*onClose\(\);/);
  });

  it("the drums snap to the row under the band, and never past either end", () => {
    expect(snapIndex(0, 44, 10)).toBe(0);
    expect(snapIndex(44 * 3, 44, 10)).toBe(3);
    expect(snapIndex(44 * 3 + 21, 44, 10)).toBe(3);
    expect(snapIndex(44 * 3 + 23, 44, 10)).toBe(4);
    expect(snapIndex(-30, 44, 10)).toBe(0);
    expect(snapIndex(44 * 50, 44, 10)).toBe(9);
    expect(snapIndex(100, 44, 0)).toBe(0);
  });
});

describe("a clock", () => {
  it("a tap on it opens the countdown's picker, and the time picked is its time", () => {
    const clock = card("c", { type: "time", payload: { at: "2026-12-17T10:00:00.000Z" } });
    const other = card("p");
    const out = clockIn([clock, other], "c", new Date("2026-12-20T18:30:00Z"));
    expect(out[0].payload).toEqual({ at: "2026-12-20T18:30:00.000Z" });
    expect(out[1]).toBe(other);
    // Only a clock takes a time.
    expect(clockIn([other], "p", new Date())[0]).toBe(other);
    expect(ARRANGE).toMatch(/else if \(as === "clock"\) setClocking\(end\.id\);/);
    expect(ARRANGE).toMatch(/onPick=\{\(at\) => setLayers\(\(l\) => clockIn\(l, clockLayer\.id, at\)\)\}/);
  });
});

describe("the ink's alpha", () => {
  it("appends the byte to six-digit hex, as the web's `${look.ink}55`", () => {
    expect(inkAlpha("#a3e635", "55")).toBe("#a3e63555");
    expect(inkAlpha("#FFFFFF", "40")).toBe("#FFFFFF40");
  });
  it("leaves anything else alone rather than making a non-colour", () => {
    expect(inkAlpha("rgba(0,0,0,0.6)", "55")).toBe("rgba(0,0,0,0.6)");
    expect(inkAlpha("#fff", "55")).toBe("#fff");
  });
});
