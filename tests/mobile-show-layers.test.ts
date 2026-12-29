import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { lookFor } from "../packages/core/src/show-looks";
import { DESIGN_WIDTH, LAYER_TYPES, LOOKS, layerBox, type ShowLayer, type LayerType } from "../packages/core/src/show-layers";
import { boxStyle, textStyle, gradientOf, paddingOf, borderOf, shadowOf } from "../apps/mobile/src/shows/look-style";
import {
  CALLOUT_FLIP_Y,
  DRAWN,
  OPENS,
  DISC_STOPS,
  calloutFor,
  discWedges,
  hasUndrawn,
  linkHost,
  placeLayer,
} from "../apps/mobile/src/shows/layers";

/**
 * The phone draws a Show's words, emoji, songs, mentions, tags, links,
 * places and times as the web's LayerView does. The pure parts are driven;
 * the sizes, which live in JSX, are read against the web's own file.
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

const layer = (type: LayerType, payload: unknown, over: Partial<ShowLayer> = {}): ShowLayer =>
  ({ id: "l", type, x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload, ...over }) as ShowLayer;

describe("a look becomes native styles", () => {
  it("a gradient plate is handed back to paint, not set as a colour", () => {
    const lime = boxStyle(lookFor("mention", 1).box);
    expect(lime.gradient).toEqual({ from: "#a3e635", to: "#22c55e" });
    expect(lime.style.backgroundColor).toBeUndefined();
    expect(gradientOf("#fff")).toBeNull();
  });

  it("Night keeps its translucent fill, hairline and chip corner and padding", () => {
    const night = boxStyle(lookFor("hashtag", 0).box);
    expect(night.style).toMatchObject({
      backgroundColor: "rgba(10,10,10,0.64)",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.15)",
      borderRadius: 14,
      paddingTop: 7,
      paddingRight: 14,
      paddingBottom: 7,
      paddingLeft: 14,
    });
    expect(night.gradient).toBeNull();
  });

  it("a corner given as a share stays a share until the box has a size", () => {
    expect(boxStyle(lookFor("sticker", 1).box).radiusShare).toBe(0.3);
    expect(boxStyle(lookFor("sticker", 2).box).radiusShare).toBe(0.5);
    expect(boxStyle(lookFor("sticker", 1).box).style.borderRadius).toBeUndefined();
  });

  it("Ambient wears the layer's own colour", () => {
    expect(boxStyle(lookFor("time", 4, "#123456").box).style.backgroundColor).toBe("#123456");
  });

  it("the Bare emoji's drop shadow and the Plain words' shadow carry over", () => {
    expect(boxStyle(lookFor("sticker", 0).box).style).toMatchObject({
      shadowColor: "rgba(0,0,0,0.55)",
      shadowOffset: { width: 0, height: 6 },
      shadowRadius: 7,
    });
    expect(textStyle(lookFor("text", 0).title)).toMatchObject({
      color: "#ffffff",
      textShadowColor: "rgba(0,0,0,0.65)",
      textShadowOffset: { width: 0, height: 2 },
      textShadowRadius: 14,
    });
  });

  it("Outline's words take the stroke's colour, since native text has no stroke", () => {
    const outline = textStyle(lookFor("text", 2).title);
    expect(outline.color).toBe("#a3e635");
  });

  it("the shorthand readers", () => {
    expect(paddingOf(14)).toEqual({ padding: 14 });
    expect(paddingOf("8px 8px 0")).toEqual({ paddingTop: 8, paddingRight: 8, paddingBottom: 0, paddingLeft: 8 });
    expect(borderOf("3px solid #ffffff")).toEqual({ borderWidth: 3, borderColor: "#ffffff" });
    expect(shadowOf("0 0 16px rgba(255,208,0,0.75), 0 0 34px rgba(255,208,0,0.45)")).toEqual({
      x: 0,
      y: 0,
      blur: 16,
      color: "rgba(255,208,0,0.75)",
    });
  });

  it("every look of every drawn kind converts without leaving a CSS-only value behind", () => {
    for (const type of DRAWN) {
      for (let i = 0; i < LOOKS[type]; i++) {
        const look = lookFor(type, i);
        const box = boxStyle(look.box);
        for (const key of Object.keys(box.style)) {
          expect(["backdropFilter", "filter", "boxShadow", "border", "background"]).not.toContain(key);
        }
        for (const v of Object.values(box.style)) expect(String(v)).not.toMatch(/linear-gradient|px/);
        for (const css of [look.title, look.sub]) {
          for (const v of Object.values(textStyle(css))) {
            expect(String(v)).not.toMatch(/linear-gradient|px/);
          }
        }
      }
    }
  });
});

describe("where a layer sits", () => {
  it("lands where the web's scaled stack puts it", () => {
    const frame = { width: 780, height: 1600 };
    const l = layer("text", { text: "hi" }, { x: 0.25, y: 0.4, scale: 2, rotation: 10 });
    const k = frame.width / DESIGN_WIDTH;
    const web = layerBox(l, { width: DESIGN_WIDTH, height: frame.height / k });
    const at = placeLayer(l, frame);
    expect(at.x).toBeCloseTo(web.left * k);
    expect(at.y).toBeCloseTo(web.top * k);
    expect(at.scale).toBe(4);
    expect(at.rotate).toBe("10deg");
  });
});

describe("what a tap opens", () => {
  it("a mention, its profile", () => {
    expect(calloutFor(layer("mention", { username: "ana" }))).toEqual({
      kind: "Mention",
      title: "@ana",
      go: "Open profile",
      to: { route: "/u/ana" },
      up: false,
    });
  });

  // 18 Dec 2026: the phone has the tag page now, so a tag opens it, as the web's does.
  it("a tag, its page", () => {
    expect(calloutFor(layer("hashtag", { tag: "diwali" }))?.to).toEqual({ route: "/tag/diwali" });
    expect(calloutFor(layer("hashtag", { tag: "a b" }))?.to).toEqual({ route: "/tag/a%20b" });
  });

  it("a link, the whole address, named by its host", () => {
    const c = calloutFor(layer("link", { url: "https://www.example.com/a?b=1" }));
    expect(c).toMatchObject({ kind: "Link", title: "example.com", sub: "https://www.example.com/a?b=1", go: "Open link" });
    expect(c?.to).toEqual({ url: "https://www.example.com/a?b=1" });
    expect(linkHost("not a url")).toBe("not a url");
  });

  it("a place, a map search with its area", () => {
    const c = calloutFor(layer("location", { place: "Hauz Khas", area: "Delhi, India" }));
    expect(c?.to).toEqual({
      url: "https://www.google.com/maps/search/?api=1&query=Hauz%20Khas%2C%20Delhi%2C%20India",
    });
    expect(c?.sub).toBe("Delhi, India");
  });

  // 18 Dec 2026: the phone has the sound page now, so Open song goes there, as the web's does.
  it("a song opens its sound page; Music only is not pressable", () => {
    const song = { id: "s/1", title: "T", artist: "A", artwork: null, preview: null };
    expect(calloutFor(layer("music", song))).toEqual({ kind: "Song", title: "T", sub: "A", go: "Open song", to: { route: "/sound/s%2F1" }, up: false });
    expect(calloutFor(layer("music", { ...song, style: "only" }))).toBeNull();
  });

  it("words, emoji and the time let a tap through to the Show", () => {
    expect(calloutFor(layer("text", { text: "hi" }))).toBeNull();
    expect(calloutFor(layer("sticker", { emoji: "🔥" }))).toBeNull();
    expect(calloutFor(layer("time", { at: "2026-12-15T10:00:00Z" }))).toBeNull();
  });

  it("opens upward past the web's line, and the line is the web's", () => {
    expect(calloutFor(layer("mention", { username: "a" }, { y: CALLOUT_FLIP_Y }))?.up).toBe(false);
    expect(calloutFor(layer("mention", { username: "a" }, { y: CALLOUT_FLIP_Y + 0.01 }))?.up).toBe(true);
    const web = readFileSync("src/components/shows/StickerCallout.tsx", "utf8").match(/CALLOUT_FLIP_Y = ([\d.]+);/)?.[1];
    expect(Number(web)).toBe(CALLOUT_FLIP_Y);
  });
});

describe("which Shows still say 'open it on the web'", () => {
  // 15 Dec 2026: polls and questions are drawn and answered now
  // (tests/mobile-show-answers.test.ts), then quizzes, sliders and
  // countdowns (tests/mobile-show-live-stickers.test.ts).
  // 16 Dec 2026: Add yours is drawn now (fourteen).
  // 17 Dec 2026: posts, Shots, Spotlight pages and Hype cards too, so every
  // kind the core knows is drawn.
  it("the kinds drawn are exactly these eighteen: every kind there is", () => {
    expect([...DRAWN].sort()).toEqual([
      "addyours",
      "countdown",
      "hashtag",
      "hypecard",
      "link",
      "location",
      "mention",
      "music",
      "poll",
      "post",
      "question",
      "quiz",
      "shot",
      "slider",
      "spotlight",
      "sticker",
      "text",
      "time",
    ]);
    expect([...DRAWN].sort()).toEqual([...LAYER_TYPES].sort());
    expect(hasUndrawn([layer("time", { at: "2026-12-15T10:00:00Z" })])).toBe(false);
  });

  it("only one with a kind the phone does not draw", () => {
    expect(hasUndrawn([layer("text", { text: "a" }), layer("music", {})])).toBe(false);
    // 16 Dec 2026: Add yours is drawn. 17 Dec 2026: so is a Spotlight page;
    // only a kind the phone has never heard of still counts.
    expect(hasUndrawn([layer("text", { text: "a" }), layer("addyours", {})])).toBe(false);
    expect(hasUndrawn([layer("text", { text: "a" }), layer("spotlight", {})])).toBe(false);
    expect(hasUndrawn([layer("text", { text: "a" }), layer("hypecard", {}), layer("post", {}), layer("shot", {})])).toBe(false);
    expect(hasUndrawn([layer("text", { text: "a" }), { ...layer("text", {}), type: "hologram" } as never])).toBe(true);
    expect(hasUndrawn([layer("quiz", {}), layer("slider", {}), layer("countdown", {})])).toBe(false);
    expect(hasUndrawn([layer("poll", {}), layer("question", {})])).toBe(false);
    expect(hasUndrawn([])).toBe(false);
  });
});

describe("the disc", () => {
  it("goes all the way round from 30 degrees, starting and ending pink", () => {
    const w = discWedges(48);
    expect(w).toHaveLength(48);
    expect(w[0].from).toBe(30);
    expect(w[47].to).toBe(390);
    expect(w[0].color).toMatch(/^#f[0-9a-f]a[0-9a-f]d[0-9a-f]$/);
    expect(DISC_STOPS[0]).toBe(DISC_STOPS[DISC_STOPS.length - 1]);
    expect(new Set(w.map((x) => x.color)).size).toBeGreaterThan(20);
  });
});

describe("the sizes are the web's", () => {
  const PHONE = code("apps/mobile/src/shows/LayerStack.tsx");
  const WEB = code("src/components/shows/LayerView.tsx");

  const cases: [string, RegExp, RegExp][] = [
    ["text size and width", /maxWidth: DESIGN_WIDTH \* 0\.78,\s*fontSize: 34,/, /maxWidth: DESIGN_WIDTH \* 0\.78[\s\S]*?\}, 34,/],
    ["emoji size", /fontSize: 56, lineHeight: 1 \}/, /emoji: \{ fontSize: 56,/],
    ["mention size", /@\{username\}/, /ink\(look\.title, 15\)\}>@\{username\}/],
    ["tag size", /#\{tag\}/, /ink\(look\.title, 15\)\}>#\{tag\}/],
    ["link chip", /gap: 9, maxWidth: 230/, /gap: 9, maxWidth: 230[\s\S]*?ink\(look\.title, 12\.5\)/],
    ["place chip", /gap: 7, maxWidth: 260/, /gap: 7, maxWidth: 260[\s\S]*?ink\(look\.title, 14,[\s\S]*?ink\(look\.sub, 10\.5,/],
    ["time size", /fontSize: 17, fontVariantNumeric/, /ink\(look\.title, 17,/],
    ["banner song", /\{disc\(34\)\}\s*\{lines\(12\.5, 11\)\}/, /<Disc size=\{34\} artwork=\{track\.artwork\} \/>\s*\{lines\(12\.5, 11\)\}/],
    ["cd song", /\{disc\(92\)\}/, /<Disc size=\{92\}[\s\S]*?maxWidth: 170 \}\}>\s*\{lines\(12, 10\)\}/],
    ["waves song", /gap: 10, maxWidth: 240/, /gap: 10, maxWidth: 240[\s\S]*?WaveBar[\s\S]*?\{lines\(12\.5, 11\)\}/],
    ["type song", /fontSize: 26, letterSpacing: "-0\.03em"/, /ink\(look\.title, 26,[\s\S]*?letterSpacing: -0\.78/],
    ["cover song", /width: 132, padding: 7/, /width: 132, padding: 7[\s\S]*?\{lines\(12, 10\.5\)\}/],
  ];

  for (const [name, web, phone] of cases) {
    it(name, () => {
      expect(WEB).toMatch(web);
      expect(PHONE).toMatch(phone);
    });
  }

  it("the callout is the web's card", () => {
    const callout = code("src/components/shows/StickerCallout.tsx");
    expect(callout).toMatch(/width: 196,/);
    expect(PHONE).toMatch(/const CALLOUT_WIDTH = 196;/);
    expect(PHONE).toMatch(/backgroundColor: "rgba\(12,12,12,0\.9\)"/);
    expect(PHONE).toMatch(/\{ top: at\.y \+ half \+ 11 \}/);
  });

  it("each layer is centred on its point and turned and scaled about its centre", () => {
    expect(PHONE).toMatch(/left: at\.x - DESIGN_BOX \/ 2, top: at\.y - DESIGN_BOX_HEIGHT \/ 2/);
    expect(PHONE).toMatch(/transform: \[\{ rotate: at\.rotate \}, \{ scale: at\.scale \}\]/);
    expect(PHONE).toMatch(/alignItems: "center",\s*justifyContent: "center",/);
  });

  // 15 Dec 2026: and the kinds you answer in place.
  // 17 Dec 2026: and a Shot or Hype card, which open their screen, but not
  // in the editor's preview.
  it("only the kinds that open or answer something take a finger", () => {
    // `results`: the author's own answerable sticker opens its results (21 Dec 2026).
    expect(PHONE).toMatch(/pointerEvents=\{tap \|\| results \|\| ANSWERED\.has\(layer\.type\) \|\| \(OPENS\.has\(layer\.type\) && !live\.preview\) \? "box-none" : "none"\}/);
    expect([...OPENS].sort()).toEqual(["hypecard", "shot"]);
  });
});

describe("the viewer draws them", () => {
  const VIEWER = code("apps/mobile/app/shows/[showId].tsx");

  it("above the gesture surface and below the bars", () => {
    const surface = VIEWER.indexOf("{...pan.panHandlers}");
    const stack = VIEWER.indexOf("<LayerStack\n        layers={show.layers}\n        frame={frame}");
    const bars = VIEWER.indexOf("styles.bars");
    expect(surface).toBeGreaterThan(-1);
    expect(stack).toBeGreaterThan(surface);
    expect(bars).toBeGreaterThan(stack);
  });

  // 16 Dec 2026: `away` joined the list (a screen pushed over the viewer
  // holds it too; tests/mobile-shows-watch.test.ts).
  it("an open callout holds the Show", () => {
    // The results sheet holds it too (21 Dec 2026), and the reply box (29 Dec 2026).
    expect(VIEWER).toMatch(/const paused = held \|\| menuOpen \|\| calloutOpen \|\| results !== null \|\| away \|\| replying;/);
  });
});
