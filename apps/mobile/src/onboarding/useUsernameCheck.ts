import { useEffect, useRef, useState } from "react";
import { cleanUsername, lostInName, takenWords } from "@hypefy/core/signup-flow";
import { isOnlyDigits, isUsernameAllowed, USERNAME_ONLY_DIGITS } from "@hypefy/core/username";
import { supabase } from "@/supabase";
import { askAboutName, type NameAnswer } from "@/onboarding/name-check";

const WAIT_MS = 450;
type Status = "idle" | "invalid" | "checking" | NameAnswer["status"];

function before(name: string): Status {
  if (name.length === 0) return "idle";
  return isUsernameAllowed(name) ? "checking" : "invalid";
}

/** The web's hook of the same name: a username field that says whether the name is free. */
export function useUsernameCheck(userId: string | null = null) {
  const [username, setUsername] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [ideas, setIdeas] = useState<string[]>([]);
  /** Something they typed was left out. */
  const [lost, setLost] = useState(false);
  /** The name the field holds now, so a slow answer about an older one is dropped. */
  const latest = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  /** `who` is for the screen that learns whose profile it is and fills the name in one go. */
  function change(raw: string, wait = WAIT_MS, who = userId) {
    const name = cleanUsername(raw);
    latest.current = name;
    // Stays until the field is emptied, or the next letter would take it away.
    setLost((was) => name !== "" && (was || lostInName(raw)));
    setUsername(name);
    setStatus(before(name));
    // They were near the last name, not this one.
    setIdeas([]);
    if (timer.current) clearTimeout(timer.current);
    if (!isUsernameAllowed(name)) return;
    timer.current = setTimeout(() => {
      void askAboutName(supabase as never, name, who).then((answer) => {
        if (latest.current !== name) return;
        setStatus(answer.status);
        setIdeas(answer.ideas);
      });
    }, wait);
  }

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
