"use client";

import type { FeedComment } from "@hypefy/core/feed-comment";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { Avatar } from "@/components/ui/Avatar";
import { VerifiedStar } from "@/components/ui/VerifiedStar";
import { formatCount } from "@/lib/format";

/**
 * One comment under the post, in the feed (his note 7).
 *
 * The feed used to say "1,204 comments" and nothing about what any of them
 * said, so the only way to find out whether a post was worth opening was to
 * open it. This shows the one comment most likely to be worth it: someone
 * you follow, or failing that the most hyped (core/pickFeedComments).
 *
 * It is a quiet row rather than a card of its own: the post is still the
 * thing on the page. Tapping anywhere on it opens the comments, which is
 * what anyone who reads it wants next.
 */
export function CommentLine({ comment, onOpen }: { comment: FeedComment; onOpen: () => void }) {
  return (
    <div className="px-4 pt-2">
      <button
        type="button"
        data-feed-comment
        onClick={onOpen}
        aria-label={`Comments: ${comment.name} said ${comment.body}`}
        className="flex w-full items-center gap-2 rounded-[14px] bg-[#171717] px-2.5 py-2 text-left transition-colors hover:bg-[#1c1c1c]"
      >
        <Avatar
          name={comment.name}
          hue={comment.avatarHue ?? 280}
          src={comment.avatarSrc ?? undefined}
          size={26}
        />
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted">
          <span className="font-bold text-foreground">{comment.name}</span>
          {comment.verified && <VerifiedStar className="mx-0.5 inline-block h-3 w-3 align-[-2px]" />}{" "}
          {comment.body}
        </span>
        {comment.hypeCount > 0 && (
          <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-faint">
            <HypeIcon size={12} fill="none" />
            {formatCount(comment.hypeCount)}
          </span>
        )}
      </button>
    </div>
  );
}
