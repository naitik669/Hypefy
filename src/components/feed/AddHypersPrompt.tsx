"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/Avatar";
import { AddTick } from "@/components/ui/AddTick";
import { haptics } from "@/lib/haptics";
import { HypeIcon } from "@/components/ui/HypeIcon";

type Person = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

/**
 * Empty state for the Hypers tab when the user hasn't picked any closest
 * friends yet. Suggests people from their existing social graph (who they
 * follow + who follows them) since Hypers is meant to be a subset of people
 * you already know, not a stranger-discovery surface like PeopleToFollow.
 */
/**
 * How many of each direction to ask for. The prompt offers a short list, so
 * a page of the most recent connections either way is more than it can show.
 */
const CANDIDATES = 60;

export function AddHypersPrompt({ currentUserId }: { currentUserId: string }) {
  const supabase = createClient();
  const router = useRouter();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      // Newest connections first, and only a page of each. This asked for
      // every follow in both directions with a profile joined onto each —
      // the whole of someone's graph pulled to the phone to offer them a
      // handful of names.
      const [{ data: following }, { data: followers }] = await Promise.all([
        supabase
          .from("follows")
          .select("created_at, profiles:profiles!follows_following_id_fkey(id, display_name, username, avatar_hue, avatar_url)")
          .eq("follower_id", currentUserId)
          .order("created_at", { ascending: false })
          .limit(CANDIDATES),
        supabase
          .from("follows")
          .select("created_at, profiles:profiles!follows_follower_id_fkey(id, display_name, username, avatar_hue, avatar_url)")
          .eq("following_id", currentUserId)
          .order("created_at", { ascending: false })
          .limit(CANDIDATES),
      ]);

      const byId = new Map<string, Person>();
      for (const row of [...(following ?? []), ...(followers ?? [])] as any[]) {
        const p = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
        if (p && !byId.has(p.id)) byId.set(p.id, p);
      }
      if (active) setPeople([...byId.values()]);
    })();
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addHyper(id: string) {
    if (pendingId) return;
    setPendingId(id);
    haptics.select();
    const { error } = await supabase.from("close_friends").insert({ user_id: currentUserId, friend_id: id });
    if (!error) {
      setAdded((prev) => new Set(prev).add(id));
      router.refresh();
    }
    setPendingId(null);
  }

  if (people === null) {
    return (
      <div className="flex flex-col gap-2 px-4 py-6">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="skeleton h-11 w-11 shrink-0 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <div className="skeleton h-3 w-1/3 rounded" />
              <div className="skeleton h-2.5 w-1/4 rounded" />
            </div>
            <div className="skeleton h-8 w-20 rounded-xl" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="animate-rise flex flex-col gap-4 px-4 py-8">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface text-muted">
          <HypeIcon size={28} />
        </div>
        {/*
          * 30 Dec 2026, from the Home audit: this said "No Hype buddies yet"
          * while you watched the ticks appear beside the people you had just
          * added. The card only renders while the feed has none, so it was
          * told "none" once and never looked again — and the reader, who had
          * just added three, was being told they had not.
          */}
        <h2 className="text-lg font-bold">
          {added.size === 0
            ? "No Hype buddies yet"
            : added.size === 1
              ? "1 Hype buddy added"
              : `${added.size} Hype buddies added`}
        </h2>
        <p className="max-w-xs text-sm text-muted">
          {added.size === 0
            ? "Hype buddies are your closest friends, pick a few below to see their posts here first."
            : "Their posts come first in the Hype buddies feed. Pull down to refresh it, and pick more below."}
        </p>
      </div>

      {people.length === 0 ? (
        <p className="px-6 py-6 text-center text-xs text-muted">
          Follow some people first, then come back to pick your Hype buddies.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {people.map((p) => {
            const name = p.display_name ?? p.username ?? "User";
            const isAdded = added.has(p.id);
            const href = p.username ? `/u/${p.username}` : "#";
            return (
              <div
                key={p.id}
                className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 transition-colors ${
                  isAdded ? "border-accent/30 bg-accent/[0.05]" : "border-border bg-surface"
                }`}
              >
                <Link href={href}>
                  <Avatar name={name} hue={p.avatar_hue ?? 280} size={44} src={p.avatar_url ?? undefined} />
                </Link>
                <div className="min-w-0 flex-1">
                  <Link href={href} className="block truncate text-sm font-semibold hover:underline">{name}</Link>
                  {p.username && <p className="truncate text-xs text-muted">@{p.username}</p>}
                </div>
                {/* His note 12: a plus, then a tick. The words live in the
                    label, which is where a screen reader reads them. */}
                <AddTick name={name} added={isAdded} busy={pendingId === p.id} onAdd={() => addHyper(p.id)} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
