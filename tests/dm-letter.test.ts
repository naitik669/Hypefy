import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COVER_H,
  COVER_W,
  letterPreview,
  letterWhen,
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
 * A sealed letter leaves no empty room above itself.
 *
 * Naitik's picture (31 Dec) showed a tall gap over the envelope: the
 * bubble was always as tall as envelope plus paper, even with the wax
 * whole. The room opens as the paper rises.
 */
describe("the bubble is only as tall as what it shows", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  for (const [where, file] of [
    ["web", "src/components/letters/LetterBubble.tsx"],
    ["phone", "apps/mobile/src/letters/LetterBubble.tsx"],
  ] as const) {
    it(`grows only once the paper is out (${where})`, () => {
      const src = read(file);
      expect(src).toContain('COVER_TALL + (stage === "out" ? PEEK : 0)');
      expect(src).not.toMatch(/height: COVER_TALL \+ PEEK[,\s}]/);
    });
    it(`shows your own seal broken once they have opened it (${where})`, () => {
      expect(read(file)).toContain('broken={stage !== "sealed" || (mine && card.opened)}');
    });
  }
});

/**
 * Writing a letter on the phone (31 Dec). The parity rule: the app matches
 * the website, and a phone that could read a letter but not write one was a
 * gap, not a platform-forced difference.
 */
describe("a letter can be written on the phone", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

  it("has the website's three steps and all six tools", () => {
    const phone = read("apps/mobile/src/letters/LetterComposer.tsx");
    for (const step of ["paper", "write"]) expect(phone).toContain(`step === "${step}"`);
    // The seal step is the fallback, as on the web, and is reached from writing.
    expect(phone).toContain('type Step = "paper" | "write" | "seal"');
    expect(phone).toContain('setStep("seal")');
    for (const tool of ["font", "ink", "photo", "sticker", "draw", "song"]) {
      expect(phone).toContain(`["${tool}"`);
    }
    // The hold is the moment you commit, on both clients.
    expect(phone).toContain("SEAL_HOLD_MS");
    expect(phone).toMatch(/press !== 2 \|\| sending/);
  });

  it("sends through send_letter, and never draws the words from its own copy", () => {
    const chat = read("apps/mobile/app/messages/[id].tsx");
    expect(chat).toContain('supabase.rpc("send_letter"');
    expect(chat).toContain("<LetterComposer");
    // The attach menu, as on the web, is how you reach it.
    expect(chat).toMatch(/MenuRow icon=\{Mail\} label="Letter"/);
  });

  it("says in the file why a letter still cannot be saved as a picture here", () => {
    const phone = read("apps/mobile/src/letters/LetterComposer.tsx");
    expect(phone).toMatch(/cannot be saved as a picture[\s\S]{0,400}native/);
    // And no such module has been added behind that claim.
    const pkg = JSON.parse(read("apps/mobile/package.json")) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies)).not.toContain("react-native-view-shot");
    expect(Object.keys(pkg.dependencies)).not.toContain("expo-media-library");
  });
});

/**
 * The Inbox is rows, which is what Naitik drew and asked for again on 31
 * Dec after seeing the pile: envelope, who it is from, whether the seal is
 * whole, and when it came.
 */
describe("the Inbox reads as a stack of letters", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  for (const [where, file] of [
    ["web", "src/components/letters/LetterInbox.tsx"],
    ["phone", "apps/mobile/app/messages/letters.tsx"],
  ] as const) {
    it(`names the sender, the state and the day on every row (${where})`, () => {
      const src = read(file);
      expect(src).toContain("Sent by");
      expect(src).toContain("Sent to");
      expect(src).toContain("Not opened yet");
      expect(src).toContain("letterWhen(r.createdAt)");
      // The pile and grid it shipped with are gone.
      expect(src).not.toMatch(/const PILE/);
      expect(src).not.toMatch(/grid\.map/);
    });
  }

  it("says Now for a letter that just came, then the day", () => {
    const now = Date.parse("2026-12-31T09:00:00Z");
    expect(letterWhen(new Date(now - 30_000).toISOString(), now)).toBe("Now");
    expect(letterWhen(new Date(now - 3 * 60_000).toISOString(), now)).not.toBe("Now");
    expect(letterWhen("not a date", now)).toBe("");
  });
});

/**
 * How high the paper stands.
 *
 * The first letter Naitik sent stood nearly its whole height out of the
 * envelope with its opening lines cut off above the window — the window
 * was bottom-anchored, so it showed the END of the letter, and the paper
 * dwarfed the envelope. Both clients now show the TOP and stand lower.
 */
describe("the paper rises out of the envelope, not over it", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  for (const file of ["src/components/letters/LetterBubble.tsx", "apps/mobile/src/letters/LetterBubble.tsx"]) {
    it(`stands lower than the envelope and shows the first lines (${file.includes("mobile") ? "phone" : "web"})`, () => {
      const src = read(file);
      const peek = Number(/const PEEK = (\d+)/.exec(src)?.[1]);
      const tuck = Number(/const TUCK = (\d+)/.exec(src)?.[1]);
      const cover = Number(/const COVER = (\d+)/.exec(src)?.[1]);
      // The envelope is 306 x 202, so its own height is what the paper
      // must not tower over.
      expect(peek).toBeLessThan(Math.round((cover * COVER_H) / COVER_W));
      expect(tuck).toBeGreaterThan(0);
      // The window is anchored at the top, which is what makes it show the
      // greeting rather than the last line.
      expect(src).toContain("height: PEEK + TUCK");
      expect(src).not.toMatch(/bottom: stage === "out"/);
    });
  }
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
