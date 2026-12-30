"use client";

import { useEffect, useState } from "react";
import { newcomerName } from "@hypefy/core/first-things";
import { helloName } from "@hypefy/core/signup-flow";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { createClient } from "@/lib/supabase/client";

/** The first line of a new account's Activity: a hello, and what the page is for. */
export function WelcomeRow() {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    void newcomerName(createClient()).then((who) => {
      if (!gone) setName(who);
    });
    return () => {
      gone = true;
    };
  }, []);
  if (!name) return null;
  return (
    <div data-welcome className="flex items-center gap-3 bg-[#141a0b] px-4 py-3">
      <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[15px] bg-accent text-accent-ink">
        <HypeIcon size={22} fill="currentColor" />
      </span>
      <p className="text-[15px] leading-[21px]">
        <b className="font-bold">Welcome to Hypefy, {helloName(name)}.</b> Hypes, follows and comments land here.
      </p>
    </div>
  );
}
