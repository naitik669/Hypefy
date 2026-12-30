import { createElement } from "react";
import {
  BookOpen, Brush, Camera, Clapperboard, CodeXml, Cpu, Dumbbell, Flower2, Gamepad2, GraduationCap, Laugh, MicVocal,
  Music, Palette, PencilLine, PenTool, Rocket, Scissors, Sparkles, Video, type LucideIcon, type LucideProps,
} from "lucide-react-native";
import type { INTERESTS, PROFILE_TAGS } from "@hypefy/core/profile";

/** The web has the same list (src/components/onboarding/signup-icons.tsx); a test holds them equal. */
export const INTEREST_ICONS: Record<(typeof INTERESTS)[number], LucideIcon> = {
  Music: Music,
  Anime: Flower2,
  Gaming: Gamepad2,
  Art: Palette,
  Movies: Clapperboard,
  Memes: Laugh,
  Design: PenTool,
  Startups: Rocket,
  Coding: CodeXml,
  Editing: Scissors,
  Fitness: Dumbbell,
  Study: BookOpen,
  Tech: Cpu,
  Creators: Video,
};

export const TAG_ICONS: Record<(typeof PROFILE_TAGS)[number], LucideIcon> = {
  Developer: CodeXml,
  Designer: PenTool,
  Creator: Video,
  Gamer: Gamepad2,
  Founder: Rocket,
  Student: GraduationCap,
  Artist: Brush,
  Photographer: Camera,
  Animator: Clapperboard,
  Editor: Scissors,
  Writer: PencilLine,
  Musician: MicVocal,
  "Meme Creator": Laugh,
};

/** Sparkles for someone who hasn't said what they do, or a tag that has since gone. */
export function TagIcon({ tag, ...rest }: { tag: string | undefined } & LucideProps) {
  return createElement(TAG_ICONS[tag as keyof typeof TAG_ICONS] ?? Sparkles, rest);
}
