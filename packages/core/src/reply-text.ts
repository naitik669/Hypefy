/**
 * What the comment box holds as a reply starts and stops, for both clients.
 *
 * A reply starts with the name it answers. It used to replace whatever was
 * in the box, and cancelling emptied it, so words already typed were lost
 * both ways. The name goes on and comes off around them instead.
 */
const mention = (username: string) => `@${username} `;

/** The name off the front, if it is still there as it was put. */
export function withoutReplyName(text: string, username: string | null | undefined): string {
  if (!username) return text;
  const name = mention(username);
  if (text.startsWith(name)) return text.slice(name.length);
  // The space after it deleted, and nothing typed since.
  return text === name.trimEnd() ? "" : text;
}

/** The name on the front, in place of the last person's when the reply moved. */
export function withReplyName(text: string, username: string, before?: string | null): string {
  const words = withoutReplyName(text, before);
  return words.startsWith(mention(username)) ? words : mention(username) + words;
}
