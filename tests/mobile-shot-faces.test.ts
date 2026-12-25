// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeckPerson } from "@hypefy/core/rehype";
import { HYPERS_PAGE, loadFaces, loadHypedBy, RELATION } from "../apps/mobile/src/shots/faces";

/**
 * The faces on a phone Shot: who passed it on, who you follow that hyped it.
 * The deck is run with React Native's parts swapped for plain ones.
 */
type Props = Record<string, unknown> & { children?: ReactNode };
type G = { dx: number; dy: number };
type Touch = Record<"onPanResponderMove" | "onPanResponderRelease" | "onPanResponderTerminate", (e: null, g: G) => void> & {
  onPanResponderTerminationRequest: () => boolean;
};

const rn = vi.hoisted(() => ({ touches: new Map<string, unknown>(), made: 0 }));

vi.mock("react-native", () => {
  const box = ({ children, accessibilityLabel, touch }: Props) => {
    if (touch) rn.touches.set(String(accessibilityLabel), touch);
    return createElement("div", { "aria-label": accessibilityLabel as string }, children);
  };
  class Value {
    setValue() {}
    interpolate() {
      return 0;
    }
    getTranslateTransform() {
      return [];
    }
  }
  const run = () => ({ start: (done?: (r: { finished: boolean }) => void) => done?.({ finished: true }), stop() {} });
  const same = (f?: unknown) => f ?? ((t: number) => t);
  return {
    Animated: { View: box, Value, ValueXY: Value, timing: run, loop: run, sequence: run, delay: run },
    Easing: { linear: null, quad: null, ease: null, out: same, inOut: same, bezier: () => (t: number) => t },
    PanResponder: {
      create: (touch: unknown) => {
        rn.made += 1;
        return { panHandlers: { touch } };
      },
    },
    StyleSheet: { create: (s: unknown) => s },
    View: box,
  };
});
vi.mock("react-native-svg", () => {
  const none = () => null;
  return { default: none, Defs: none, LinearGradient: none, Path: none, Stop: none };
});
vi.mock("../apps/mobile/node_modules/react/index.js", async () => await import("react"));
vi.mock("../apps/mobile/src/theme", () => ({ palette: {} }));
vi.mock("../apps/mobile/src/motion/reduce", () => ({ useReducedMotion: () => false }));
vi.mock("../apps/mobile/src/avatar", () => ({ Avatar: ({ name }: { name: string }) => createElement("i", null, name) }));

const { FaceDeck, DECK_MOVES } = await import("../apps/mobile/src/shots/FaceDeck");

const person = (userId: string, more: Partial<DeckPerson> = {}): DeckPerson => ({
  userId,
  name: userId,
  username: userId,
  avatarUrl: null,
  hue: 1,
  isMe: false,
  ...more,
});
const ana = person("Ana");
const bo = person("Bo");
const cy = person("Cy", { mark: "hype" });
const all = [ana, bo, cy];

let host: HTMLDivElement;
let root: Root;
let picked: string[];
const draw = (seated: DeckPerson[], here = true) =>
  act(async () => root.render(createElement(FaceDeck, { seated, here, onPick: (p: DeckPerson) => void picked.push(p.userId) })));
const names = () => [...host.querySelectorAll("i")].map((n) => n.textContent);
const touch = (start: string) => [...rn.touches].find(([label]) => label.startsWith(start))![1] as Touch;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  rn.touches.clear();
  rn.made = 0;
  picked = [];
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("the faces on a Shot", () => {
  it("draws nothing, not an empty box, when nobody passed it on", async () => {
    await draw([]);
    expect(host.innerHTML).toBe("");
  });

  it("draws everyone seated and says what each one did", async () => {
    await draw(all);
    expect(names()).toEqual(["Ana", "Bo", "Cy"]);
    expect([...rn.touches.keys()]).toEqual(["Ana rehyped this. Reply to it", "Bo rehyped this. Reply to it", "Cy hyped this. See everyone who did"]);
  });

  it("a tap picks the face under it; a drag never does", async () => {
    await draw(all);
    await act(async () => touch("Bo").onPanResponderRelease(null, { dx: 2, dy: 1 }));
    expect(picked).toEqual(["Bo"]);
    await act(async () => touch("Bo").onPanResponderRelease(null, { dx: 30, dy: 0 }));
    expect(picked).toEqual(["Bo"]);
  });

  it("a face thrown well clear stays gone until the Shot is left", async () => {
    await draw(all);
    await act(async () => touch("Ana").onPanResponderRelease(null, { dx: 0, dy: -400 }));
    expect(names()).not.toContain("Ana");
    await draw([...all]);
    expect(names()).not.toContain("Ana");
    await draw([...all], false);
    expect(names()).toContain("Ana");
  });

  it("a touch taken away brings everyone home instead of throwing them", async () => {
    await draw(all);
    await act(async () => {
      touch("Ana").onPanResponderMove(null, { dx: 0, dy: -400 });
      touch("Ana").onPanResponderTerminate(null, { dx: 0, dy: -400 });
    });
    expect(names()).toEqual(["Ana", "Bo", "Cy"]);
  });

  it("keeps one touch through a drag, and never hands it to the reel", async () => {
    await draw(all);
    const before = rn.made;
    await act(async () => touch("Ana").onPanResponderMove(null, { dx: 80, dy: 0 }));
    await draw([...all]);
    expect(rn.made).toBe(before);
    expect(touch("Ana").onPanResponderTerminationRequest()).toBe(false);
  });

  it("moves as globals.css says", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const frames = (name: string) => css.split(`@keyframes ${name} {`)[1].split("\n}")[0];
    expect(frames("deck-rise")).toContain(`translateY(${DECK_MOVES.rise.y[0][1]}px) scale(${DECK_MOVES.rise.scale[0][1]})`);
    expect(frames("deck-pop-in")).toMatch(new RegExp(`0% \\{\\s*transform: scale\\(${DECK_MOVES.pop.scale[0][1]}\\)`));
    expect(frames("deck-pop-in")).toMatch(new RegExp(`${DECK_MOVES.pop.scale[1][0] * 100}% \\{\\s*transform: scale\\(${DECK_MOVES.pop.scale[1][1]}\\)`));
    expect(frames("deck-pop-out")).toContain(`scale(${DECK_MOVES.leave.scale[1][1]})`);
    expect(frames("deck-float")).toContain(`translate: 0 ${DECK_MOVES.float.up}px`);
    const web = readFileSync("src/components/feed/RehypeDeck.tsx", "utf8");
    for (const [m, name] of [["rise", "deck-rise"], ["pop", "deck-pop-in"], ["leave", "deck-pop-out"]] as const)
      expect(web, name).toContain(`${name} ${DECK_MOVES[m].ms / 1000}s`);
    expect(web).toContain(`f.seat * ${DECK_MOVES.rise.stagger}}ms cubic-bezier(${DECK_MOVES.rise.curve.join(", ")})`);
  });
});

type Answer = { data: unknown; error: unknown };
const db = (answers: Record<string, Answer>) => {
  const asked: [string, Record<string, unknown>][] = [];
  return {
    asked,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      asked.push([fn, args]);
      return answers[fn] ?? { data: [], error: null };
    },
  };
};
const hyper = { id: "h1", name: null, username: "cy", avatar_url: null, hue: null };

describe("what the faces are read from", () => {
  it("names the hypers you follow on this Shot", async () => {
    const d = db({ hype_proof: { data: [{ target_id: "s1", previewers: [hyper], friend_count: 4 }], error: null } });
    const got = await loadFaces(d, "s1", "me");
    expect(got.hypers).toMatchObject([{ userId: "h1", name: "cy", hue: 200 }]);
    expect(got.friendCount).toBe(4);
    expect(d.asked).toContainEqual(["hype_proof", { p_target_type: "shot", p_target_ids: ["s1"] }]);
  });

  it("a refused read draws no faces and breaks nothing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const got = await loadFaces(db({ hype_proof: { data: null, error: { message: "no" } } }), "s1", "me");
    expect(got).toMatchObject({ hypers: [], friendCount: 0 });
  });

  it("the full list comes a page at a time, and a refusal is not an empty list", async () => {
    const full = Array.from({ length: HYPERS_PAGE }, (_, i) => ({ ...hyper, id: String(i), relation: "other" }));
    const d = db({ hyped_by: { data: full, error: null } });
    expect((await loadHypedBy(d, "s1", 30)).last).toBe(false);
    expect(d.asked).toEqual([["hyped_by", { p_target_type: "shot", p_target_id: "s1", p_limit: 30, p_offset: 30 }]]);
    expect((await loadHypedBy(db({ hyped_by: { data: full.slice(1), error: null } }), "s1", 0)).last).toBe(true);
    await expect(loadHypedBy(db({ hyped_by: { data: null, error: { message: "no" } } }), "s1", 0)).rejects.toThrow();
  });
});

const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import .*$/gm, "");

describe("where they sit on the screen", () => {
  const shots = code("apps/mobile/app/(tabs)/shots.tsx");
  const sheets = code("apps/mobile/src/shots/FaceSheets.tsx");

  it("above the author, for the Shot on screen and the next one only", () => {
    const words = shots.slice(shots.indexOf("<View style={[styles.words, "));
    expect(words.indexOf("<FaceDeck")).toBeGreaterThan(-1);
    expect(words.indexOf("<FaceDeck")).toBeLessThan(words.indexOf("style={styles.author}"));
    expect(shots).toContain("near={index === current || index === current + 1}");
    expect(shots).toContain("if (!near || !viewerId) return;");
  });

  it("a hyper opens the list, a rehyper opens the reply", () => {
    expect(shots).toContain('p.mark === "hype" ? setHypedBy(true) : setReplyTo(p)');
  });

  it("your own face takes a seat as you tap rehype", () => {
    expect(shots).toContain("seatDeck(people.others, people.me ?? self, rehyped)");
  });

  it("says the website's words", () => {
    const web = code("src/components/feed/RehypeReplySheet.tsx");
    const list = code("src/components/hype/HypedBySheet.tsx");
    const emoji = /const REACTIONS = (\[.*?\])/;
    expect(sheets.match(emoji)![1]).toBe(web.match(emoji)![1]);
    for (const words of ["Your rehype", "You rehyped this", "Rehyped this to their followers", "Say something about it…"]) {
      expect(web, words).toContain(words);
      expect(sheets, words).toContain(words);
    }
    for (const label of Object.values(RELATION)) if (label) expect(list, label).toContain(`"${label}"`);
  });

  it("a reply that did not send says so and keeps what you wrote", () => {
    const send = sheets.slice(sheets.indexOf("async function send"), sheets.indexOf("return (", sheets.indexOf("async function send")));
    expect(send).toMatch(/if \(!\(await sendRehypeReply\([^;]*\)\)\) \{\s*setState\("failed"\);\s*return;/);
    expect(send.indexOf('setState("failed")')).toBeLessThan(send.indexOf('setNote("")'));
  });
});
