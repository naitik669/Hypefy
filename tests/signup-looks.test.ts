import { existsSync, readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { INTERESTS, PROFILE_TAGS } from "@hypefy/core/profile";
import { cardKind, INTEREST_COLORS, linesWidth, LOOK_FADE_MS, LOOK_MS, LOOK_PERSON, LOOKS, lookStops, nameLines, PAPER } from "@hypefy/core/signup-looks";
import { NAME_FONTS } from "@/lib/cosmetics";
import { NAME_FACES } from "../apps/mobile/src/cosmetics/name-style";
import { hslToHex } from "../apps/mobile/src/avatar-color";

const strip = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/^import [\s\S]*?;$/gm, "");

describe("the profile on Welcome that changes its look", () => {
  const seen = (i: number, t: number) => {
    const { at, opacity } = lookStops(i);
    const n = at.findIndex((a, k) => k > 0 && t <= a);
    return opacity[n - 1] + ((opacity[n] - opacity[n - 1]) * (t - at[n - 1])) / (at[n] - at[n - 1]);
  };

  it("shows one look at a time, each in turn, and never a gap", () => {
    for (let i = 0; i < LOOKS.length; i++) {
      const { at } = lookStops(i);
      expect([at[0], at.at(-1)]).toEqual([0, LOOKS.length]);
      for (let k = 1; k < at.length; k++) expect(at[k]).toBeGreaterThan(at[k - 1]);
      expect(LOOKS.map((_, j) => seen(j, i + 0.5))).toEqual(LOOKS.map((_, j) => (j === i ? 1 : 0)));
    }
    for (let t = 0; t <= LOOKS.length; t += 0.01) expect(LOOKS.reduce((sum, _, i) => sum + seen(i, t), 0)).toBeCloseTo(1);
  });

  it("the website's keyframes are the same times", () => {
    const css = strip("src/components/onboarding/look.css");
    const whole = LOOKS.length * LOOK_MS;
    const pct = (ms: number) => String(Math.round((ms / whole) * 100000) / 1000);
    expect(css).toContain(`animation: look ${whole / 1000}s linear infinite`);
    expect(css).toContain(`@keyframes look { 0%, ${pct(LOOK_MS - LOOK_FADE_MS)}% { opacity: 1; } ${pct(LOOK_MS)}%, ${pct(whole - LOOK_FADE_MS)}% { opacity: 0; } 100% { opacity: 1; } }`);
    // Look i comes in i turns after the first.
    for (let i = 1; i < LOOKS.length; i++) expect(css).toContain(`.look:nth-child(${i + 1}) { animation-delay: -${(whole - i * LOOK_MS) / 1000}s; }`);
    // Holding still, the first look stays and the others are away.
    expect(css).toMatch(/\.look \{[^}]*opacity: 0;/);
    expect(css).toContain(".look:nth-child(1) { opacity: 1; }");
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.look \{ animation: none; \} \}/);
  });

  it("wears only real things, on both clients", () => {
    for (const look of LOOKS) {
      expect(existsSync(`public/onboarding/${look.banner}`), look.banner).toBe(true);
      expect(NAME_FONTS.some((f) => f.id === look.font), look.font).toBe(true);
      expect(NAME_FACES.some((f) => f.id === look.font), look.font).toBe(true);
    }
    for (const t of LOOK_PERSON.tags) expect(PROFILE_TAGS).toContain(t);
    for (const p of ["src/components/onboarding/Welcome.tsx", "apps/mobile/src/onboarding/Welcome.tsx"]) expect(strip(p), p).toContain("<LookCard />");
  });
});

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
