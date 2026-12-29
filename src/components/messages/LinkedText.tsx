import { linkParts } from "@/lib/chat-shared";

/** A message's words, with its web links open to a tap. The phone's is apps/mobile/src/messages/LinkedText. */
export function LinkedText({ body, onTap }: { body: string | null; onTap: (e: React.MouseEvent) => void }) {
  return linkParts(body).map((part, i) =>
    part.url ? (
      // Not draggable, and without the phone browser's own menu: holding
      // anywhere on a message opens the message's menu.
      <a
        key={i}
        href={part.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        draggable={false}
        onClick={onTap}
        className="underline underline-offset-2 [overflow-wrap:anywhere] [-webkit-touch-callout:none]"
      >
        {part.text}
      </a>
    ) : (
      part.text
    ),
  );
}
