import type { FirstPerson } from "./first-people";
import { nameWidth } from "./name-width";
import { INTERESTS } from "./profile";

/**
 * What the sign-up screens picked on 30 Dec 2026 are drawn from, so the
 * website and the phone can't drift apart: the profile on Welcome that keeps
 * changing its look, the interest tiles, and the cards for people with no
 * photo.
 */

/** The profile on Welcome. One person, so what changes is only the look. */
export const LOOK_PERSON = {
  photo: "maya.webp",
  name: "Maya",
  handle: "@maya · she/her",
  bio: "Film photos, late trains.",
  tags: ["Artist", "Creator"],
} as const;

/** Only things a member can really wear: a banner photo, a name font (src/lib/cosmetics.ts) and Bolt. */
export const LOOKS = [
  { banner: "disc3.webp", font: "font-script", bolt: true },
  { banner: "leo-post.jpg", font: "font-block", bolt: false },
  { banner: "jay-post.jpg", font: "font-classic", bolt: true },
] as const;

/** How long each look stays, its change included. */
export const LOOK_MS = 3000;
export const LOOK_FADE_MS = 450;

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

/**
 * How visible look `i` is as the clock goes from 0 to LOOKS.length, for an
 * interpolation. The website's look.css says the same in percentages.
 */
export function lookStops(i: number): { at: number[]; opacity: number[] } {
  const fade = LOOK_FADE_MS / LOOK_MS;
  const n = LOOKS.length;
  if (i === 0) return { at: [0, 1 - fade, 1, n - fade, n], opacity: [1, 1, 0, 0, 1] };
  const out = i + 1 - fade;
  const stops: [number, number][] = [[0, 0], [i - fade, 0], [i, 1], [out, 1], [i + 1, 0]];
  if (i + 1 < n) stops.push([n, 0]);
  return { at: stops.map((s) => s[0]), opacity: stops.map((s) => s[1]) };
}
