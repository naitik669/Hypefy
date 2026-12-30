import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ADD_FACE, ADD_RADIUS, ADD_SIZE, ADDED_FACE, ADDED_MARK, addLabel } from "@hypefy/core/add-tick";

/** Add and Added as a plus and a tick (his note 12). */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const BUTTON = code("src/components/ui/AddTick.tsx");

describe("the button", () => {
  it("is a square with a plus, and a white square with a black tick once added", () => {
    expect([ADD_SIZE, ADD_RADIUS]).toEqual([44, 14]);
    expect([ADD_FACE, ADDED_FACE, ADDED_MARK]).toEqual(["#262626", "#ffffff", "#000000"]);
    expect(BUTTON).toContain("added ? ADDED_FACE : ADD_FACE");
    expect(BUTTON).toContain("<Check size={20} strokeWidth={3} />");
    expect(BUTTON).toContain("<Plus size={20} strokeWidth={2.6} />");
  });

  it("says nothing on its face, and everything to a screen reader", () => {
    expect(addLabel("Nia", false)).toBe("Add Nia");
    expect(addLabel("Nia", true)).toBe("Nia added");
    expect(BUTTON).toContain("aria-label={addLabel(name, added)}");
    // The words are gone from the button itself: nothing but the two glyphs.
    expect(BUTTON).not.toMatch(/>\s*Added\s*</);
    expect(BUTTON).not.toMatch(/"Add"/);
  });

  it("cannot be pressed twice, and does not fade when it is done", () => {
    expect(BUTTON).toContain("disabled={added || busy}");
    // A tick at 60% opacity reads as a failed press rather than a finished one.
    expect(BUTTON).toContain("disabled:opacity-100");
  });
});

describe("where the words used to be", () => {
  it("both Hype buddy surfaces use it, and neither says Add in a pill", () => {
    for (const path of ["src/components/feed/AddHypersPrompt.tsx", "src/components/profile/CircleList.tsx"]) {
      const src = code(path);
      expect(src, path).toContain("<AddTick");
      expect(src, path).not.toMatch(/<Plus size=\{1[34]\} \/>\s*Add/);
      expect(src, path).not.toMatch(/<Check size=\{13\} \/> Added/);
    }
  });

  it("the suggestion's own name is what the label says", () => {
    expect(code("src/components/feed/AddHypersPrompt.tsx")).toContain("<AddTick name={name} added={isAdded}");
    expect(code("src/components/profile/CircleList.tsx")).toContain("<AddTick name={p.name} added={false}");
  });
});
