/**
 * A status line: a leading emoji and words, stored as one string (a page,
 * a note, a vibe). Moved from the web's ui/StatusComposer so the phone's
 * UpDate composer splits and joins them by the same rules.
 */

export type StatusValue = { emoji: string; text: string };

/** Curated pool the dice rolls from — emoji and text always land as a pair. */
export const DICE_POOL: StatusValue[] = [
  { emoji: "🎧", text: "locked in" },
  { emoji: "🪫", text: "low battery" },
  { emoji: "🔥", text: "on one" },
  { emoji: "🧊", text: "chillin" },
  { emoji: "💀", text: "done today" },
  { emoji: "✨", text: "main character" },
  { emoji: "🎮", text: "grinding" },
  { emoji: "📚", text: "studying" },
  { emoji: "🏃", text: "outside" },
  { emoji: "🥱", text: "bored" },
  { emoji: "❤️", text: "soft hours" },
  { emoji: "🌙", text: "up late" },
  { emoji: "🫠", text: "melting" },
  { emoji: "📡", text: "touching grass" },
  { emoji: "🧠", text: "delulu hours" },
  { emoji: "🍜", text: "hungry again" },
  { emoji: "🎬", text: "binge mode" },
  { emoji: "🫡", text: "on duty" },
  { emoji: "🌧️", text: "in my feels" },
  { emoji: "⚡", text: "hyper today" },
  { emoji: "🤫", text: "plotting" },
  { emoji: "🛌", text: "bed rotting" },
  { emoji: "🎯", text: "focused fr" },
  { emoji: "🌊", text: "going with it" },
  { emoji: "🦋", text: "feeling myself" },
  { emoji: "☕", text: "caffeinated" },
  { emoji: "🚶", text: "hot girl walk" },
  { emoji: "🤍", text: "healing era" },
  { emoji: "😮‍💨", text: "surviving" },
  { emoji: "🎲", text: "feeling lucky" },
];

/** Quick strip shown when the emoji slot is tapped. */
export const EMOJI_STRIP = ["🎧", "🔥", "🧊", "💀", "✨", "🎮", "❤️", "🌙", "🫠", "⚡", "🥱", "📚", "🌧️", "☕", "🦋", "🤫"];

/** Grab the leading emoji cluster (handles ZWJ sequences + variation selectors). */
export function splitStatus(raw: string | null): StatusValue {
  if (!raw) return { emoji: "", text: "" };
  const m = raw.match(
    /^(\p{Extended_Pictographic}(?:[\u{FE0F}\u{200D}]\p{Extended_Pictographic}?|\p{Emoji_Modifier})*)\s*(.*)$/u,
  );
  if (m) return { emoji: m[1], text: m[2] };
  return { emoji: "", text: raw };
}

export function joinStatus(v: StatusValue): string {
  return [v.emoji, v.text.trim()].filter(Boolean).join(" ");
}
