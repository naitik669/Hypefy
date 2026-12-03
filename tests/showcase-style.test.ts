import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  SHOWCASE_COLORS,
  cleanEmoji,
  colorHex,
  isMissingColumn,
  withStyleFallback,
} from "@/lib/showcase-style";
import { setBoardStyle } from "@/lib/showcase-edit";

describe("a Showcase's colour and emoji", () => {
  it("a stored key draws as its colour; an unknown key or none draws as nothing", () => {
    expect(colorHex("sky")).toBe("#38bdf8");
    expect(colorHex("chartreuse")).toBeNull();
    expect(colorHex(null)).toBeNull();
  });

  it("offers no lime: lime is for ticks, Add buttons and new-item dots", () => {
    for (const c of SHOWCASE_COLORS) expect(c.hex.toLowerCase()).not.toBe("#a3e635");
  });

  it("every key fits the shape 0229 checks", () => {
    for (const c of SHOWCASE_COLORS) expect(c.key).toMatch(/^[a-z]{2,16}$/);
  });

  it("an emoji is trimmed, and refused past 32 bytes", () => {
    expect(cleanEmoji(" 🔥 ")).toBe("🔥");
    expect(cleanEmoji("👩🏽‍💻")).toBe("👩🏽‍💻");
    expect(cleanEmoji("")).toBeNull();
    expect(cleanEmoji("🔥".repeat(9))).toBeNull();
  });
});

describe("before 0229 is run", () => {
  it("knows a missing column from any other failure", () => {
    expect(isMissingColumn({ code: "42703", message: "column showcases.color does not exist" })).toBe(true);
    expect(isMissingColumn({ code: "PGRST204", message: "Could not find the 'color' column" })).toBe(true);
    // The code alone is enough: the wording is the database's to change.
    expect(isMissingColumn({ code: "42703", message: "" })).toBe(true);
    expect(isMissingColumn({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingColumn(null)).toBe(false);
  });

  it("asks again without the columns only when they are missing, and says so", async () => {
    const asked: boolean[] = [];
    const missing = await withStyleFallback(async (withStyle) => {
      asked.push(withStyle);
      return withStyle
        ? { data: null, error: { code: "42703", message: "column showcases.color does not exist" } }
        : { data: [{ id: "b" }], error: null };
    });
    expect(asked).toEqual([true, false]);
    expect(missing).toEqual({ data: [{ id: "b" }], error: null, styling: false });

    const present: boolean[] = [];
    const ok = await withStyleFallback(async (w) => (present.push(w), { data: [{ id: "b", color: "sky" }], error: null }));
    expect(present).toEqual([true]);
    expect(ok.styling).toBe(true);
  });

  it("any other failure is passed on, not hidden as 'no styling'", async () => {
    const asked: boolean[] = [];
    const res = await withStyleFallback(async (w) => (asked.push(w), { data: null, error: { code: "42501" } }));
    expect(asked).toEqual([true]);
    expect(res.error).toEqual({ code: "42501" });
  });
});

describe("saving a style", () => {
  function stub(rows: unknown[]) {
    const calls: unknown[] = [];
    const b = {
      update(p: unknown) { calls.push(p); return b; },
      eq() { return b; },
      select() { return b; },
      then(ok: (v: unknown) => unknown) { return Promise.resolve({ data: rows, error: null }).then(ok); },
    };
    return { client: { from: () => b } as never, calls };
  }

  it("writes both fields, and a write that matched no row is a failure", async () => {
    const yes = stub([{ id: "b" }]);
    expect(await setBoardStyle(yes.client, "b", { color: "sky", emoji: "🔥" })).toBeNull();
    expect(yes.calls).toEqual([{ color: "sky", emoji: "🔥" }]);
    expect(await setBoardStyle(stub([]).client, "b", { color: null, emoji: null })).not.toBeNull();
  });
});

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("wiring", () => {
  it("the profile cover wears its colour as a ring and its emoji on the corner", () => {
    const rail = strip(readFileSync("src/components/showcase/ShowcaseRail.tsx", "utf8"));
    expect(rail).toMatch(/ring: colorHex\(b\.color/);
    expect(rail).toMatch(/b\.ring\s*\?\s*\{ boxShadow: `[^`]*\$\{b\.ring\}`/);
    expect(rail).toMatch(/\{b\.emoji && \(/);
    expect(rail).toMatch(/withStyleFallback\(/);
  });

  it("the grid page offers the pickers only when the columns exist", () => {
    const page = strip(readFileSync("src/app/(app)/showcase/[showcaseId]/grid/page.tsx", "utf8"));
    expect(page).toMatch(/styling=\{boardRes\.styling\}/);
    const grid = strip(readFileSync("src/components/showcase/ShowcaseGrid.tsx", "utf8"));
    expect(grid).toMatch(/style=\{styling \? style : null\}/);
    const sheet = grid.slice(grid.indexOf("function CoverSheet"), grid.indexOf("function AddSheet"));
    expect(sheet).toMatch(/\{style && \(/);
    expect(sheet).toMatch(/SHOWCASE_COLORS\.map/);
    expect(sheet).toMatch(/SHOWCASE_EMOJI\.map/);
  });
});
