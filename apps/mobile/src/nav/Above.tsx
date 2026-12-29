import { Fragment, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * Draws its children over the whole app rather than where they are written.
 * A hold menu is placed by where its button stands on the screen, and a feed
 * card is a small, scrolled, clipped piece of one. Not a Modal: Android gives
 * that a window of its own, and the finger still holding the button is in
 * this one.
 *
 * AboveHost is mounted once, in the root layout.
 */
let shown: ReadonlyMap<number, ReactNode> = new Map();
let count = 0;
const listeners = new Set<() => void>();

function put(key: number, node: ReactNode | null) {
  const next = new Map(shown);
  if (node === null) next.delete(key);
  else next.set(key, node);
  shown = next;
  listeners.forEach((l) => l());
}

export function Above({ children }: { children: ReactNode }) {
  const [key] = useState(() => ++count);
  useEffect(() => put(key, children), [key, children]);
  useEffect(() => () => put(key, null), [key]);
  return null;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const read = () => shown;

export function AboveHost() {
  const all = useSyncExternalStore(subscribe, read, read);
  return [...all].map(([key, node]) => <Fragment key={key}>{node}</Fragment>);
}
