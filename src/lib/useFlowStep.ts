"use client";

import { useEffect, useState } from "react";

/**
 * Which screen of a flow is showing, with the browser's own Back moving
 * between them. Without this, Back from the second screen left the flow and
 * lost what was typed on the first.
 *
 * `?step=` is only a marker. A page loaded with one still starts at the
 * first screen, because what was typed before it is gone.
 */
export function useFlowStep<S extends string>(first: S): [S, (step: S) => void, () => void] {
  const [step, setStep] = useState<S>(first);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("step")) {
      window.history.replaceState(null, "", address(null));
    }
    const read = () => setStep((new URLSearchParams(window.location.search).get("step") as S | null) ?? first);
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [first]);

  function go(next: S) {
    window.history.pushState(null, "", address(next));
    setStep(next);
    window.scrollTo(0, 0);
  }
  return [step, go, () => window.history.back()];
}

function address(step: string | null): string {
  const url = new URL(window.location.href);
  if (step) url.searchParams.set("step", step);
  else url.searchParams.delete("step");
  return url.pathname + url.search;
}
