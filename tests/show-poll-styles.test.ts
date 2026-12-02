import { describe, it, expect } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { pollTones } from "@/lib/show-stickers";
import { lookFor } from "@/lib/show-looks";
import { LOOKS, POLL_STYLES, type PollStyle } from "@/lib/show-layers";
import { PollFace } from "@/components/shows/ShowPoll";
import { CardEditor, type CardLayer } from "@/components/shows/CardEditor";

// React's act() wants to be told it is in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The tints a Show poll's rows and tiles are drawn in, worked out from the
 * sticker colour the creator picked.
 *
 * A tile that is a white wash on the White look is invisible, and a dark
 * wash on Night is invisible too, so the tint follows the ink: dark ink
 * (White, Lime) gets dark washes, everything else gets light ones.
 */
describe("poll tints follow the sticker colour", () => {
  it("a dark-ink look gets dark washes and a light-ink look gets light ones", () => {
    const dark = pollTones("#0a0a0a");
    const light = pollTones("#ffffff");
    for (const tone of [dark.row, dark.fill, dark.fillMine]) expect(tone).toMatch(/^rgba\(0,0,0,/);
    for (const tone of [light.row, light.fill, light.fillMine]) expect(tone).toMatch(/^rgba\(255,255,255,/);
  });

  it("your own option is filled more strongly than the rest", () => {
    for (const ink of ["#0a0a0a", "#ffffff", "#a3e635"]) {
      const t = pollTones(ink);
      const alpha = (s: string) => Number(s.slice(s.lastIndexOf(",") + 1, -1));
      expect(alpha(t.fillMine), ink).toBeGreaterThan(alpha(t.fill));
    }
  });

  it("every poll colour the editor offers lands on the side its words are on", () => {
    // The words are what must stay readable on a tile, so the wash takes
    // the opposite side of the words' colour: dark words, dark wash.
    for (let i = 0; i < LOOKS.poll; i++) {
      const look = lookFor("poll", i);
      const words = String(look.title.color ?? "");
      const darkWords = /^#(?:0a0a0a|000000|111111)$/i.test(words);
      expect(pollTones(look.ink).row.startsWith(darkWords ? "rgba(0,0,0," : "rgba(255,255,255,"), look.name).toBe(true);
    }
  });
});

describe("each poll style, drawn", () => {
  const look = lookFor("poll", 0);
  const base = { question: "Goa or Manali?", options: ["Goa", "Manali"] };
  const html = (style: PollStyle | undefined, over: Partial<Parameters<typeof PollFace>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(PollFace, {
        poll: { ...base, ...(style ? { style } : {}) },
        look,
        tally: [38, 57],
        mine: null,
        revealed: false,
        disabled: false,
        footer: "Tap to answer",
        ...over,
      }),
    );
  /** The markup with its style attributes taken out, so a CSS width of 40% is not read as a count. */
  const words = (s: string) => s.replace(/ style="[^"]*"/g, "");

  it("keeps the counts hidden until you vote, in every style", () => {
    for (const style of POLL_STYLES) {
      const before = html(style);
      expect(words(before), style).not.toMatch(/\d+%/);
      // Nor in the drawing: no bar or tile is filled before you vote.
      expect(before, style).not.toMatch(/(width|height):40%|(width|height):60%/);
      const after = html(style, { revealed: true, mine: 1, tally: [38, 57] });
      // Shares that add to exactly 100, drawn as words.
      expect(words(after), style).toContain(">40%<");
      expect(words(after), style).toContain(">60%<");
    }
  });

  it("no style draws the split bar's slices before you vote", () => {
    const before = html("split");
    expect(before).toContain("repeating-linear-gradient");
    expect(before).not.toContain("flex:38 0 0");
    const after = html("split", { revealed: true, mine: 0 });
    expect(after).toContain("flex:38 0 0");
    expect(after).toContain("flex:57 0 0");
  });

  it("a poll with no style is drawn as Rows", () => {
    expect(html(undefined)).toBe(html("rows"));
    expect(html("versus")).not.toBe(html("rows"));
  });

  it("the styles are actually different layouts", () => {
    const all = POLL_STYLES.map((s) => html(s));
    expect(new Set(all).size).toBe(POLL_STYLES.length);
    // Versus puts OR between a pair, and only before the counts show.
    expect(words(html("versus"))).toContain(">OR<");
    expect(words(html("versus", { revealed: true, mine: 0 }))).not.toContain(">OR<");
    expect(words(html("rows"))).not.toContain(">OR<");
  });

  it("marks your own choice and nothing else", () => {
    for (const style of POLL_STYLES) {
      const out = html(style, { revealed: true, mine: 1 });
      expect(out.match(/aria-pressed="true"/g)?.length, style).toBe(1);
      expect(out.match(/aria-pressed="false"/g)?.length, style).toBe(1);
    }
  });

  it("on your own Show every option is shut", () => {
    for (const style of POLL_STYLES) {
      const out = html(style, { disabled: true, revealed: true });
      expect(out.match(/<button[^>]* disabled=""/g)?.length, style).toBe(2);
    }
  });

  it("a tap votes for that option and does not reach the Show underneath", () => {
    for (const style of POLL_STYLES) {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const chosen: number[] = [];
      let moved = 0;
      const root = createRoot(host);
      act(() => {
        root.render(
          // The Show frame moves to the next Show on a tap of its own.
          createElement("div", { onClick: () => moved++ }, createElement(PollFace, {
            poll: { ...base, style },
            look,
            tally: [0, 0],
            mine: null,
            revealed: false,
            disabled: false,
            onChoose: (i: number) => chosen.push(i),
            footer: "",
          })),
        );
      });
      const buttons = host.querySelectorAll("button");
      act(() => buttons[1].click());
      expect(chosen, style).toEqual([1]);
      expect(moved, style).toBe(0);
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("picking a style while writing the poll", () => {
  it("the row of styles under the poll sets the style and keeps what was written", () => {
    Element.prototype.scrollTo ??= function () {};
    const host = document.createElement("div");
    document.body.appendChild(host);
    const seen: unknown[] = [];
    const root = createRoot(host);
    const layer = {
      id: "p", type: "poll", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0,
      payload: { question: "Goa or Manali?", options: ["Goa", "Manali"] },
    } as CardLayer;
    act(() => {
      root.render(createElement(CardEditor, { layer, onChange: (p: unknown) => seen.push(p), onDone: () => {} }));
    });
    const radios = [...host.querySelectorAll('[role="radiogroup"][aria-label="Poll style"] [role="radio"]')];
    expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual(["Rows", "Versus", "Split", "Columns"]);
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    act(() => (radios[3] as HTMLElement).click());
    expect(seen.at(-1)).toEqual({ question: "Goa or Manali?", options: ["Goa", "Manali"], style: "columns" });
    act(() => root.unmount());
    host.remove();
  });

  it("only a poll gets the row: a quiz has one right answer, not a style", () => {
    Element.prototype.scrollTo ??= function () {};
    const host = document.createElement("div");
    const root = createRoot(host);
    const quiz = {
      id: "q", type: "quiz", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0,
      payload: { question: "q", options: ["a", "b"], answer: 0 },
    } as CardLayer;
    act(() => root.render(createElement(CardEditor, { layer: quiz, onChange: () => {}, onDone: () => {} })));
    expect(host.querySelector('[aria-label="Poll style"]')).toBeNull();
    act(() => root.unmount());
  });
});

/**
 * The card the poll is written on takes the shape of the style picked.
 *
 * It used to be the same plain lines in every style, so picking Split moved
 * the highlight under the icons and changed nothing on the card: the creator
 * could not see what viewers would get until after Done. The markers below
 * are read off the viewer's own drawing (PollFace), so the editor is held to
 * whatever the viewer draws rather than to a second description of it.
 */
describe("the card being written looks like the style picked", () => {
  const look = lookFor("poll", 0);
  const base = { question: "Goa or Manali?", options: ["Goa", "Manali"] };
  const MARKERS = ["repeating-linear-gradient", ">OR<", "repeat(2, 1fr)", ">A<"];

  function mount(style: PollStyle, payload: Partial<typeof base> = {}) {
    Element.prototype.scrollTo ??= function () {};
    const host = document.createElement("div");
    document.body.appendChild(host);
    const seen: unknown[] = [];
    const root = createRoot(host);
    const layer = {
      id: "p", type: "poll", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0,
      payload: { ...base, ...payload, style },
    } as CardLayer;
    act(() => {
      root.render(createElement(CardEditor, { layer, onChange: (p: unknown) => seen.push(p), onDone: () => {} }));
    });
    /** The editor without the row of style icons and the name under it, which differ by design. */
    const card = () => {
      const copy = host.cloneNode(true) as HTMLElement;
      const row = copy.querySelector('[role="radiogroup"]');
      expect(row).not.toBeNull();
      row!.parentElement!.parentElement!.remove();
      return copy.innerHTML;
    };
    const done = () => {
      act(() => root.unmount());
      host.remove();
    };
    return { host, seen, card, done };
  }

  const viewer = (style: PollStyle) =>
    renderToStaticMarkup(
      createElement(PollFace, {
        poll: { ...base, style },
        look,
        tally: [0, 0],
        mine: null,
        revealed: false,
        disabled: true,
        footer: "Poll",
      }),
    );

  it("each style's marks are on the card exactly when the viewer draws them", () => {
    for (const style of POLL_STYLES) {
      const drawn = viewer(style);
      const { card, done } = mount(style);
      const written = card();
      for (const mark of MARKERS) {
        expect(written.includes(mark), `${style}: ${mark}`).toBe(drawn.includes(mark));
      }
      done();
    }
  });

  it("the four styles give four different cards to write on", () => {
    const cards = POLL_STYLES.map((s) => {
      const { card, done } = mount(s);
      const out = card();
      done();
      return out;
    });
    expect(new Set(cards).size).toBe(POLL_STYLES.length);
  });

  it("every line can still be typed into, in every style, and the style stays", () => {
    const type = (el: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    for (const style of POLL_STYLES) {
      const { host, seen, done } = mount(style);
      const question = host.querySelector<HTMLInputElement>('input[placeholder="Ask a question"]')!;
      const second = host.querySelector<HTMLInputElement>('input[placeholder="Option 2"]')!;
      expect(question, style).not.toBeNull();
      expect(second, style).not.toBeNull();
      act(() => type(second, "Shimla"));
      expect(seen.at(-1), style).toEqual({ question: "Goa or Manali?", options: ["Goa", "Shimla"], style });
      act(() => type(question, "Where to?"));
      expect(seen.at(-1), style).toEqual({ question: "Where to?", options: ["Goa", "Manali"], style });
      // A field inside a button is invalid and swallows taps on some phones.
      expect(host.querySelector("button input"), style).toBeNull();
      done();
    }
  });

  it("options can be added and taken away in every style", () => {
    for (const style of POLL_STYLES) {
      const two = mount(style);
      const add = [...two.host.querySelectorAll("button")].find((b) => b.textContent?.includes("Add option"));
      expect(add, style).toBeTruthy();
      act(() => add!.click());
      expect(two.seen.at(-1), style).toEqual({ ...base, options: ["Goa", "Manali", ""], style });
      // Two is the least a poll can have, so neither can go yet.
      expect(two.host.querySelector('[aria-label^="Remove option"]'), style).toBeNull();
      two.done();

      const three = mount(style, { options: ["Goa", "Manali", "Shimla"] });
      const remove = three.host.querySelector<HTMLButtonElement>('[aria-label="Remove option 2"]');
      expect(remove, style).not.toBeNull();
      act(() => remove!.click());
      expect(three.seen.at(-1), style).toEqual({ ...base, options: ["Goa", "Shimla"], style });
      three.done();
    }
  });
});
