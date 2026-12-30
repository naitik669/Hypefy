"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Camera, Check, ChevronDown, ChevronRight, UserPlus, X } from "lucide-react";
import { firstThings, HIDE_FIRST_THINGS, loadFirstState, onFirstThing, type FirstState, type FirstThing } from "@hypefy/core/first-things";
import { helloName } from "@hypefy/core/signup-flow";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { useToast } from "@/components/ui/ToastProvider";
import { createClient } from "@/lib/supabase/client";

/** Where a tap goes. Hyping happens in the feed under the card, so that row brings the first post up. */
const HREF: Record<FirstThing["key"], string | null> = { follow: "/people", hype: null, post: "/create/post" };
const toFirstPost = () => document.querySelector("[data-feed-anchor]")?.scrollIntoView({ behavior: "smooth", block: "center" });
const ICON = {
  follow: <UserPlus size={18} />,
  hype: <HypeIcon size={18} fill="currentColor" className="text-[#ffd000]" />,
  post: <Camera size={18} />,
};

/** The first three things to do, at the top of a new account's Home. Gone once done, hidden, or a week old. */
export function FirstThings({ userId, name, initial }: { userId: string; name: string; initial: FirstState }) {
  const supabase = createClient();
  const toast = useToast();
  const [state, setState] = useState(initial);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let gone = false;
    const look = () =>
      void loadFirstState(supabase, userId).then((now) => {
        if (now && !gone) setState(now);
      });
    // Coming back to Home can show the page as it was left.
    look();
    const stop = onFirstThing(look);
    return () => {
      gone = true;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  async function hide() {
    setHidden(true);
    const { error } = await supabase.auth.updateUser(HIDE_FIRST_THINGS);
    if (!error) return;
    setHidden(false);
    toast("Couldn't hide that. Try again.", "error");
  }

  const rows = firstThings(state);
  if (hidden || rows.length === 0) return null;
  return (
    <section data-first-things aria-label="First things to do" className="mx-4 mb-4 mt-2 rounded-[24px] bg-[#161616] px-4 pb-2.5 pt-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 truncate text-[21px] font-extrabold tracking-[-0.025em]">Make it yours, {helloName(name)}</h2>
        <button type="button" aria-label="Hide this" onClick={() => void hide()} className="-mr-2.5 flex h-11 w-11 shrink-0 items-center justify-center text-[#b4b4b4]">
          <X size={18} />
        </button>
      </div>
      {rows.map((row) => {
        const href = row.done ? null : HREF[row.key];
        const inside = (
          <>
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${row.done ? "bg-accent text-accent-ink" : "bg-[#2f2f2f]"}`}>
              {row.done ? <Check size={18} strokeWidth={3.2} /> : ICON[row.key]}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-[15px] font-bold leading-5 ${row.done ? "text-[#a0a0a0]" : ""}`}>{row.title}</span>
              <span className="block text-[13px] leading-[18px] text-[#b4b4b4]">{row.sub}</span>
            </span>
            {href && <ChevronRight size={18} className="shrink-0 text-[#b4b4b4]" />}
            {row.key === "hype" && !row.done && <ChevronDown size={18} className="shrink-0 text-[#b4b4b4]" />}
          </>
        );
        const line = "flex min-h-[54px] items-center gap-3";
        if (row.key === "hype" && !row.done) {
          return <button key={row.key} type="button" onClick={toFirstPost} className={`${line} w-full text-left`}>{inside}</button>;
        }
        return href ? (
          <Link key={row.key} href={href} className={line}>{inside}</Link>
        ) : (
          <div key={row.key} className={line}>{inside}</div>
        );
      })}
    </section>
  );
}
