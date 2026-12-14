/**
 * The line under a chat's name in the inbox, shared by the website and the
 * Expo app so the two say the same thing about the same message.
 *
 * Moved here verbatim from src/components/messages/MessagesInbox.tsx (and
 * isEmojiReply from src/components/diary/PageReplyEmbed.tsx). The one
 * dependency that is not platform-free, reading an end-to-end envelope, is
 * passed in: the web hands its own isEncrypted.
 */

/** The fields of an inbox row the preview reads. */
export type PreviewRow = {
  isGroup: boolean;
  lastBody: string | null;
  lastKind: string | null;
  lastAt: string | null;
  lastMine: boolean;
  lastSenderName: string | null;
  lastReaction?: { emoji: string; mine: boolean; onMine: boolean } | null;
};

/** Just emoji, and not many — sent from the row of six, drawn large. */
export function isEmojiReply(body: string | null): boolean {
  if (!body) return false;
  const s = body.trim();
  // Pictographs, skin tones, the joiner that builds combined emoji, the
  // variation selector that makes ❤ into ❤️, and the letter pairs of a flag.
  return s.length > 0 && s.length <= 8 && /^(\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|‍|️|\s)+$/u.test(s);
}

/** Human verbs for non-text message kinds — never show raw URLs. */
export const KIND_VERB: Record<string, string> = {
  post: "shared a post",
  shot: "shared a Shot",
  gif: "sent a GIF",
  sticker: "sent a sticker",
  sticker_pack: "sent a sticker pack",
  image: "sent a photo",
  video: "sent a video",
  voice: "sent a voice note",
  music: "sent a song",
  oneshot: "sent a view once photo",
  document: "sent a document",
  album: "sent photos",
  poll: "sent a poll",
  quiz: "sent a quiz",
  slider: "sent a hype slider",
  question: "asked a question",
  countdown: "started a countdown",
};

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function inboxPreview(r: PreviewRow, isEncrypted: (body: string | null) => boolean): string {
  // 1. Fresh reaction beats the last message
  if (r.lastReaction) {
    const { emoji, mine, onMine } = r.lastReaction;
    const target = onMine
      ? mine
        ? "their message"
        : "your message"
      : "a message";
    const verb =
      emoji === "⭐" ? `hyped ${target}` : `reacted ${emoji} to ${target}`;
    return mine
      ? `You ${
          emoji === "⭐" ? "hyped a message" : `reacted ${emoji} to a message`
        }`
      : cap(verb);
  }

  if (!r.lastAt) return r.isGroup ? "New group" : "Say hi 👋";

  // Still in its envelope: encrypted, and this device could not open it.
  // Another device holding the key still reads it — the words are not lost.
  if (isEncrypted(r.lastBody)) return "Message is locked";

  // System notices (screenshot alert / vanish mode / auto-delete) are thread
  // events, not something anyone said — so no "You: " prefix and no sender
  // name. The body already reads as a full sentence naming who did it.
  // A locked chat's last message is never sent to this list, unlocked or not.
  if (r.lastKind === "locked") return "Open to read";
  if (r.lastKind === "system") return r.lastBody ?? "Chat settings updated";

  // A reply to a page: an emoji reads as a reaction, words as a reply.
  if (r.lastKind === "page_reply") {
    const b = r.lastBody ?? "";
    if (isEmojiReply(b)) return r.lastMine ? `You reacted ${b} to their page` : `Reacted ${b} to your page`;
    return r.lastMine ? `You: ${b}` : `Replied to your page: ${b}`;
  }

  const verb = r.lastKind ? KIND_VERB[r.lastKind] : undefined;

  if (verb) {
    // "You: sent a photo" / "Dev: sent a voice note", matching the reference.
    // The colon is doing work: it separates WHO from WHAT, so the eye can
    // find the sender without reading the whole line, and it keeps media
    // previews in the same shape as text ones ("Dev: see you at 8").
    if (r.lastMine) return `You: ${verb}`;
    if (r.isGroup && r.lastSenderName) return `${r.lastSenderName}: ${verb}`;
    return cap(verb);
  }

  const body = r.lastBody ?? "Sent a message";
  if (r.isGroup) {
    const who = r.lastMine ? "You" : r.lastSenderName;
    return who ? `${who}: ${body}` : body;
  }
  return (r.lastMine ? "You: " : "") + body;
}
