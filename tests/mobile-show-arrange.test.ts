import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import {
  BIN_HALF_WIDTH,
  BIN_HEIGHT,
  DROP,
  EMOJI,
  HOLD_MS,
  SLOP,
  addLayer,
  colourColumn,
  dropAt,
  finishTagIn,
  gripDown,
  gripMove,
  gripUp,
  holdCounts,
  opensAs,
  overBin,
  paintIn,
  photoTint,
  swatchOf,
  typeTagIn,
  writeTextIn,
  type Grip,
} from "../apps/mobile/src/create/arrange";
import { suggestPeople, suggestPlaces, suggestTags, type SuggestClient } from "../apps/mobile/src/shows/tag-suggest";
import { AMBIENT_LOOK, MAX_LAYERS, type ShowLayer } from "../packages/core/src/show-layers";
import { COLOUR_SWATCHES } from "../packages/core/src/show-looks";
import { ambientTint } from "../packages/core/src/ambient-tint";
import { isOpenPath } from "@/lib/invite-gate";

/**
 * Arranging a Show on the phone (17 Dec 2026): the web's ShowEditor, first
 * step — drag, pinch and turn, hold for the colours, the bin, words,
 * emoji, @mentions, #tags, places, the time and links.
 *
 * The rules are in arrange.ts and tag-suggest.ts, which take what they
 * talk to as arguments, so they are driven here. Source is read only for
 * what cannot be run: the screen's JSX, and that its numbers are the
 * web's.
 */

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
/** Comments out, block before line, so a comment cannot satisfy a check. */
const code = (p: string) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

const WEB = code("src/components/shows/ShowEditor.tsx");
const FRAME = { width: 390, height: 844 };

function layer(id: string, over: Partial<ShowLayer> = {}): ShowLayer {
  return { id, type: "text", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload: { text: id }, ...over } as ShowLayer;
}

describe("the numbers are the web's", () => {
  it("hold, slop, drop and bin", () => {
    expect(WEB).toContain(`const HOLD_MS = ${HOLD_MS};`);
    expect(WEB).toContain(`const SLOP = ${SLOP};`);
    expect(WEB).toContain(`const DROP = { x: ${DROP.x}, y: ${DROP.y}, scale: ${DROP.scale}, rotation: ${DROP.rotation} };`);
    expect(WEB).toContain(`ev.clientY > rect.bottom - ${BIN_HEIGHT} && Math.abs(ev.clientX - (rect.left + rect.width / 2)) < ${BIN_HALF_WIDTH}`);
    expect(WEB).toContain("const side = 110 * layer.scale;");
  });

  it("the emoji grid is the web's, in its order", () => {
    const list = WEB.match(/const EMOJI = \[([\s\S]*?)\] as const;/)?.[1] ?? "";
    const web = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(web.length).toBe(16);
    expect([...EMOJI]).toEqual(web);
  });

  it("the tray's tags are the web's, in its order, less Music (the songs step)", () => {
    const tray = code("src/components/shows/StickerTray.tsx");
    const block = tray.match(/export const TAGS: Tile\[\] = \[([\s\S]*?)\n\];/)?.[1] ?? "";
    const web = [...block.matchAll(/key: "(\w+)"/g)].map((m) => m[1]);
    const phoneSrc = code("apps/mobile/src/create/ShowTray.tsx");
    // 17 Dec 2026: the phone's Tile is generic over its key (tags or cards).
    const phoneBlock = phoneSrc.match(/export const TAGS: Tile<TagKey>\[\] = \[([\s\S]*?)\n\];/)?.[1] ?? "";
    const phone = [...phoneBlock.matchAll(/key: "(\w+)"/g)].map((m) => m[1]);
    expect(web).toContain("music");
    expect(phone).toEqual(web.filter((k) => k !== "music"));
    // Each tile's sample, zoom and tilt are the web's line for line.
    for (const key of phone) {
      const line = (src: string) => src.match(new RegExp(`\\{ key: "${key}",[^\\n]*`))?.[0];
      expect(line(phoneBlock), key).toBe(line(block));
    }
  });
});

describe("placing", () => {
  it("each new layer lands below and right of the last, wrapping after six", () => {
    expect(dropAt(0)).toEqual(DROP);
    expect(dropAt(1).x).toBeCloseTo(0.535);
    expect(dropAt(1).y).toBeCloseTo(0.505);
    expect(dropAt(6)).toEqual(DROP);
  });

  it("adds on top, where dropAt says, at the first look; refuses the thirteenth", () => {
    const two = addLayer([layer("a")], "sticker", { emoji: "🔥" }, "b")!;
    expect(two.map((l) => l.id)).toEqual(["a", "b"]);
    expect(two[1]).toMatchObject({ type: "sticker", look: 0, ...dropAt(1), payload: { emoji: "🔥" } });
    const full = Array.from({ length: MAX_LAYERS }, (_, i) => layer(`l${i}`));
    expect(addLayer(full, "text", { text: "x" }, "z")).toBeNull();
  });
});

describe("colours", () => {
  it("Ambient wears the photo's tint, and leaves it off for any other look", () => {
    const chip = layer("m", { type: "mention", payload: { username: "a" }, tint: "#123456" } as Partial<ShowLayer>);
    expect(paintIn([chip], "m", AMBIENT_LOOK, "#2a1b0c")[0]).toMatchObject({ look: AMBIENT_LOOK, tint: "#2a1b0c" });
    expect(paintIn([chip], "m", 2, "#2a1b0c")[0].tint).toBeUndefined();
    // Not known yet: Ambient without a tint, as the web does.
    expect("tint" in paintIn([chip], "m", AMBIENT_LOOK, null)[0]).toBe(false);
    expect("tint" in paintIn([chip], "m", 2, "#2a1b0c")[0]).toBe(false);
  });

  it("a swatch is the colour's own fill, or the tint for Ambient", () => {
    expect(swatchOf({ type: "mention", look: 1 }, null)).toBe(COLOUR_SWATCHES[1].background);
    expect(swatchOf({ type: "mention", look: AMBIENT_LOOK }, "#334455")).toBe("#334455");
    expect(swatchOf({ type: "mention", look: AMBIENT_LOOK }, null)).toBe(COLOUR_SWATCHES[AMBIENT_LOOK].background);
  });

  it("the column sits right of the layer, or left when the edge is near, and inside the frame", () => {
    const mid = colourColumn(layer("a", { type: "mention", x: 0.5, y: 0.5 }), FRAME);
    expect(mid.left).toBe(195 + 90 + 12);
    expect(mid.looks.length).toBe(COLOUR_SWATCHES.length);
    expect(mid.top).toBe(422 - (mid.looks.length * 46) / 2);
    const edge = colourColumn(layer("a", { type: "mention", x: 0.9, y: 0.02 }), FRAME);
    expect(edge.left).toBe(Math.max(8, 351 - 90 - 12 - 42));
    expect(edge.top).toBe(70);
  });
});

describe("tags and words", () => {
  it("a tag takes each keystroke; leaving it empty removes it", () => {
    const tag = layer("t", { type: "hashtag", payload: { tag: "" } });
    const typed = typeTagIn([tag], "t", "#weekend");
    expect(typed[0].payload).toEqual({ tag: "weekend" });
    expect(finishTagIn(typed, "t")).toHaveLength(1);
    expect(finishTagIn([tag], "t")).toEqual([]);
  });

  it("a link gets its scheme, and one that is not a link goes", () => {
    const link = layer("k", { type: "link", payload: { url: "hypefy.chat/x" } });
    expect(finishTagIn([link], "k")[0].payload).toEqual({ url: "https://hypefy.chat/x" });
    expect(finishTagIn([layer("k", { type: "link", payload: { url: "not a link" } })], "k")).toEqual([]);
  });

  it("a picked suggestion is the whole payload", () => {
    const place = layer("p", { type: "location", payload: { place: "Mum" } });
    expect(finishTagIn([place], "p", { place: "Mumbai", area: "Maharashtra, India" })[0].payload).toEqual({
      place: "Mumbai",
      area: "Maharashtra, India",
    });
  });

  it("words: an empty keystroke changes nothing; leaving empty removes the layer", () => {
    const words = layer("w", { payload: { text: "" } });
    expect(writeTextIn([words], "w", "", false)).toBeNull();
    expect(writeTextIn([words], "w", "hi", false)).toEqual({ layers: [{ ...words, payload: { text: "hi" } }], gone: false });
    expect(writeTextIn([words], "w", "  ", true)).toEqual({ layers: [], gone: true });
  });

  it("a tap on the selected layer opens its words, its tag or its card, and nothing else", () => {
    expect(opensAs(layer("a"))).toBe("text");
    expect(opensAs(layer("a", { type: "mention" }))).toBe("tag");
    expect(opensAs(layer("a", { type: "location" }))).toBe("tag");
    expect(opensAs(layer("a", { type: "sticker" }))).toBeNull();
    // 17 Dec 2026, step 2: a clock opens the countdown's time picker.
    expect(opensAs(layer("a", { type: "time" }))).toBe("clock");
    // 17 Dec 2026, step 2 (cards): a card opens to be written on again,
    // as the web's does.
    for (const type of ["poll", "question", "quiz", "slider", "countdown", "addyours"] as const) {
      expect(opensAs(layer("a", { type })), type).toBe("card");
    }
    expect(opensAs(null)).toBeNull();
  });
});

describe("the fingers", () => {
  const two = [layer("under", { x: 0.5, y: 0.5 }), layer("over", { x: 0.52, y: 0.5 })];
  const at = (x: number, y: number) => ({ x: x * FRAME.width, y: y * FRAME.height });

  it("down takes the top layer under the finger; on bare picture, the selected one; else nothing", () => {
    expect(gripDown(two, null, at(0.51, 0.5), FRAME)?.id).toBe("over");
    const bare = gripDown(two, "under", at(0.1, 0.1), FRAME)!;
    expect(bare).toMatchObject({ id: "under", empty: true, wasSelected: true });
    expect(gripDown(two, null, at(0.1, 0.1), FRAME)).toBeNull();
    // The target is 110px square about the centre, times the scale.
    expect(gripDown([layer("a")], null, { x: 195 + 54, y: 422 }, FRAME)?.id).toBe("a");
    expect(gripDown([layer("a")], null, { x: 195 + 56, y: 422 }, FRAME)).toBeNull();
    expect(gripDown([layer("a", { scale: 2 })], null, { x: 195 + 109, y: 422 }, FRAME)?.id).toBe("a");
  });

  it("a finger inside SLOP is still a tap; past it, a drag that remembers and selects once", () => {
    const g = gripDown([layer("a")], null, at(0.5, 0.5), FRAME)!;
    const still = gripMove(g, [{ x: 195 + SLOP - 1, y: 422 }], FRAME);
    expect(still).toMatchObject({ placed: null, remember: false, select: false });
    expect(still.grip.moved).toBe(false);
    const first = gripMove(g, [{ x: 195 + 39, y: 422 }], FRAME);
    expect(first).toMatchObject({ remember: true, select: true, hot: false });
    expect(first.placed?.x).toBeCloseTo(0.6);
    const second = gripMove(first.grip, [{ x: 195 + 78, y: 422 }], FRAME);
    expect(second).toMatchObject({ remember: false, select: false });
    expect(second.placed?.x).toBeCloseTo(0.7);
  });

  it("over the bin is hot, and letting go there bins it", () => {
    const g = gripDown([layer("a")], null, at(0.5, 0.5), FRAME)!;
    const bin = { x: 195, y: FRAME.height - 20 };
    const step = gripMove(g, [bin], FRAME);
    expect(step.hot).toBe(true);
    expect(gripUp(step.grip, bin, FRAME)).toEqual({ kind: "bin", id: "a" });
    expect(overBin({ x: 195 + BIN_HALF_WIDTH, y: FRAME.height - 20 }, FRAME)).toBe(false);
    expect(overBin({ x: 195, y: FRAME.height - BIN_HEIGHT }, FRAME)).toBe(false);
  });

  it("a second finger pinches from where both are now, sizing and turning", () => {
    const g = gripDown([layer("a")], null, at(0.5, 0.5), FRAME)!;
    const join = gripMove(g, [{ x: 195, y: 422 }, { x: 295, y: 422 }], FRAME);
    expect(join.grip.pinch).toBe(true);
    expect(join.remember).toBe(true);
    expect(join.placed).toBeNull();
    const spread = gripMove(join.grip, [{ x: 195, y: 422 }, { x: 395, y: 422 }], FRAME);
    expect(spread.placed?.scale).toBeCloseTo(2);
    const turned = gripMove(spread.grip, [{ x: 195, y: 422 }, { x: 195, y: 622 }], FRAME);
    expect(turned.placed?.rotation).toBe(90);
    // Already moving: the drag already took the undo step.
    const dragging = gripMove(g, [{ x: 250, y: 422 }], FRAME).grip;
    expect(gripMove(dragging, [{ x: 250, y: 422 }, { x: 300, y: 422 }], FRAME).remember).toBe(false);
    // On bare picture: nothing changed yet to undo.
    const bare = gripDown([layer("a")], "a", at(0.1, 0.1), FRAME)!;
    expect(gripMove(bare, [{ x: 10, y: 10 }, { x: 60, y: 10 }], FRAME).remember).toBe(false);
  });

  it("one finger of a pinch lifting carries on as a drag from where things are", () => {
    const g = gripDown([layer("a")], null, at(0.5, 0.5), FRAME)!;
    const join = gripMove(g, [{ x: 195, y: 422 }, { x: 295, y: 422 }], FRAME).grip;
    const spread = gripMove(join, [{ x: 195, y: 422 }, { x: 395, y: 422 }], FRAME).grip;
    const lifted = gripMove(spread, [{ x: 195, y: 422 }], FRAME);
    expect(lifted.grip).toMatchObject({ pinch: false, empty: false, start: { x: 195, y: 422 } });
    expect(lifted.grip.from.scale).toBeCloseTo(2);
    const on = gripMove(lifted.grip, [{ x: 234, y: 422 }], FRAME);
    expect(on.placed?.x).toBeCloseTo(0.6);
    expect(on.placed?.scale).toBeCloseTo(2);
  });

  it("a hold counts only for one still finger on a layer, and a held finger does not drag", () => {
    const g = gripDown([layer("a")], null, at(0.5, 0.5), FRAME)!;
    expect(holdCounts(g, 1)).toBe(true);
    expect(holdCounts(g, 2)).toBe(false);
    expect(holdCounts({ ...g, moved: true }, 1)).toBe(false);
    expect(holdCounts({ ...g, empty: true }, 1)).toBe(false);
    const held: Grip = { ...g, held: true };
    expect(gripMove(held, [{ x: 300, y: 422 }], FRAME).placed).toBeNull();
    expect(gripUp(held, { x: 195, y: 422 }, FRAME)).toEqual({ kind: "none" });
  });

  it("letting go: a tap selects, a tap on the selected opens, a tap on bare picture lets go", () => {
    const tap = gripDown([layer("a")], null, at(0.5, 0.5), FRAME)!;
    expect(gripUp(tap, { x: 195, y: 422 }, FRAME)).toEqual({ kind: "select", id: "a" });
    const again = gripDown([layer("a")], "a", at(0.5, 0.5), FRAME)!;
    expect(gripUp(again, { x: 195, y: 422 }, FRAME)).toEqual({ kind: "open", id: "a" });
    const bare = gripDown([layer("a")], "a", at(0.1, 0.1), FRAME)!;
    expect(gripUp(bare, { x: 39, y: 84 }, FRAME)).toEqual({ kind: "deselect" });
    // A drag on bare picture moves nothing.
    expect(gripMove(bare, [{ x: 200, y: 300 }], FRAME).placed).toBeNull();
    const dragged = gripMove(tap, [{ x: 250, y: 422 }], FRAME).grip;
    expect(gripUp(dragged, { x: 250, y: 422 }, FRAME)).toEqual({ kind: "none" });
  });
});

/** An 8-bit RGBA PNG of one colour, filter 0 on every row. */
function flatPng(side: number, rgb: [number, number, number]): Uint8Array {
  const raw = new Uint8Array(side * (side * 4 + 1));
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) raw.set([...rgb, 255], y * (side * 4 + 1) + 1 + x * 4);
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    new DataView(out.buffer).setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    return out;
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, side);
  new DataView(ihdr.buffer).setUint32(4, side);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", new Uint8Array(deflateSync(raw))), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe("the Ambient tint from the photo", () => {
  it("renders a 24px PNG, averages it, and deepens it as the web does", async () => {
    const asked: unknown[] = [];
    const tint = await photoTint("file://p.jpg", async (uri, size, format, quality) => {
      asked.push([uri, size, format, quality]);
      const bytes = flatPng(24, [200, 120, 40]);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    });
    expect(asked).toEqual([["file://p.jpg", { width: 24, height: 24 }, "png", 1]]);
    expect(tint).toBe(ambientTint({ r: 200, g: 120, b: 40 }));
  });

  it("is null, not a throw, when the picture cannot be read", async () => {
    expect(await photoTint("x", async () => new ArrayBuffer(4))).toBeNull();
    expect(
      await photoTint("x", async () => {
        throw new Error("gone");
      }),
    ).toBeNull();
  });
});

/** A fake query chain that records each step and answers with `rows`. */
function fakeClient(rows: unknown[] | null, error: unknown = null) {
  const steps: unknown[][] = [];
  const chain = {
    select: (c: string) => (steps.push(["select", c]), chain),
    eq: (c: string, v: unknown) => (steps.push(["eq", c, v]), chain),
    or: (f: string) => (steps.push(["or", f]), chain),
    order: (c: string, o: object) => (steps.push(["order", c, o]), chain),
    limit: (n: number) => (steps.push(["limit", n]), Promise.resolve({ data: rows, error })),
  };
  const client: SuggestClient = { from: (t: string) => (steps.push(["from", t]), chain) };
  return { client, steps };
}

describe("suggestions under a tag", () => {
  it("people: the chat composer's search, completed profiles, handle first", async () => {
    const { client, steps } = fakeClient([
      { id: "2", username: "kushal", display_name: "K", avatar_hue: 1, avatar_url: null },
      { id: "3", username: null, display_name: "Kush", avatar_hue: 1, avatar_url: null },
      { id: "1", username: "kush", display_name: "Naitik", avatar_hue: null, avatar_url: null },
    ]);
    const people = await suggestPeople(client, "@Kush");
    expect(steps).toEqual([
      ["from", "profiles"],
      ["select", "id, username, display_name, avatar_hue, avatar_url"],
      ["eq", "profile_completed", true],
      ["or", "username.ilike.kush*,display_name.ilike.*kush*"],
      ["limit", 20],
    ]);
    expect(people.map((p) => p.username)).toEqual(["kush", "kushal"]);
    expect(people[0].avatar_hue).toBe(280);
  });

  it("people: nothing typed, or a word that is not one, asks nothing", async () => {
    const { client, steps } = fakeClient([]);
    expect(await suggestPeople(client, "")).toEqual([]);
    expect(await suggestPeople(client, "a,b")).toEqual([]);
    expect(steps).toEqual([]);
  });

  it("people: a refused read is no suggestions", async () => {
    const { client } = fakeClient(null, { message: "nope" });
    expect(await suggestPeople(client, "a")).toEqual([]);
  });

  it("tags: the 500 newest posts tallied, most used first, else what was typed", async () => {
    const { client, steps } = fakeClient([{ hashtags: ["Weekend", "work"] }, { hashtags: ["Weekend"] }]);
    expect(await suggestTags(client, "#we")).toEqual([{ kind: "hashtag", tag: "Weekend", count: 2 }]);
    expect(steps).toEqual([
      ["from", "posts"],
      ["select", "hashtags"],
      ["order", "created_at", { ascending: false }],
      ["limit", 500],
    ]);
    const none = fakeClient([{ hashtags: ["work"] }]);
    expect(await suggestTags(none.client, "zz")).toEqual([{ kind: "hashtag", tag: "zz", count: 0 }]);
  });

  it("places: asks the site with the phone's token; nothing to ask without one", async () => {
    const asked: [string, Record<string, string>][] = [];
    const fetch = async (url: string, init: { headers: Record<string, string> }) => {
      asked.push([url, init.headers]);
      return { ok: true, json: async () => ({ places: [{ name: "Mumbai", area: "Maharashtra" }, { name: "" }, { area: "x" }] }) };
    };
    expect(await suggestPlaces({ fetch, origin: "https://s", token: "t", query: " goa beach " })).toEqual([
      { name: "Mumbai", area: "Maharashtra" },
    ]);
    expect(asked).toEqual([["https://s/api/places?q=goa%20beach", { authorization: "Bearer t" }]]);
    expect(await suggestPlaces({ fetch, origin: "https://s", token: null, query: "goa" })).toEqual([]);
    expect(await suggestPlaces({ fetch, origin: "https://s", token: "t", query: "g" })).toEqual([]);
    expect(asked).toHaveLength(1);
    const down = async () => ({ ok: false, json: async () => ({}) });
    expect(await suggestPlaces({ fetch: down, origin: "https://s", token: "t", query: "goa" })).toEqual([]);
  });

  it("the site lets the phone ask: the gate opens /api/places and the route reads the token", () => {
    expect(isOpenPath("/api/places")).toBe(true);
    expect(code("src/app/api/places/route.ts")).toContain('guardApi("places", req)');
  });
});

describe("the screens", () => {
  const show = code("apps/mobile/app/create-show.tsx");
  const arrange = code("apps/mobile/src/create/ShowArrange.tsx");

  it("a photo Show is arranged before it is captioned, and its layers are what is published", () => {
    expect(show).toMatch(/const arranging = !!picked && !picked\.isVideo && arranged === null;/);
    expect(show).toMatch(/if \(arranging\) \{\s*return \(\s*<>\s*<ShowArrange/);
    expect(show).toContain("initial={kept ?? carried}");
    expect(show).toContain("layers: picked.isVideo ? [] : (arranged ?? []),");
    // Back from the caption opens the arranging again, as on the web.
    expect(show).toContain("const backToEditing = () => (picked?.isVideo ? setEditing(true) : setArranged(null));");
    expect(show).toContain("onPress={backToEditing}");
    // 18 Dec 2026: Next also hands over what was drawn; with nothing drawn
    // it goes straight on, as before (a drawing is painted in first).
    expect(show).toMatch(/onDone=\{\(layers, drawing\) => \{\s*setKept\(layers\);\s*setStrokes\(drawing\?\.strokes \?\? \[\]\);\s*if \(!drawing\) \{\s*setDrawn\(null\);\s*setArranged\(layers\);/);
  });

  it("the editor's fingers run through arrange.ts, and Next hands over what readLayers keeps", () => {
    expect(arrange).toContain("const g = gripDown(layers, selected, at, frame);");
    expect(arrange).toContain("const step = gripMove(g, points, frame);");
    expect(arrange).toContain("const end = gripUp(g, last, frame);");
    // 18 Dec 2026: with what was drawn beside the layers.
    expect(arrange).toContain("onPress={() => onDone(readLayers(layers), strokes.length > 0 && frame ? { strokes, frame } : null)}");
    expect(arrange).toContain("{...pan.panHandlers}");
  });
});
