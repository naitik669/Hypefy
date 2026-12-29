"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import type { FirstPerson } from "@hypefy/core/first-people";
import { followedWords, nextPerson } from "@hypefy/core/signup-flow";
import { FlowScreen, PLAIN, PRIMARY, QUIET, Title } from "@/components/auth/flow/FlowScreen";
import { useToast } from "@/components/ui/ToastProvider";
import { createClient } from "@/lib/supabase/client";

const nameOf = (p: FirstPerson) => p.display_name ?? p.username ?? "User";

/**
 * The last step of sign-up: people to follow, one at a time and large. Either
 * answer brings the next person, a follow can be taken back, and the page can
 * be left at any point.
 */
export function FollowSuggestions({ people }: { people: FirstPerson[] }) {
  const supabase = createClient();
  const toast = useToast();
  const router = useRouter();
  const [at, setAt] = useState(0);
  const [followed, setFollowed] = useState<ReadonlySet<string>>(new Set());
  /** The one just followed, while that can be taken back in a tap. */
  const [just, setJust] = useState<FirstPerson | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** Follows go out one after another, so an Undo can't overtake its own follow. */
  const sending = useRef<Promise<unknown>>(Promise.resolve());

  const person = people[at];

  function mark(id: string, on: boolean) {
    setFollowed((was) => {
      const now = new Set(was);
      if (on) now.add(id);
      else now.delete(id);
      return now;
    });
  }

  /** True once the database has it. */
  function send(fn: "follow_user" | "unfollow_user", id: string): Promise<boolean> {
    const sent = sending.current.then(async () => !(await supabase.rpc(fn, { p_target: id })).error);
    sending.current = sent;
    return sent;
  }

  async function leave() {
    setLeaving(true);
    // The next screen counts who is followed, so the last one has to be in.
    await sending.current;
    router.push("/onboarding/arrive");
  }

  function onward(now: ReadonlySet<string>) {
    const next = nextPerson(people.map((p) => p.id), at, now);
    if (next < 0) return false;
    setAt(next);
    return true;
  }

  async function follow() {
    if (leaving) return;
    const who = person;
    const was = at;
    mark(who.id, true);
    setJust(who);
    const more = onward(new Set(followed).add(who.id));
    if (!more) setLeaving(true);
    // Of every follow in the app this one matters most: it is the only
    // thing seeding a brand new account's feed.
    if (await send("follow_user", who.id)) {
      if (!more) await leave();
      return;
    }
    mark(who.id, false);
    setJust((now) => (now === who ? null : now));
    setLeaving(false);
    setAt(was);
    toast(`Couldn't follow ${nameOf(who)}. Try again.`, "error");
  }

  async function undo() {
    if (!just || leaving) return;
    const who = just;
    setJust(null);
    mark(who.id, false);
    setAt(people.indexOf(who));
    if (await send("unfollow_user", who.id)) return;
    mark(who.id, true);
    toast("Couldn't update that. Try again.", "error");
  }

  function pass() {
    if (leaving) return;
    setJust(null);
    if (!onward(followed)) void leave();
  }

  const name = nameOf(person);
  const words = (person.profile_tags ?? []).join(", ") || person.bio || (person.username ? `@${person.username}` : "");
  const why = person.why && <p className="mb-2.5 w-fit rounded-[10px] bg-accent px-3 py-1.5 text-[13px] font-bold text-accent-ink">{person.why}</p>;
  const undoBar = just && (
    <div role="status" className="flex h-[52px] items-center rounded-2xl bg-[#0a0a0acc] pl-4 pr-1.5 text-[15px] font-bold lg:bg-[#1e1e1e]">
      <span className="min-w-0 flex-1 truncate">Following {nameOf(just)}</span>
      <button type="button" onClick={undo} className="h-11 px-3 underline underline-offset-2">Undo</button>
    </div>
  );
  const photos = person.photos.length > 0 && (
    <div className="flex gap-2">
      {person.photos.map((src) => (
        <div key={src} className="h-[84px] min-w-0 flex-1 overflow-hidden rounded-[14px] bg-[#1a1a1a] lg:h-[120px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" className="h-full w-full object-cover" />
        </div>
      ))}
    </div>
  );
  const answers = (
    <div className="flex gap-2.5">
      <button type="button" onClick={pass} disabled={leaving} className={`${QUIET} !w-auto flex-1 !bg-white/15`}>Not now</button>
      <button type="button" onClick={follow} disabled={leaving} className={`${PRIMARY} !w-auto flex-[1.6]`}>Follow</button>
    </div>
  );

  return (
    <FlowScreen
      step="people"
      side={
        <div className="relative h-full">
          <Portrait person={person} name={name} />
          <div className="absolute inset-x-10 bottom-10">
            {why}
            <p className="truncate pb-1 text-[72px] font-extrabold leading-[1.1] tracking-[-0.045em]">{name}</p>
            <p className="line-clamp-2 text-lg text-[#e0e0e0]">{words}</p>
          </div>
        </div>
      }
      footer={
        <button type="button" disabled={leaving} onClick={() => void leave()} className={followed.size > 0 ? PLAIN : QUIET}>
          {leaving ? <Loader2 size={18} className="animate-spin" /> : followed.size > 0 ? "Done" : "Skip for now"}
        </button>
      }
    >
      <Title>Find your people.</Title>
      <p className="-mt-2 text-[15px] text-[#b4b4b4]">{followedWords(followed.size)}</p>
      <div data-person={person.id} className="relative -mx-2 min-h-[420px] flex-1 overflow-hidden rounded-[30px] lg:hidden">
        <Portrait person={person} name={name} />
        <div className="absolute inset-x-3.5 top-3.5">{undoBar}</div>
        <div className="absolute inset-x-[18px] bottom-[18px] flex flex-col gap-3">
          <div>
            {why}
            <p className="truncate pb-0.5 text-[34px] font-extrabold leading-[1.15] tracking-[-0.04em]">{name}</p>
            <p className="line-clamp-2 text-[15px] text-[#e4e4e4]">{words}</p>
          </div>
          {photos}
          {answers}
        </div>
      </div>
      <div className="hidden flex-col gap-4 lg:flex">
        {undoBar}
        {photos}
        {answers}
      </div>
      {people.length > 1 && (
        <div role="img" aria-label={`Person ${at + 1} of ${people.length}`} className="flex justify-center gap-1.5">
          {people.map((p, i) => (
            <span key={p.id} className={`h-2 rounded-full transition-all ${i === at ? "w-[22px] bg-white" : followed.has(p.id) ? "w-2 bg-accent" : "w-2 bg-[#4d4d4d]"}`} />
          ))}
        </div>
      )}
    </FlowScreen>
  );
}

/** Their photo across the whole panel, or their colour and initial without one. */
function Portrait({ person, name }: { person: FirstPerson; name: string }) {
  const src = avatarFullUrl(person.avatar_url);
  const hue = person.avatar_hue ?? 280;
  return (
    <div className="absolute inset-0">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src} src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        <div
          className="flex h-full items-center justify-center pb-52 text-[160px] font-extrabold text-white/90"
          style={{ background: `linear-gradient(145deg, hsl(${hue} 45% 46%), hsl(${(hue + 36) % 360} 45% 34%))` }}
        >
          {name.trim()[0]?.toUpperCase()}
        </div>
      )}
      <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-transparent from-35% to-[#0a0a0aeb] to-80%" />
    </div>
  );
}
