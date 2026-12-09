"use client";

import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import { hostLabel, type LinkPreview } from "@/lib/link-preview";
import { knownPreview, unfurl } from "@/components/messages/LinkCard";

/**
 * The slim row under a post's caption when the caption carries a link
 * (design P1, Naitik 9 Dec 2026; canvas board 3 at
 * https://claude.ai/artifact/6Yh3u9GAwtm8YLC2Mp3fNN): a square thumbnail,
 * the page's title, its site. The height of a line of comments, so the
 * post's own photo stays the thing you look at.
 *
 * Same reader as a link in a DM (/api/unfurl, through LinkCard's per-tab
 * cache): the same allowlist of sites, the first link only, one request per
 * link per session. That route answers signed-in callers only, so a
 * signed-out visitor on /p/ sees the caption without a row, never a broken
 * one.
 *
 * Web only for now: the Expo app is on hold (Naitik, 26 Nov 2026, "make the
 * webapp good first"), so its feed and reel show the caption without a row
 * or chip. Not a platform difference; a gap to close when the app resumes.
 */
export function LinkRow({ url }: { url: string }) {
  const [preview, setPreview] = useState<LinkPreview | null | undefined>(() => knownPreview(url));
  const [showing, setShowing] = useState(url);
  if (showing !== url) {
    setShowing(url);
    setPreview(knownPreview(url));
  }

  useEffect(() => {
    if (knownPreview(url) !== undefined) return;
    let live = true;
    unfurl(url).then((got) => {
      if (live) setPreview(got);
    });
    return () => {
      live = false;
    };
  }, [url]);

  // Nothing while loading and nothing without a card: a row that pops in
  // later is fine, a placeholder that shifts the feed is not.
  if (!preview) return null;

  return (
    <a
      data-link-row
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="mx-4 mt-2.5 flex items-center gap-2.5 rounded-xl border border-border bg-elevated p-2 text-left transition active:scale-[0.98]"
    >
      {preview.image ? (
        // A remote host off next/image's loader list; allowlist-checked.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview.image}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="h-[52px] w-[52px] flex-shrink-0 rounded-[9px] object-cover"
        />
      ) : (
        <span className="flex h-[52px] w-[52px] flex-shrink-0 items-center justify-center rounded-[9px] bg-surface text-muted">
          <Link2 size={20} aria-hidden />
        </span>
      )}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-[13px] font-bold text-foreground">{preview.title}</span>
        <span className="text-[11px] text-muted">{preview.site ?? hostLabel(preview.url)}</span>
      </span>
    </a>
  );
}

/**
 * A Shot's link: a squircle chip under the caption naming the site. No card
 * over the clip (board 3, "On a Shot"), so nothing is fetched: the address
 * itself, already checked against the allowlist by the caller, is enough.
 */
export function LinkChip({ url }: { url: string }) {
  return (
    <a
      data-link-chip
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="flex items-center gap-1.5 self-start rounded-xl bg-black/60 px-2.5 py-1.5 text-xs font-bold text-white"
    >
      <Link2 size={14} strokeWidth={2.4} aria-hidden />
      {hostLabel(url)}
    </a>
  );
}
