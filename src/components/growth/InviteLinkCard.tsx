"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { ShareIcon } from "@/components/ui/ShareIcon";
import { Avatar } from "@/components/ui/Avatar";
import { haptics } from "@/lib/haptics";
import { formatInviteCode, inviteUrl } from "@/lib/invite-link";
import { BoardingPass } from "@/components/growth/BoardingPass";
import { shareProfile } from "@/components/growth/InviteButton";

export type Joiner = {
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  avatar_hue: number | null;
};

const TEXT = "Come find me on Hypefy, where your personality lives.";

/** The link, Share and Copy, how many are left, and who joined from it. */
export function InviteLinkCard({
  code,
  left,
  max,
  joined,
  username,
  name,
  avatarUrl,
  hue,
}: {
  code: string | null;
  left: number;
  max: number;
  joined: Joiner[];
  username: string | null;
  name: string | null;
  avatarUrl: string | null;
  hue: number;
}) {
  const [copied, setCopied] = useState(false);

  // No link to show: the database has not been given invite links yet.
  if (!code) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-4">
        <p className="text-sm text-muted">Share your profile so friends can find you.</p>
        <button
          type="button"
          onClick={() => void shareProfile(username)}
          className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-black active:scale-[0.99]"
        >
          <ShareIcon size={16} weight="bold" /> Share profile
        </button>
      </div>
    );
  }

  const url = inviteUrl(code);
  const usedUp = left === 0;

  // Copy gives the code, to say or type on the invite wall; Share gives the
  // link, whose preview shows the pass.
  async function copy() {
    haptics.tap();
    await navigator.clipboard.writeText(formatInviteCode(code!)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function share() {
    haptics.tap();
    try {
      if (navigator.share) {
        await navigator.share({ url, text: TEXT });
        return;
      }
    } catch {
      return; // the share sheet was dismissed
    }
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <BoardingPass
          code={code}
          kind="member"
          name={name}
          username={username}
          avatarUrl={avatarUrl}
          hue={hue}
          left={left}
          max={max}
        />
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={share}
            disabled={usedUp}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-white text-sm font-bold text-black active:scale-[0.99] disabled:opacity-50"
          >
            <ShareIcon size={16} weight="bold" /> Share ticket
          </button>
          <button
            type="button"
            onClick={copy}
            disabled={usedUp}
            className="flex h-11 items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold active:scale-[0.99] disabled:opacity-50"
          >
            {copied ? <Check size={16} className="text-accent" /> : <Copy size={16} />}
            {copied ? "Copied" : "Copy code"}
          </button>
        </div>
        <p className="mt-3 text-center text-xs text-muted" aria-live="polite">
          {usedUp
            ? `All ${max} invites are used. Thank you for bringing friends.`
            : `${left} of ${max} invites left`}
        </p>
      </div>

      {joined.length > 0 && (
        <div className="rounded-2xl border border-border bg-surface px-4 py-1">
          {joined.map((j, i) => (
            <Link
              key={j.username ?? i}
              href={j.username ? `/u/${j.username}` : "#"}
              className="flex items-center gap-3 border-t border-border py-3 first:border-t-0"
            >
              <Avatar
                name={j.display_name ?? j.username ?? "?"}
                hue={j.avatar_hue ?? 200}
                src={j.avatar_url ?? undefined}
                size={32}
              />
              <span className="min-w-0 flex-1 truncate text-sm">
                {j.display_name ?? j.username} joined
              </span>
              <span className="rounded-lg border border-accent px-2 py-0.5 text-xs font-bold text-accent">
                Joined
              </span>
            </Link>
          ))}
        </div>
      )}
      <p className="px-1 text-xs text-muted">
        A friend can open your link or type your code on the invite screen. You see them here once they make an account.
      </p>
    </div>
  );
}
