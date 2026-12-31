import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COVER_W,
  letterPreview,
  openingLine,
  paperOf,
  readItems,
  readLetterCard,
  readOpenedLetter,
  readStamp,
} from "../packages/core/src/dm-letter";

const card = (metadata: unknown, over: Record<string, unknown> = {}) =>
  readLetterCard({ kind: "letter", metadata, ...over });

describe("the envelope in a message", () => {
  it("reads the cosmetics a sealed letter is drawn from", () => {
    const c = card({
      letter_id: "11111111-1111-1111-1111-111111111111",
      envelope: "love",
      wax: "gold",
      stamp: { kind: "moon", x: 40, y: 20 },
      allow_save: false,
      opened: true,
    });
    expect(c).toEqual({
      letterId: "11111111-1111-1111-1111-111111111111",
      envelope: "love",
      wax: "gold",
      stamp: { kind: "moon", x: 40, y: 20 },
      allowSave: false,
      opened: true,
    });
  });

  it("is nothing without a letter_id, so a half-written row falls back to a plain bubble", () => {
    expect(card({ envelope: "love", wax: "red" })).toBeNull();
    expect(card(null)).toBeNull();
    expect(card({ letter_id: "x" }, { kind: "text" })).toBeNull();
  });

  it("is nothing once the letter is taken back", () => {
    expect(card({ letter_id: "x" }, { is_unsent: true })).toBeNull();
  });

  it("falls back rather than throwing on a paper or wax it does not know", () => {
    const c = card({ letter_id: "x", envelope: "glitter", wax: "neon" });
    expect(c?.envelope).toBe("plain");
    expect(c?.wax).toBe("red");
  });

  it("treats a letter with no allow_save as savable, the default when it was sent", () => {
    expect(card({ letter_id: "x" })?.allowSave).toBe(true);
  });
});

describe("the stamp on the cover", () => {
  it("keeps it on the envelope however far the numbers say it was dragged", () => {
    expect(readStamp({ kind: "star", x: 9999, y: -40 })).toEqual({ kind: "star", x: COVER_W, y: 0 });
  });

  it("falls back to a drawable stamp, the face stamp having been dropped", () => {
    expect(readStamp({ kind: "own" }).kind).toBe("heart");
    expect(readStamp({ kind: "own", src: "/u/p.jpg" })).toEqual({ kind: "heart", x: 14, y: 128, src: "/u/p.jpg" });
  });
});

describe("what is on the paper", () => {
  it("keeps the kinds it can draw and drops the rest", () => {
    const items = readItems([
      { k: "sticker", s: "heart", x: 10, y: 20, r: 5 },
      { k: "sticker", s: "skull", x: 10, y: 20 },
      { k: "photo", src: "/u/a.jpg", x: 1, y: 2, r: 0 },
      { k: "ink", d: "M0 0L5 5", c: "nope" },
      { k: "video", src: "/u/a.mp4" },
      null,
    ]);
    expect(items.map((i) => i.k)).toEqual(["sticker", "photo", "ink"]);
    expect(items[2]).toEqual({ k: "ink", d: "M0 0L5 5", c: "#3a2a1a" });
  });

  it("takes no more than a letter may carry", () => {
    const many = Array.from({ length: 50 }, () => ({ k: "sticker", s: "star", x: 0, y: 0 }));
    expect(readItems(many)).toHaveLength(24);
  });

  it("is empty for anything that is not a list", () => {
    expect(readItems("heart")).toEqual([]);
    expect(readItems(undefined)).toEqual([]);
  });
});

describe("an opened letter", () => {
  it("reads the words and the look", () => {
    const l = readOpenedLetter({
      paper: "birthday",
      font: "type",
      ink: "#112233",
      body: "Happy birthday",
      items: [{ k: "song", x: 10, y: 20, title: "Slow Sunday", artist: "The Lanterns" }],
      allow_save: true,
      opened_at: "2026-12-31T06:00:00Z",
    });
    expect(l?.paper).toBe("birthday");
    expect(l?.font).toBe("type");
    expect(l?.items[0]).toMatchObject({ k: "song", title: "Slow Sunday" });
  });

  it("is nothing without words, which is what an unopened letter gives back", () => {
    expect(readOpenedLetter({ paper: "love" })).toBeNull();
    expect(readOpenedLetter(null)).toBeNull();
  });
});

describe("the opening line", () => {
  it("uses the name the paper asks for", () => {
    expect(openingLine("love", "Mei")).toBe("My Mei,");
    expect(openingLine("sorry", "Kabir")).toBe("Kabir, I am sorry.");
  });

  it("still reads as a sentence with no name to use", () => {
    expect(openingLine("love", "")).toBe("My,");
    expect(openingLine("plain", null)).toBe("Dear,");
  });
});

describe("what anyone else may be told", () => {
  it("never gives the words away", () => {
    expect(letterPreview(false, false)).toBe("Sent you a letter");
    expect(letterPreview(false, true)).toBe("Letter");
    expect(letterPreview(true, false)).toBe("You sent a letter");
    expect(letterPreview(true, true)).toBe("Your letter was opened");
  });
});

describe("the papers", () => {
  it("writes below the greeting and signs above the foot on every one", () => {
    for (const p of [paperOf("plain"), paperOf("love"), paperOf("birthday"), paperOf("sorry"), paperOf("thanks"), paperOf("missyou")]) {
      expect(p.toY).toBeLessThan(p.bodyY);
      expect(p.bodyY + 80).toBeLessThan(p.fromY);
    }
  });
});

describe("what a letter carries", () => {
  it("keeps a photo's storage URL and where it was dragged", () => {
    const items = readItems([{ k: "photo", src: "https://x.supabase.co/storage/v1/object/public/chat-media/a/b.jpg", x: 120, y: 300, r: -4 }]);
    expect(items).toEqual([{ k: "photo", src: "https://x.supabase.co/storage/v1/object/public/chat-media/a/b.jpg", x: 120, y: 300, r: -4 }]);
  });

  it("keeps a song's preview and artwork, and drops anything that is not https", () => {
    const [song] = readItems([
      { k: "song", x: 18, y: 560, title: "Golden Hour", artist: "Someone", src: "https://cdn.example/p.mp3", art: "https://cdn.example/a.jpg" },
    ]);
    expect(song).toEqual({ k: "song", x: 18, y: 560, title: "Golden Hour", artist: "Someone", src: "https://cdn.example/p.mp3", art: "https://cdn.example/a.jpg" });
    const [bad] = readItems([{ k: "song", x: 0, y: 0, title: "t", artist: "a", src: "javascript:alert(1)", art: "http://cdn/a.jpg" }]);
    expect(bad).toEqual({ k: "song", x: 0, y: 0, title: "t", artist: "a" });
  });

  it("a song with no preview is still a song: the letter names it", () => {
    expect(readItems([{ k: "song", x: 4, y: 6, title: "Quiet", artist: "Nobody" }])).toEqual([
      { k: "song", x: 4, y: 6, title: "Quiet", artist: "Nobody" },
    ]);
  });

  it("the paper itself draws no disc — the disc is the player", () => {
    const art = readFileSync(join(process.cwd(), "src/components/letters/LetterArt.tsx"), "utf8");
    const sheet = art.slice(art.indexOf("export function LetterSheet"));
    expect(sheet).not.toContain("LetterDisc");
    expect(sheet).toContain("LetterPhoto");
  });
});

/**
 * The phone draws the papers from a generated copy of the website's SVGs,
 * because Metro does not serve an .svg as an image. A copy drifts unless
 * something watches it, and a letter drawn on different paper on the two
 * clients is exactly the parity defect this project keeps finding.
 */
describe("the phone's paper is the website's paper", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  const art = read("apps/mobile/src/letters/art.ts");

  it("holds every paper and envelope the website serves, byte for byte", () => {
    const files = readdirSync(join(process.cwd(), "public/letters")).filter((f) => f.endsWith(".svg"));
    expect(files.length).toBe(13);
    for (const f of files) {
      const key = f.slice(0, -4);
      expect(art, key).toContain(`"${key}": \``);
      expect(art, key).toContain(read(`public/letters/${f}`).trim());
    }
  });

  it("and nothing the website does not serve", () => {
    const keys = [...art.matchAll(/^ {2}"([^"]+)": `/gm)].map((m) => m[1]);
    expect(keys.sort()).toEqual(
      readdirSync(join(process.cwd(), "public/letters"))
        .filter((f) => f.endsWith(".svg"))
        .map((f) => f.slice(0, -4))
        .sort(),
    );
  });

  it("the thread draws a letter through core's reader, not a kind string of its own", () => {
    const thread = read("apps/mobile/app/messages/[id].tsx");
    expect(thread).toMatch(/function asLetter[\s\S]{0,300}readLetterCard\(/);
    expect(thread).toMatch(/<LetterBubble[\s\S]{0,400}card=\{envelope\}/);
  });
});
