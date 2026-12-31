import type { FirstPerson } from "./first-people";
import { nameWidth } from "./name-width";
import { INTERESTS } from "./profile";

/**
 * What the sign-up screens picked on 30 Dec 2026 are drawn from, so the
 * website and the phone can't drift apart: the interest tiles, and the cards
 * for people with no photo.
 */

/** The colour a tile's icon has, and the tile itself once it is picked. */
export const INTEREST_COLORS: Record<(typeof INTERESTS)[number], string> = {
  Music: "#f9a8c9",
  Anime: "#fbb6a6",
  Gaming: "#b7a8f8",
  Art: "#ffd18a",
  Movies: "#9cc9ff",
  Memes: "#fbe68a",
  Design: "#9fe3c8",
  Startups: "#f9a8c9",
  Coding: "#b7a8f8",
  Editing: "#ffd18a",
  Fitness: "#9cc9ff",
  Study: "#fbb6a6",
  Tech: "#9fe3c8",
  Creators: "#fbe68a",
};

/** Their photo; else their posts; else a paper card with their name on it. */
export function cardKind(p: Pick<FirstPerson, "avatar_url" | "photos">): "photo" | "posts" | "paper" {
  if (p.avatar_url) return "photo";
  return p.photos.length > 0 ? "posts" : "paper";
}

/** A paper card in their own colour, as [saturation, lightness] on their hue. */
export const PAPER = { sheet: [72, 84], ink: [50, 14] } as const;

/** Their name over at most two lines, the way it is written big on paper. */
export function nameLines(name: string): string[] {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length > 0 ? [first, rest.join(" ")] : [first];
}

/** The widest of those lines, in ems. */
export function linesWidth(lines: string[]): number {
  return Math.max(1, ...lines.map((l) => nameWidth(l, -0.05)));
}
