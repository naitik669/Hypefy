import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { hypersToDeck } from "@/lib/hype-proof";
import { DECK_SEATS } from "@/lib/rehype";
import type { Previewer } from "@/lib/hype-proof";

/**
 * The people you follow who hyped this, as faces that float over the photo.
 *
 * The same deck the rehypes use — the floating, the tilt, the drag, the
 * throw — with a star on each face instead of the loop. Reused rather than
 * rebuilt: a second copy of that gesture code is a second set of the bugs
 * it took to get right.
 */

const ME = "me-1";
const p = (over: Partial<Previewer> & { id: string }): Previewer => ({
  name: "Mayo",
  username: "mayo",
  avatar_url: null,
  hue: 200,
  ...over,
});

describe("turning hypers into faces", () => {
  it("carries across what a face needs to be drawn", () => {
    const [face] = hypersToDeck([p({ id: "u1", name: "Spidey", username: "spidey", hue: 42 })], ME);
    expect(face).toMatchObject({
      userId: "u1",
      name: "Spidey",
      username: "spidey",
      hue: 42,
      isMe: false,
    });
  });

  it("knows which one is you", () => {
    const faces = hypersToDeck([p({ id: "u1" }), p({ id: ME })], ME);
    expect(faces.map((f) => f.isMe)).toEqual([false, true]);
  });

  it("falls back the same way the sentence does, rather than drawing a blank", () => {
    // An avatar with no name renders its initial, and "" has none.
    expect(hypersToDeck([p({ id: "u1", name: null, username: "ghost" })], ME)[0].name).toBe("ghost");
    expect(hypersToDeck([p({ id: "u1", name: "  ", username: null })], ME)[0].name).toBe("Someone");
  });

  it("gives a missing hue the same default the line gives it", () => {
    expect(hypersToDeck([p({ id: "u1", hue: null })], ME)[0].hue).toBe(200);
  });

  it("never seats more faces than the deck has seats", () => {
    const many = Array.from({ length: 9 }, (_, i) => p({ id: `u${i}` }));
    expect(hypersToDeck(many, ME).length).toBe(DECK_SEATS);
  });

  it("and keeps the order it was given, which is already ranked", () => {
    const faces = hypersToDeck([p({ id: "a" }), p({ id: "b" }), p({ id: "c" })], ME);
    expect(faces.map((f) => f.userId)).toEqual(["a", "b", "c"]);
  });

  it("nobody hyped it, nobody is drawn", () => {
    expect(hypersToDeck([], ME)).toEqual([]);
  });
});

describe("the mark on the face", () => {
  const deck = readFileSync("src/components/feed/RehypeDeck.tsx", "utf8");
  const markFn = deck.slice(deck.indexOf("function DeckMark"));
  // Both branches say "No plate" now, so the split is on the sentence only
  // the rehype one has.
  const split = markFn.indexOf("It was a lime square");
  const hype = markFn.slice(0, split);
  const rehype = markFn.slice(split);

  it("is the deck's own, told which glyph to wear", () => {
    // One deck, two marks. A second copy of the float-and-throw code would
    // be a second copy of the bugs it took to get right.
    expect(deck).toContain('mark = "rehype"');
    expect(deck).toContain('mark: "rehype" | "hype"');
  });

  it("is the hype button's own star, not a second drawing of one", () => {
    // Hand-drawn, the points came out spiked. The button's curve is not in
    // its path — it comes from a round join on a stroke the same colour as
    // the fill, at that weight. Reusing the component is the only way the
    // two stay the same shape.
    expect(hype).toContain("<HypeIcon");
    expect(hype).toContain("strokeWidth={2.2}");
    const card = readFileSync("src/components/feed/FeedCard.tsx", "utf8");
    expect(card, "the button's own weight").toContain("strokeWidth={2.2}");
  });

  it("the gold has a middle, not just two ends", () => {
    // Two stops ran straight from lit to deep, so the middle of the star —
    // which is most of it at 17px — sat on the blend rather than on gold.
    expect(deck).toContain("var(--color-hype-pale)");
    expect(deck).toContain("var(--color-hype)");
    expect(deck).toContain("var(--color-hype-deep)");
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("--color-hype-pale:");
    expect(css).toContain("--color-hype-deep:");
  });

  it("and every gradient is tokens, not hexes in a component", () => {
    const defs = deck.slice(deck.indexOf("function HypeGradientDefs"), deck.indexOf("function DeckMark"));
    expect(defs).not.toMatch(/#[0-9a-fA-F]{6}/);
  });

  it("one definition serves every mark on the page", () => {
    // A per-instance id would mean one copy of an identical gradient per
    // face. VerifiedStar already settled this; same fixed ids here.
    expect(deck).toContain('const HYPE_GRAD = "hypeStarGrad"');
    expect(deck.match(/<HypeGradientDefs \/>/g)?.length).toBe(1);
  });

  it("the star's stroke matches its fill, or the points go spiky", () => {
    // The curve is a round join on a same-coloured stroke. A stroke of any
    // other colour reshapes the star rather than just recolouring its edge.
    expect(hype).toContain("fill={`url(#${HYPE_GRAD})`}");
    expect(hype).toContain("stroke={`url(#${HYPE_GRAD})`}");
  });

  it("the star sits bare on the face — no plate, no shadow", () => {
    // A star is legible as itself. What stands in for a shadow is the
    // gradient's deep end.
    expect(hype).not.toContain("bg-black/55");
    expect(hype).not.toContain("drop-shadow");
    expect(hype).not.toContain("boxShadow");
  });

  it("and the rehype has lost its plate too", () => {
    // It was a lime square: the only square in a deck of squircles, the
    // biggest thing in the row, carrying a white loop at 1.5:1.
    expect(rehype).not.toContain("rounded-[30%]");
    expect(rehype).not.toContain("background:");
    expect(rehype).not.toContain("width: box");
  });

  it("the loop is drawn in plain white", () => {
    // Naitik, 1 Dec 2026: the rehype pop-up's colour simplified, to white.
    // It was a lime-to-green gradient. Comments stripped so a sentence about
    // the old gradient cannot satisfy or fail this.
    const code = rehype.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).toMatch(/<RehypeIcon[^>]*\bstroke="white"/);
    expect(code).not.toContain("url(#");
  });

  it("and the lime gradient it used is gone from the deck entirely", () => {
    const code = deck.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toContain("rehypeLoopGrad");
    expect(code).not.toContain("var(--color-accent-lit)");
    expect(code).not.toContain("var(--color-accent-turn)");
  });

  it("so it carries the row's one shadow, because nothing is behind it", () => {
    // The star keeps its mass from the gradient's deep end; a lime line on
    // a bright frame has nothing to fall back on.
    expect(rehype).toContain("drop-shadow-");
    expect(hype).not.toContain("drop-shadow");
  });

  it("and the loop is the rehype button's own, not a copy of its path", () => {
    // Same lesson as the star: a hand-copied path drifts from the button
    // the first time either is touched.
    expect(deck).toContain("<RehypeIcon");
    expect(deck).not.toContain("M13 18H7a2 2 0 0 1-2-2V6");
  });

  it("drawn inactive, so nothing repaints the white", () => {
    // `active` paints the icon text-accent and thickens the line, which
    // would turn the white mark lime again.
    const code = rehype
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toContain("active");
  });
});

describe("where the two crowds sit", () => {
  const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
  const card = read("src/components/feed/FeedCard.tsx");
  const reel = read("src/components/shots/ReelsFeed.tsx");

  it("is one row, not two", () => {
    // Two decks side by side put six faces on a photograph, which reads as
    // clutter rather than as people.
    for (const [name, src] of [["post", card], ["shot", reel]] as const) {
      expect(src.match(/<RehypeDeck/g)?.length, name).toBe(1);
      expect(src, name).toContain("seated={faces}");
      expect(src, name).toContain("mergeDecks(");
    }
  });

  it("on a post it keeps clear of the speaker, which owns the other corner", () => {
    const deck = card.indexOf("<RehypeDeck");
    expect(deck).toBeGreaterThan(-1);
    expect(card.slice(deck - 120, deck)).toContain("left-7");
  });

  it("a tap goes wherever that face's own mark points", () => {
    // A rehype is something to reply to; a hype is a name on a list. One
    // row carries both, so one handler has to tell them apart.
    for (const [name, src] of [["post", card], ["shot", reel]] as const) {
      expect(src, name).toContain('person.mark === "hype"');
      expect(src, name).toContain("setHypedBySheet(true)");
      expect(src, name).toContain("setReplyTo(person)");
    }
  });
});

describe("the hype line, and where it is no longer", () => {
  const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
  const line = read("src/components/hype/HypeProofLine.tsx");
  const reel = read("src/components/shots/ReelsFeed.tsx");
  const feedShot = read("src/components/feed/ShotFeedCard.tsx");
  const card = read("src/components/feed/FeedCard.tsx");

  it("carries names only — the deck above it has the faces", () => {
    // The same people twice on one screen is worse than either alone.
    expect(line).toContain("const faces = glass || !wantFaces ? [] : previewers.slice(0, 3);");
    // A post with a photo carries the deck, so its line asks for no faces.
    expect(card).toContain("faces={images.length === 0}");
  });

  it("is one line that truncates rather than wrapping", () => {
    expect(line).toContain("truncate whitespace-nowrap");
  });

  it("has no bubble behind it", () => {
    expect(line).not.toContain("bg-white/[0.14]");
    expect(line).not.toContain("backdrop-blur-md");
  });

  it("and is dimmer than the caption it sits under", () => {
    // The caption is what the author said; this is a footnote about it.
    expect(line).toContain("text-white/55");
  });

  it("still sits under a post and under a Shot in the feed", () => {
    // Removing it from the reel is not removing it: on a card you are
    // scrolling past, the names are the whole signal.
    expect(card, "post").toContain("<HypeProofLine");
    expect(feedShot, "Shot card in the feed").toContain("<HypeProofLine");
  });

  it("but never in the reel, where the deck is already saying it", () => {
    // Reported watching a Shot: the faces of the two people who hyped it,
    // and immediately beneath them "AMAN, MEHUL & 1 other hyped this".
    // One screen, one Shot, the same people twice.
    expect(reel).not.toContain("<HypeProofLine");
    expect(reel).not.toContain("components/hype/HypeProofLine");
  });

  it("and the full list is still reachable from the faces themselves", () => {
    // The line was one way in. It must not have been the only one.
    expect(reel).toContain("setHypedBySheet(true)");
    expect(reel).toContain("<HypedBySheet");
  });
});

describe("a Shot's caption is a label on the video, not a paragraph", () => {
  const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
  // Look B, 31 Dec 2026: the line is ShotLine's; tests/shot-look mounts it.
  const reel = read("src/components/shots/ReelsFeed.tsx");
  const line = read("src/components/shots/ShotLine.tsx");

  it("one line in the reel, where the video is the thing", () => {
    expect(reel).toContain("<ShotLine caption={caption}");
    expect(line).toContain('open ? "whitespace-pre-line break-words" : "truncate"');
  });

  it("and the rest is still one tap away rather than cut off", () => {
    // Clamping to a line must not mean losing what the author wrote.
    expect(line).toContain('{open ? "less" : "more"}');
    expect(line).toContain("onOpen(!open)");
  });
});

describe("the face behind the letter", () => {
  const avatar = readFileSync("src/components/ui/Avatar.tsx", "utf8");

  it("the gradient turns the hue instead of draining it", () => {
    // It ran 52% lightness to 38% at a lower saturation, which on half the
    // hues landed in olive or mud. Holding both and carrying the hue round
    // keeps every avatar the colour it started as.
    const stops = [...avatar.matchAll(/hsl\(\$\{[^}]+\} (\d+)% (\d+)%\)/g)].map((m) => ({
      sat: Number(m[1]),
      light: Number(m[2]),
    }));
    expect(stops.length, "three stops").toBe(3);
    const lightest = Math.max(...stops.map((c) => c.light));
    const darkest = Math.min(...stops.map((c) => c.light));
    expect(lightest - darkest, "lightness travelled").toBeLessThanOrEqual(10);
    expect(darkest, "never falls to mud").toBeGreaterThanOrEqual(50);
    expect(Math.min(...stops.map((c) => c.sat)), "saturation held").toBeGreaterThanOrEqual(60);
    expect(avatar, "the hue carried round").toContain("(hue + 36) % 360");
  });

  it("and the letter keeps a shadow, since the dark end is gone", () => {
    // White on a 57% hue is about 3.6:1, and an initial at 40% of a 34px
    // face is not large text. The shadow is what carries it.
    expect(avatar).toContain("textShadow");
  });
});

describe("how the faces float", () => {
  const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
  const deck = read("src/components/feed/RehypeDeck.tsx");
  const css = read("src/app/globals.css");

  it("slowly — a cycle you notice only if you look for it", () => {
    // The first cycles were short enough that three faces bobbing in the
    // corner pulled the eye off the photograph they sit on.
    const cycle = deck.match(/deck-float \$\{([\d.]+) \+ f\.seat \* ([\d.]+)\}s/);
    expect(cycle, "float cycle not found").not.toBeNull();
    expect(Number(cycle![1])).toBeGreaterThanOrEqual(8);
    expect(Number(cycle![2])).toBeGreaterThanOrEqual(1);
  });

  it("and barely — slower must not also mean further", () => {
    // A long slow cycle over a big distance is a drift, not a float.
    const rise = css.match(/@keyframes deck-float \{[\s\S]*?translate: 0 (-?\d+)px;/);
    expect(rise, "deck-float keyframe not found").not.toBeNull();
    expect(Math.abs(Number(rise![1]))).toBeLessThanOrEqual(4);
  });

  it("each on its own cycle, or they bob as one block", () => {
    expect(deck).toContain("f.seat * 1.1}s ease-in-out infinite");
  });

  it("big enough to be a face rather than a dot", () => {
    expect(deck).toContain("  size = 42,");
  });

  it("the wave between the seats is a lean, not a staircase", () => {
    // At 0.7 the middle face sat most of its own height above its
    // neighbours. Over video that read as three faces falling downstairs.
    const motion = read("packages/core/src/deck-motion.ts");
    const raise = motion.match(/const RAISE = \[([^\]]+)\]/)?.[1].split(",").map(Number);
    expect(raise, "RAISE not found").toBeTruthy();
    expect(Math.max(...raise!), "the highest seat").toBeLessThanOrEqual(0.5);
    const tilt = motion.match(/const TILT = \[([^\]]+)\]/)?.[1].split(",").map(Number);
    expect(Math.max(...tilt!.map(Math.abs)), "the steepest tilt").toBeLessThanOrEqual(5);
  });

  it("and SMALLER in a Shot, not bigger", () => {
    // It was 44, bigger than a post's, on the theory that a Shot is held
    // closer. Over video that made the three faces the loudest thing on
    // the screen, which is what was reported about this corner.
    const reel = read("src/components/shots/ReelsFeed.tsx");
    const shot = Number(reel.match(/<RehypeDeck[\s\S]{0,400}?size=\{(\d+)\}/)?.[1]);
    const post = Number(deck.match(/ {2}size = (\d+),/)?.[1]);
    expect(shot, "shot face size").toBe(28);
    expect(shot, "smaller than a post's").toBeLessThan(post);
  });

  it("the mark grows with the face rather than sitting at one size", () => {
    expect(deck.match(/size=\{Math\.round\(size \* scale\)\}/g)?.length, "both marks").toBe(2);
    expect(deck).toContain("markScale = 0.5");
  });

  it("at the same proportion on a Shot as on a post", () => {
    // They differed while the Shot's mark was a plate and the post's was
    // not. Both are bare glyphs now, so one number is right for both.
    const reel = read("src/components/shots/ReelsFeed.tsx");
    const shot = Number(reel.match(/markScale=\{([\d.]+)\}/)?.[1]);
    const post = Number(deck.match(/markScale = ([\d.]+)/)?.[1]);
    expect(shot, "shot markScale").toBe(post);
  });
});
