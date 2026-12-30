"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { cleanUsername, lostInName, takenWords, usernameIdeas } from "@hypefy/core/signup-flow";
import { isOnlyDigits, isUsernameAllowed, USERNAME_ONLY_DIGITS } from "@hypefy/core/username";

/** "offline": nobody answered, which is not the same as free. */
export type UsernameStatus = "idle" | "invalid" | "checking" | "available" | "taken" | "offline";

const WAIT_MS = 450;

/**
 * A username field that says whether the name is free, for someone signing up
 * and for someone finishing a new profile (whose own name is not "taken").
 */
export function useUsernameCheck({ initial = "", userId = null }: { initial?: string; userId?: string | null } = {}) {
  const supabase = createClient();
  const [username, setUsername] = useState(initial);
  const [status, setStatus] = useState<UsernameStatus>(() => before(initial));
  const [ideas, setIdeas] = useState<string[]>([]);
  /** Something they typed was left out. */
  const [lost, setLost] = useState(false);
  /** The name the field holds now, so a slow answer about an older one is dropped. */
  const latest = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function ask(name: string) {
    const nearby = usernameIdeas(name);
    const { data, error } = await supabase.from("profiles").select("id, username").in("username", [name, ...nearby]);
    if (latest.current !== name) return;
    if (error) {
      setStatus("offline");
      setIdeas([]);
      return;
    }
    const rows = (data ?? []) as { id: string; username: string }[];
    setStatus(rows.some((r) => r.username === name && r.id !== userId) ? "taken" : "available");
    setIdeas(nearby.filter((n) => !rows.some((r) => r.username === n)).slice(0, 3));
  }

  function change(raw: string, wait = WAIT_MS) {
    const name = cleanUsername(raw);
    latest.current = name;
    // Stays until the field is emptied, or the next letter would take it away.
    setLost((was) => name !== "" && (was || lostInName(raw)));
    setUsername(name);
    setStatus(before(name));
    // They were near the last name, not this one.
    setIdeas([]);
    if (timer.current) clearTimeout(timer.current);
    if (isUsernameAllowed(name)) timer.current = setTimeout(() => void ask(name), wait);
  }

  // A name that is already in the field is checked like a typed one: Next
  // once sat greyed out beside a perfectly good name until it was edited.
  useEffect(() => {
    // Sets state only once the answer is back, which the rule can't see.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isUsernameAllowed(initial)) void ask(initial);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // Once, for the name the screen opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const problem =
    status === "taken"
      ? takenWords(username, ideas)
      : status === "invalid"
        ? isOnlyDigits(username)
          ? USERNAME_ONLY_DIGITS
          : "Use 3 or more letters."
        : status === "offline"
          ? "Couldn't check that name. Check your connection."
          : null;

  return { username, status, ideas, lost, problem, ready: status === "available", change, recheck: () => change(username, 0) };
}

/** Where a name stands before anyone has been asked about it. */
function before(name: string): UsernameStatus {
  if (name.length === 0) return "idle";
  return isUsernameAllowed(name) ? "checking" : "invalid";
}
