"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { FlowScreen, PLAIN, PRIMARY, Title } from "@/components/auth/flow/FlowScreen";
import { useToast } from "@/components/ui/ToastProvider";
import { createClient } from "@/lib/supabase/client";

export type SuggestedPerson = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
  bio: string | null;
  profile_tags: string[] | null;
  /** Up to three of their pictures, newest first. */
  photos: string[];
};

/**
 * The last step of sign-up: people to follow, one at a time and large. Any of
 * them can be passed over, and so can the page.
 */
export function FollowSuggestions({ people }: { people: SuggestedPerson[] }) {
  const supabase = createClient();
  const toast = useToast();
  const router = useRouter();
  const [at, setAt] = useState(0);
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const person = people[at];
  const following = followed.has(person.id);
  const move = (by: number) => setAt((at + by + people.length) % people.length);

  function mark(id: string, on: boolean) {
    setFollowed((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function toggleFollow() {
    if (pendingId) return;
    const { id } = person;
    setPendingId(id);
    mark(id, !following);
    const { error } = await supabase.rpc(following ? "unfollow_user" : "follow_user", { p_target: id });
    // Of every follow in the app this one matters most: it is the only
    // thing seeding a brand new account's feed.
    if (error) {
      mark(id, following);
      toast(following ? "Couldn't update that. Try again." : "Couldn't follow. Try again.", "error");
    }
    setPendingId(null);
  }

  const name = person.display_name ?? person.username ?? "User";
  const words = (person.profile_tags ?? []).join(", ") || person.bio || (person.username ? `@${person.username}` : "");
  const photos = person.photos.length > 0 && (
    <div className="flex gap-2">
      {person.photos.map((src) => (
        <div key={src} className="h-[78px] min-w-0 flex-1 overflow-hidden rounded-[14px] bg-[#1a1a1a] lg:h-[120px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" className="h-full w-full object-cover" />
        </div>
      ))}
    </div>
  );
  const follow = (
    <button
      type="button"
      onClick={toggleFollow}
      disabled={pendingId === person.id}
      aria-pressed={following}
      className={following ? `${PRIMARY} !bg-[#2a2a2a] !text-foreground` : PRIMARY}
    >
      {following ? "Following" : "Follow"}
    </button>
  );
  const arrow = "flex h-11 w-11 items-center justify-center rounded-[15px] bg-[#1e1e1e]";

  return (
    <FlowScreen
      step="people"
      side={
        <div className="relative h-full">
          <Portrait person={person} name={name} />
          <div className="absolute inset-x-10 bottom-10">
            <p className="truncate pb-1 text-[72px] font-extrabold leading-[1.1] tracking-[-0.045em]">{name}</p>
            <p className="line-clamp-2 text-lg text-[#e0e0e0]">{words}</p>
          </div>
        </div>
      }
      footer={
        <button
          type="button"
          disabled={leaving}
          onClick={() => {
            setLeaving(true);
            router.push("/home");
          }}
          className={PLAIN}
        >
          {leaving ? <Loader2 size={18} className="animate-spin" /> : followed.size > 0 ? "Open Hypefy" : "Skip for now"}
        </button>
      }
    >
      <Title>Find your people</Title>
      <p className="-mt-1 text-[15px] text-[#b4b4b4]">Follow a few so Home isn&apos;t empty.</p>
      <div data-person={person.id} className="relative -mx-1 min-h-[420px] flex-1 overflow-hidden rounded-[32px] lg:hidden">
        <Portrait person={person} name={name} />
        <div className="absolute inset-x-[18px] bottom-[18px] flex flex-col gap-3.5">
          <div>
            <p className="truncate pb-0.5 text-4xl font-extrabold leading-[1.1] tracking-[-0.04em]">{name}</p>
            <p className="mt-1 line-clamp-2 text-[15px] text-[#e0e0e0]">{words}</p>
          </div>
          {photos}
          {follow}
        </div>
      </div>
      <div className="hidden flex-col gap-4 lg:flex">
        {photos}
        {follow}
      </div>
      {people.length > 1 && (
        <div className="flex items-center justify-between">
          <button type="button" aria-label="Previous person" onClick={() => move(-1)} className={arrow}>
            <ChevronLeft size={22} />
          </button>
          <div role="img" aria-label={`${at + 1} of ${people.length}`} className="flex gap-1.5">
            {people.map((p, i) => (
              <span key={p.id} className={`h-2 rounded-full transition-all ${i === at ? "w-[22px] bg-white" : followed.has(p.id) ? "w-2 bg-accent" : "w-2 bg-[#4a4a4a]"}`} />
            ))}
          </div>
          <button type="button" aria-label="Next person" onClick={() => move(1)} className={arrow}>
            <ChevronRight size={22} />
          </button>
        </div>
      )}
    </FlowScreen>
  );
}

/** Their photo across the whole panel, or their colour and initial without one. */
function Portrait({ person, name }: { person: SuggestedPerson; name: string }) {
  const src = avatarFullUrl(person.avatar_url);
  const hue = person.avatar_hue ?? 280;
  return (
    <div className="absolute inset-0">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src} src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        <div
          className="flex h-full items-center justify-center pb-40 text-[160px] font-extrabold text-white/90"
          style={{ background: `linear-gradient(145deg, hsl(${hue} 45% 46%), hsl(${(hue + 36) % 360} 45% 34%))` }}
        >
          {name.trim()[0]?.toUpperCase()}
        </div>
      )}
      <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-transparent from-40% to-[#0a0a0aeb]" />
    </div>
  );
}
