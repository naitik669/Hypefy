import { describe, expect, it } from "vitest";
import { richParts } from "@hypefy/core/rich-text";

/** The #tags and @names both clients draw as links in a caption. */
describe("the split", () => {
  it("finds tags and names, lowercased for their pages, and keeps every character", () => {
    const text = "Sea with @Aman.K and #Goa_2026, bye";
    expect(richParts(text)).toEqual([
      { kind: "text", text: "Sea with " },
      { kind: "name", text: "@Aman.K", username: "aman.k" },
      { kind: "text", text: " and " },
      { kind: "tag", text: "#Goa_2026", tag: "goa_2026" },
      { kind: "text", text: ", bye" },
    ]);
    expect(richParts(text).map((p) => p.text).join("")).toBe(text);
    expect(richParts("")).toEqual([]);
  });

  /*
   * Defect, found 25 Dec 2026 moving the split: words that only START with a
   * # or an @ were drawn as one long link, so "# 1 in town" opened a page for
   * a tag called " 1 in town".
   */
  it("a lone # or @ is words, not a link", () => {
    for (const text of ["# 1 in town", "@ home today", "#", "@", "#समुद्र was calm"]) {
      expect(richParts(text), text).toEqual([{ kind: "text", text }]);
    }
  });
});
