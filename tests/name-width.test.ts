import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { fitName, nameWidth } from "@hypefy/core/name-width";
import { packDraft, readDraft, type ProfileDraft } from "@hypefy/core/profile-draft";

/** Advance widths straight from the font file, in ems. */
function fromFont(path: string) {
  const b = readFileSync(path);
  const tables = new Map<string, number>();
  for (let i = 0; i < b.readUInt16BE(4); i++) tables.set(b.toString("latin1", 12 + i * 16, 16 + i * 16), b.readUInt32BE(20 + i * 16));
  const em = b.readUInt16BE(tables.get("head")! + 18);
  const long = b.readUInt16BE(tables.get("hhea")! + 34);
  const cmap = tables.get("cmap")!;
  let at = 0;
  for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
    const sub = cmap + b.readUInt32BE(cmap + 8 + i * 8);
    if (b.readUInt16BE(sub) === 4) at = sub;
  }
  const segs = b.readUInt16BE(at + 6) / 2;
  const glyph = (code: number) => {
    for (let s = 0; s < segs; s++) {
      if (code > b.readUInt16BE(at + 14 + s * 2)) continue;
      const start = b.readUInt16BE(at + 16 + segs * 2 + s * 2);
      const delta = b.readInt16BE(at + 16 + segs * 4 + s * 2);
      const where = at + 16 + segs * 6 + s * 2;
      const range = b.readUInt16BE(where);
      if (range === 0) return (code + delta) & 0xffff;
      return (b.readUInt16BE(where + range + (code - start) * 2) + delta) & 0xffff;
    }
    return 0;
  };
  return (letter: string) => b.readUInt16BE(tables.get("hmtx")! + Math.min(glyph(letter.charCodeAt(0)), long - 1) * 4) / em;
}

describe("a big username fits", () => {
  it("by the font's own widths, for every letter a name can have, on both clients", () => {
    for (const path of ["src/assets/fonts/PlusJakartaSans-ExtraBold.ttf", "apps/mobile/assets/fonts/PlusJakartaSans-ExtraBold.ttf"]) {
      const real = fromFont(path);
      for (const letter of "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.@ '-") expect(Math.abs(nameWidth(letter, 0) - real(letter)), `${path} ${letter}`).toBeLessThan(0.006);
    }
  });

  it("a wide name is drawn smaller than a narrow one of the same length", () => {
    // The names that ran off the arrival screen (testers, 29 Dec 2026), on a 412 phone.
    for (const name of ["@emmawww", "@moonwomann", "@qqmommwo495", "@mmmmmmmmmmmmmmmmmmmm"]) {
      expect(nameWidth(name) * fitName(name, 364, 78), name).toBeLessThanOrEqual(364);
    }
    expect(fitName("@emmawww", 364, 78)).toBeLessThan(fitName("@lilijil", 364, 78));
    expect(fitName("@li", 364, 78)).toBe(78);
  });
});

describe("a profile left halfway", () => {
  const form: ProfileDraft = { displayName: "Maya", bio: "hi", link: "maya.in", tags: ["Creator"], interests: ["Music"], pronouns: "she/her", avatarUrl: "https://x.co/a.webp", bannerUrl: null };

  it("comes back whole, for the same account only", () => {
    const kept = packDraft("me", form);
    expect(readDraft(kept, "me")).toEqual(form);
    expect(readDraft(kept, "someone-else")).toBeNull();
    for (const bad of [null, "", "{", "null", '{"userId":"me"}']) expect(readDraft(bad, "me")).toBeNull();
  });

  it("takes only what the page could have made", () => {
    const odd = JSON.stringify({ userId: "me", form: { displayName: 4, tags: ["Creator", "Emperor"], interests: "Music", pronouns: "x", avatarUrl: "javascript:1" } });
    expect(readDraft(odd, "me")).toEqual({ displayName: "", bio: "", link: "", tags: ["Creator"], interests: [], pronouns: null, avatarUrl: null, bannerUrl: null });
  });
});
