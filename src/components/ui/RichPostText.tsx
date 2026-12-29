import Link from "next/link";
import { richParts } from "@hypefy/core/rich-text";
import { tagHref } from "@/lib/tag-lookup";

/**
 * Renders post caption/body with styled, clickable #hashtags and @mentions.
 *
 * @example
 * <RichPostText text="Working on #hypefy with @aman today!" />
 */
export function RichPostText({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  if (!text) return null;

  return (
    <span className={className}>
      {richParts(text).map((part, i) => {
        if (part.kind === "tag") {
          return (
            <Link
              key={i}
              href={tagHref(part.tag)}
              className="font-bold text-hashtag hover:underline"
            >
              {part.text}
            </Link>
          );
        }
        if (part.kind === "name") {
          return (
            <Link
              key={i}
              href={`/u/${encodeURIComponent(part.username)}`}
              className="font-bold text-verified hover:underline"
            >
              {part.text}
            </Link>
          );
        }
        return <span key={i}>{part.text}</span>;
      })}
    </span>
  );
}
