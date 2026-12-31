import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { INTERESTS, PROFILE_TAGS } from "@hypefy/core/profile";
import { cardKind, INTEREST_COLORS, linesWidth, nameLines, PAPER } from "@hypefy/core/signup-looks";
import { hslToHex } from "../apps/mobile/src/avatar-color";

const strip = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/^import [\s\S]*?;$/gm, "");

describe("interests with their icons", () => {
  it("every interest and tag has the same icon on both clients", () => {
    const icons = (p: string) => [...strip(p).matchAll(/^ {2}"?([\w ]+?)"?: (\w+),$/gm)].map((m) => `${m[1]}: ${m[2]}`);
    const web = icons("src/components/onboarding/signup-icons.tsx");
    expect(web).toHaveLength(INTERESTS.length + PROFILE_TAGS.length);
    expect(icons("apps/mobile/src/onboarding/signup-icons.ts")).toEqual(web);
  });

  it("neighbours never share a colour, in the order they open in", () => {
    const order = ["Music", "Anime", "Gaming", "Art", "Movies", "Memes", ...INTERESTS.filter((i) => !["Music", "Anime", "Gaming", "Art", "Movies", "Memes"].includes(i))] as (typeof INTERESTS)[number][];
    order.forEach((o, i) => {
      if (i % 3 !== 2 && order[i + 1]) expect(INTEREST_COLORS[o], o).not.toBe(INTEREST_COLORS[order[i + 1]]);
      if (order[i + 3]) expect(INTEREST_COLORS[o], o).not.toBe(INTEREST_COLORS[order[i + 3]]);
    });
  });
});

describe("people with no photo", () => {
  it("their photo, else their posts, else paper", () => {
    expect(cardKind({ avatar_url: "a", photos: ["b"] })).toBe("photo");
    expect(cardKind({ avatar_url: null, photos: ["b"] })).toBe("posts");
    expect(cardKind({ avatar_url: null, photos: [] })).toBe("paper");
  });

  it("the paper card has their profile picture, on both clients", () => {
    for (const [picture, page] of [["src/components/onboarding/PersonPicture.tsx", "src/components/onboarding/FollowSuggestions.tsx"], ["apps/mobile/src/onboarding/PersonPicture.tsx", "apps/mobile/app/find-people.tsx"]]) {
      expect(strip(picture).split("export function PaperTop")[1].split("\n}\n")[0], picture).toMatch(/<Avatar name=\{name\} hue=\{hueOf\(person\)\}/);
      expect(strip(page), page).toMatch(/kind === "paper" && <\w+ [^>]*><PaperTop person=\{person\} name=\{name\} \/>/);
    }
  });

  it("a name is two lines at most, and the widest one sets the size", () => {
    expect(nameLines(" Riya  Sen ")).toEqual(["Riya", "Sen"]);
    expect(nameLines("Ana de Souza")).toEqual(["Ana", "de Souza"]);
    expect(nameLines("maya")).toEqual(["maya"]);
    expect(linesWidth(["Riya", "Subramaniam"])).toBeGreaterThan(linesWidth(["Riya", "Sen"]));
    expect(linesWidth([""])).toBe(1);
  });

  it("the ink reads on the paper, whatever their colour", () => {
    const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (let hue = 0; hue < 360; hue += 10) {
      const [sheet, ink] = [light(hslToHex(hue, ...PAPER.sheet)), light(hslToHex(hue, ...PAPER.ink))];
      expect((sheet + 0.05) / (ink + 0.05), String(hue)).toBeGreaterThan(7);
    }
  });
});
