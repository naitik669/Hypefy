// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { DISC_MS, DOTS_MS, FIRST_FLIP_MS, faceAt, msUntilTurn } from "@/lib/options-flip";

/**
 * The Shot's sound disc is also its options button, and it turns over to
 * three dots to say so (Naitik, 2 Dec 2026: "album icon should flip to show
 * three dots"). The timing is a pure function; the drawing is JSX.
 */

describe("when the disc turns over", () => {
  it("starts as the disc, while the song's name is out", () => {
    expect(faceAt(0)).toBe("disc");
    expect(faceAt(3250)).toBe("disc"); // ShotSound's name is back in at 450 + 2800
    expect(faceAt(FIRST_FLIP_MS - 1)).toBe("disc");
  });

  it("then shows the dots, then the disc again, and keeps alternating", () => {
    expect(faceAt(FIRST_FLIP_MS)).toBe("dots");
    expect(faceAt(FIRST_FLIP_MS + DOTS_MS - 1)).toBe("dots");
    expect(faceAt(FIRST_FLIP_MS + DOTS_MS)).toBe("disc");
    expect(faceAt(FIRST_FLIP_MS + DOTS_MS + DISC_MS - 1)).toBe("disc");
    expect(faceAt(FIRST_FLIP_MS + DOTS_MS + DISC_MS)).toBe("dots");
    expect(faceAt(FIRST_FLIP_MS + 3 * (DOTS_MS + DISC_MS) + 10)).toBe("dots");
  });

  it("the record is up for longer than the dots, so the sound is not lost", () => {
    expect(DISC_MS).toBeGreaterThan(DOTS_MS);
  });

  it("with reduced motion, turns once to the dots and stays", () => {
    expect(faceAt(0, true)).toBe("disc");
    expect(faceAt(FIRST_FLIP_MS, true)).toBe("dots");
    expect(faceAt(FIRST_FLIP_MS + DOTS_MS + 1, true)).toBe("dots");
    expect(faceAt(FIRST_FLIP_MS + 10 * (DOTS_MS + DISC_MS), true)).toBe("dots");
    expect(msUntilTurn(FIRST_FLIP_MS, true)).toBeNull();
  });

  it("the wait until the next turn lands exactly on the turn", () => {
    for (const ms of [0, 1000, FIRST_FLIP_MS, FIRST_FLIP_MS + 700, FIRST_FLIP_MS + DOTS_MS + 3000]) {
      const wait = msUntilTurn(ms)!;
      expect(wait).toBeGreaterThan(0);
      expect(faceAt(ms + wait - 1)).toBe(faceAt(ms));
      expect(faceAt(ms + wait)).not.toBe(faceAt(ms));
    }
  });
});

const strip = (s: string) =>
  s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
    .replace(/^\s*\/\/.*$/gm, "");

describe("the disc draws it", () => {
  const box = strip(readFileSync("src/components/music/SoundBox.tsx", "utf8"));
  const shot = strip(readFileSync("src/components/music/ShotSound.tsx", "utf8"));

  it("a menu disc has a three-dots back face, turned to when face is dots", () => {
    expect(box).toMatch(/const dots = face === "dots" && !!onActivate;/);
    expect(box).toMatch(/transform: dots \? "rotateY\(180deg\)" : "rotateY\(0deg\)"/);
    expect(box).toMatch(/data-sound-dots[\s\S]{0,320}<MoreHorizontal/);
    // Both buttons render the flipping content, not the bare front.
    expect(box.match(/\{content\}/g)).toHaveLength(2);
  });

  it("the Shot's disc is driven by the timing above, and only while it is the Shot being watched", () => {
    expect(shot).toMatch(/setTurned\(faceAt\(ms, reduced\)\)/);
    expect(shot).toMatch(/const face: DiscFace = active && isMenu \? turned : "disc"/);
    expect(shot).toMatch(/<SoundBox[^>]*face=\{face\}/);
  });
});
