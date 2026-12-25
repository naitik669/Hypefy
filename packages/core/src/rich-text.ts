/** A stretch of a caption: plain words, a #tag, or an @name. */
export type RichPart =
  | { kind: "text"; text: string }
  /** `tag` is lowercase and without its #, the form a tag is stored in. */
  | { kind: "tag"; text: string; tag: string }
  /** `username` is lowercase and without its @. */
  | { kind: "name"; text: string; username: string };

/** The #tags and @names in a caption or a body, and the words between them, in order. */
export function richParts(text: string): RichPart[] {
  if (!text) return [];
  // Split by hashtags and mentions, keep separators in the array.
  return text
    .split(/(#[a-zA-Z0-9_]+|@[a-zA-Z0-9_.]+)/g)
    .filter((part) => part !== "")
    .map((part): RichPart => {
      if (part.startsWith("#")) return { kind: "tag", text: part, tag: part.slice(1).toLowerCase() };
      if (part.startsWith("@")) return { kind: "name", text: part, username: part.slice(1).toLowerCase() };
      return { kind: "text", text: part };
    });
}
