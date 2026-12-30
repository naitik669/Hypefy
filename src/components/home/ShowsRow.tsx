"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Users } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
export type Show = {
  id: string;
  name: string;
  hue: number;
  seen: boolean;
  /** Their newest active Show: watched-on-this-device is remembered against it, so a new Show brings the ring back. */
  latestId: string;
  avatar_url?: string | null;
  /** True when any of their live Shows went to a narrower room than everybody. */
  restricted?: boolean;
  /** This bubble is a shared Show — one cover, several people behind it. */
  shared?: boolean;
};

type CurrentUser = {
  name: string;
  hue: number;
  avatarUrl?: string | null;
  hasActiveShow: boolean;
  showId?: string; // entry show to watch your own
  latestShowId?: string;
};

/**
 * Shows this account has opened on this device. Per account: the app lets
 * you switch accounts, and one shared list marked every Show the other
 * account had watched as watched on this one too.
 */
const LEGACY_KEY = "hypefy_seen_shows";
const storageKey = (viewerId: string) => `hypefy_seen_shows:${viewerId}`;

/** Shared with SinceLastNight, which counts what is new for the folded line. */
export function readSeenShows(viewerId: string): Set<string> {
  return readSeen(viewerId);
}

function readSeen(viewerId: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    localStorage.removeItem(LEGACY_KEY);
    return new Set(JSON.parse(localStorage.getItem(storageKey(viewerId)) ?? "[]"));
  } catch {
    return new Set();
  }
}

export function ShowsRow({
  shows,
  currentUser,
  viewerId,
}: {
  shows: Show[];
  currentUser?: CurrentUser;
  viewerId: string;
}) {
  const router = useRouter();
  // Persisted across navigation via localStorage (resolved after mount to
  // avoid hydration mismatch).
  const [seenIds, setSeenIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setSeenIds(readSeen(viewerId));
  }, [viewerId]);

  function handleShowTap(id: string, latestId: string) {
    setSeenIds((prev) => {
      const next = new Set([...prev, latestId]);
      try {
        localStorage.setItem(storageKey(viewerId), JSON.stringify([...next].slice(-300)));
      } catch {}
      return next;
    });
    router.push(`/shows/${id}`);
  }

  // Unseen first (left), seen shift to the right
  const unseen = shows.filter((s) => !seenIds.has(s.latestId) && !s.seen);
  const seen   = shows.filter((s) =>  seenIds.has(s.latestId) ||  s.seen);
  const sorted = [...unseen, ...seen];

  // Whether the current user has already watched their own active show
  const ownLatest = currentUser?.latestShowId ?? currentUser?.showId;
  const ownShowSeen = !!(ownLatest && seenIds.has(ownLatest));

  return (
    <div className="no-scrollbar flex gap-4 overflow-x-auto px-4 py-4">

      {/* ── Your Show ───────────────────────────── */}
      <div className="flex w-16 shrink-0 flex-col items-center gap-1.5">
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              if (currentUser?.hasActiveShow && currentUser.showId) {
                // Use handleShowTap so the seenId is recorded → ring disappears
                handleShowTap(currentUser.showId, ownLatest ?? currentUser.showId);
              } else {
                router.push("/create?mode=show");
              }
            }}
            aria-label={currentUser?.hasActiveShow ? "Watch your Show" : "Add a Show"}
            className="block active:opacity-70"
          >
            {currentUser ? (
              // Green until you've watched your Show, then grey like any
              // watched Show. No ring only when there's no Show at all —
              // dropping it once watched made it look like nothing was posted.
              // The gap inside it is there either way, so the names line up.
              <div
                className="rounded-[22px] p-[2.5px]"
                style={{
                  background: !currentUser.hasActiveShow
                    ? "transparent"
                    : ownShowSeen
                      ? "#3a3a3a"
                      : "var(--color-accent)",
                }}
              >
                <div
                  className="rounded-[20px] bg-background p-[2px]"
                >
                  <Avatar name={currentUser.name} hue={currentUser.hue} size={56} src={currentUser.avatarUrl ?? undefined} className="rounded-[18px]" />
                </div>
              </div>
            ) : (
              <div className="flex h-[60px] w-[60px] items-center justify-center rounded-[20px] border-2 border-dashed border-border bg-surface">
                <Plus size={20} className="text-muted" strokeWidth={2.4} />
              </div>
            )}
          </button>

          {/* Add-show badge — always opens the camera */}
          <Link
            href="/create?mode=show"
            aria-label="Add a Show"
            className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-ink ring-4 ring-background"
          >
            <Plus size={13} strokeWidth={3} />
          </Link>
        </div>
        <span className="max-w-full truncate text-xs text-muted">Your Show</span>
      </div>

      {/* ── Sorted shows (unseen first, seen right) ── */}
      {sorted.map((s) => {
        const isSeen = seenIds.has(s.latestId) || s.seen;
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => handleShowTap(s.id, s.latestId)}
            className="flex w-16 shrink-0 flex-col items-center gap-1.5 active:opacity-70"
          >
            {/* Seen is grey, unseen is the accent — and a Show that went
                to a narrower room than everybody rings gold instead, so
                being let into one reads as what it is before it is
                opened. Seen still wins: the ring's first job is telling
                you whether there is anything new behind it. */}
            <div className="relative">
              <div
                className={`rounded-[22px] p-[2.5px] ${
                  isSeen ? "" : s.restricted ? "bg-hype" : "bg-accent"
                }`}
                style={isSeen ? { background: "#3a3a3a" } : undefined}
              >
                <div className="rounded-[20px] bg-background p-[2px]">
                  <Avatar name={s.name} hue={s.hue} size={56} src={s.avatar_url ?? undefined} className="rounded-[18px]" />
                </div>
              </div>
              {/* A shared Show is one bubble standing for several
                  people, which the avatar inside it cannot say on its
                  own — it is whoever posted last. */}
              {s.shared && (
                <span
                  aria-hidden
                  className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-elevated ring-2 ring-background"
                >
                  <Users size={11} className="text-accent" />
                </span>
              )}
            </div>
            <span
              className={`max-w-full truncate text-xs transition-colors ${
                isSeen ? "text-faint" : "text-muted"
              }`}
            >
              {s.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
