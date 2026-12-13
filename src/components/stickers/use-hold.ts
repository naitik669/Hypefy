"use client";

import { useRef } from "react";

/** How long a finger has to stay on a tile before it counts as a hold. */
export const HOLD_MS = 450;

/**
 * Press-and-hold on a tile, for its menu: a finger held HOLD_MS, or a
 * right-click. The click that ends a hold does not also count as a tap.
 *
 * Spread the returned handlers on the button; `ref` goes on it too.
 */
export function useHold(onHold: (el: HTMLElement) => void, onTap: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const ref = useRef<HTMLButtonElement>(null);

  function cancel() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }
  function hold() {
    cancel();
    held.current = true;
    if (ref.current) onHold(ref.current);
  }

  return {
    ref,
    onPointerDown: (e: React.PointerEvent) => {
      held.current = false;
      if (e.pointerType === "mouse") return; // a mouse holds with the right button instead
      cancel();
      timer.current = setTimeout(hold, HOLD_MS);
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    // Android also fires contextmenu on a long press; whichever comes
    // first opens the menu and the other finds it already open.
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); if (!held.current) hold(); },
    onClick: () => {
      if (held.current) { held.current = false; return; }
      onTap();
    },
  };
}
