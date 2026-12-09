"use client";

import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * One message row that redraws only when something it shows has changed.
 *
 * RealChatView draws every message inline in one map, so any state change
 * in that 3,000-line component — the send button appearing, a send settling,
 * a reaction anywhere — redrew every bubble in the thread. Measured 9 Dec
 * 2026 (jsdom, dev React): a 150-message thread took a median 31 ms and up
 * to 138 ms per redraw, so a long chat dropped frames on every send.
 *
 * The row's JSX stays where it was, in RealChatView; this only decides
 * whether to run it again. `deps` is everything the row reads that can
 * change, flattened to values compared with Object.is. When they are all
 * the same, React keeps the previous output and skips the whole subtree.
 *
 * That makes the deps list the contract. A value the row reads that is
 * missing from it would leave the row stale, which is why
 * tests/chat-row-memo.test.ts checks the list against the row's source.
 * Event handlers are the other half: a kept row keeps its old closures, so
 * every handler the row calls goes through useLiveFns, whose functions never
 * change identity and always call the newest version.
 */
export const MemoRow = memo(
  function MemoRow({ render }: { deps: readonly unknown[]; render: () => ReactNode }) {
    return <>{render()}</>;
  },
  (a, b) => sameDeps(a.deps, b.deps),
);

export function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any function shape, passed through unchanged
type Fns = Record<string, (...args: any[]) => any>;

/**
 * Stable stand-ins for event handlers, each calling the newest version.
 *
 * The set of names is fixed at first render. Updated in a layout effect,
 * which runs after every commit and before the browser can deliver an event
 * to what was committed, so a tap never reaches last render's handler.
 */
export function useLiveFns<T extends Fns>(fns: T): T {
  const latest = useRef(fns);
  useLayoutEffect(() => {
    latest.current = fns;
  });
  const [stable] = useState(() => {
    const out: Fns = {};
    for (const k of Object.keys(fns)) out[k] = (...args) => latest.current[k](...args);
    return out as T;
  });
  return stable;
}
