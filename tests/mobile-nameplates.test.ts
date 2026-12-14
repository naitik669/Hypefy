import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { visibleNameplate } from "@hypefy/core/nameplates";
import {
  DAMP,
  FADE_STOPS,
  MOTIF_STOPS,
  PLATE_FADE_PX,
  RAMP_PX,
  motifPlacement,
  taperStops,
  washStops,
} from "../apps/mobile/src/cosmetics/nameplate-geometry";

/**
 * The phone's nameplates are a port of the web's. These hold the port to
 * its source: the ids, every number in the artwork, and the fade's numbers,
 * read from the web's own file, plus the geometry the phone has to work out
 * by hand because it has no CSS masks.
 */

const ROOT = join(__dirname, "..");
const WEB = readFileSync(join(ROOT, "src/components/ui/Nameplate.tsx"), "utf8");
const PHONE = readFileSync(join(ROOT, "apps/mobile/src/cosmetics/Nameplate.tsx"), "utf8");
const INBOX = readFileSync(join(ROOT, "apps/mobile/app/(tabs)/messages.tsx"), "utf8")
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

/** The PLATES table and the helpers it uses, comments out. */
function artwork(src: string): string {
  const from = src.indexOf("const spark = ");
  const to = src.indexOf("export const NAMEPLATE_ART_IDS");
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  return src.slice(from, to).replace(/\/\*\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

const numbers = (s: string) => s.match(/-?\d+(\.\d+)?/g) ?? [];

describe("the artwork is the web's", () => {
  it("same plates, in the same order", () => {
    const ids = (s: string) => [...artwork(s).matchAll(/^ {2}"(plate-[a-z]+)": \{/gm)].map((m) => m[1]);
    expect(ids(PHONE)).toEqual(ids(WEB));
    expect(ids(WEB).length).toBe(10);
  });

  it("every number in it, in order: positions, sizes, colours, washes", () => {
    expect(numbers(artwork(PHONE))).toEqual(numbers(artwork(WEB)));
  });

  it("every colour, in order", () => {
    const colours = (s: string) => artwork(s).match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    expect(colours(PHONE)).toEqual(colours(WEB));
  });
});

describe("the fade's numbers are the web's", () => {
  it("clear space, ramp and damping", () => {
    expect(WEB).toMatch(new RegExp(`export const PLATE_FADE_PX = ${PLATE_FADE_PX};`));
    expect(WEB).toMatch(new RegExp(`const RAMP_PX = ${RAMP_PX};`));
    expect(WEB).toMatch(new RegExp(`const DAMP = ${DAMP};`));
  });

  it("the eased stops", () => {
    const web = WEB.slice(WEB.indexOf("const FADE_STOPS"), WEB.indexOf("];", WEB.indexOf("const FADE_STOPS")));
    expect(numbers(web).map(Number)).toEqual(FADE_STOPS.flat());
  });

  it("the motif's falloff", () => {
    const mask = WEB.match(/const MOTIF_MASK =\s*"([^"]+)"/)?.[1] ?? "";
    const stops = [...mask.matchAll(/(transparent|rgba\(0,0,0,([\d.]+)\)|#000) (\d+)%/g)].map((m) => [
      Number(m[3]) / 100,
      m[1] === "transparent" ? 0 : m[1] === "#000" ? 1 : Number(m[2]),
    ]);
    expect(stops).toEqual(MOTIF_STOPS.map(([a, b]) => [a, b]));
  });

  it("the wash: clear at the left, a third of the way at 45%, full from 70%", () => {
    const full = 0.3 * DAMP;
    expect(washStops(0.3)).toEqual([
      { offset: 0, opacity: 0 },
      { offset: 0.45, opacity: full * 0.35 },
      { offset: 0.7, opacity: full },
      { offset: 1, opacity: full },
    ]);
  });
});

describe("taperStops (the web's calc(100% - …px) stops, in pixels)", () => {
  it("opaque, then the eased stops ending fadeRight px from the edge, then clear", () => {
    const s = taperStops(400, 14);
    expect(s[0]).toEqual({ offset: 0, opacity: 1 });
    expect(s[1]).toEqual({ offset: (400 - 14 - 215) / 400, opacity: 1 });
    expect(s[s.length - 2]).toEqual({ offset: (400 - 14) / 400, opacity: 0 });
    expect(s[s.length - 1]).toEqual({ offset: 1, opacity: 0 });
    expect(s.length).toBe(FADE_STOPS.length + 2);
  });

  it("clamps to the row when it is narrower than the ramp", () => {
    for (const st of taperStops(120, 14)) {
      expect(st.offset).toBeGreaterThanOrEqual(0);
      expect(st.offset).toBeLessThanOrEqual(1);
    }
  });

  it("no fade asked for: fully drawn", () => {
    expect(taperStops(400, 0).every((st) => st.opacity === 1)).toBe(true);
  });
});

describe("motifPlacement (xMaxYMid meet on a 200x60 box)", () => {
  it("fits by height in a wide box, right-aligned", () => {
    expect(motifPlacement(300, 60)).toEqual({ scale: 1, x: 100, y: 0 });
  });
  it("fits by width in a narrow box, centred vertically", () => {
    expect(motifPlacement(100, 60)).toEqual({ scale: 0.5, x: 0, y: 15 });
  });
});

describe("in the Messages list", () => {
  it("the wearer's visible plate, never a group's", () => {
    expect(INBOX).toMatch(/const plate = wearer \? visibleNameplate\(wearer\) : null;/);
    expect(INBOX).toMatch(/\{plate && <Nameplate id=\{plate\} fadeRight=\{PLATE_FADE_PX\}/);
  });

  it("a lapsed Premium plate is not drawn; a bought one is", () => {
    expect(visibleNameplate({ nameplate: "plate-lime", is_premium: false })).toBeNull();
    expect(visibleNameplate({ nameplate: "plate-lime", is_premium: true })).toBe("plate-lime");
    expect(visibleNameplate({ nameplate: "plate-ember", is_premium: false })).toBe("plate-ember");
  });

  it("the list asks for the nameplate column", () => {
    const load = readFileSync(join(ROOT, "apps/mobile/src/messages/load.ts"), "utf8");
    // Every profile embed in the file, not "somewhere": there are two (the
    // list and the chat header), and one of them passing hid the other.
    const embeds = [...load.matchAll(/profiles\(([^)]*)\)/g)].map((m) => m[1]);
    expect(embeds.length).toBe(2);
    for (const cols of embeds) expect(cols).toMatch(/, nameplate$/);
  });
});
