/**
 * Hold a tab, slide to an option, let go to choose it: the web's
 * NavHoldMenu and AccountSwitchPad, as one gesture on the phone's bar.
 * This file is the geometry and the shared state; nav/HoldMenu.tsx draws it
 * and nav/BottomBar.tsx feeds it the finger.
 */

/** Hold before the menu appears (web HOLD_MS, both menus). */
export const HOLD_MS = 320;
/** A tile: the face or glyph, and the gap to the next (web ROW_TILE + gap). */
export const TILE = 52;
export const PITCH = 62;
/** How far from a tile's centre the finger still counts as on it. */
export const REACH = 46;

export type HoldItem = {
  key: string;
  label: string;
  /** A glyph by name (HoldMenu maps it), or a face. */
  icon?: "search" | "library" | "settings" | "post" | "shot" | "show" | "live" | "add";
  avatar?: { name: string; hue: number; src: string | null };
  unread?: number;
  /** Lit in red when under the finger (web: Live alone). */
  tone?: "danger";
};

export type Anchor = { x: number; y: number; width: number; height: number };
export type Layout = "stack" | "arc";
export type Point = { x: number; y: number };

/**
 * Where each tile's centre sits, in window coordinates. A stack rises
 * straight up from the tab, the first item nearest the thumb; the arc fans
 * the create options over the + button, left to right.
 */
export function tilePoints(layout: Layout, anchor: Anchor, count: number, screenWidth: number): Point[] {
  const cx = anchor.x + anchor.width / 2;
  if (layout === "stack") {
    // Kept on screen: a tab at the edge still has its tiles fully in view.
    const x = Math.min(Math.max(cx, TILE / 2 + 12), screenWidth - TILE / 2 - 12);
    return Array.from({ length: count }, (_, i) => ({ x, y: anchor.y - 18 - TILE / 2 - i * PITCH }));
  }
  const radius = 108;
  const cy = anchor.y + anchor.height / 2;
  const spread = Math.PI * 0.62;
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const angle = Math.PI / 2 + spread / 2 - t * spread;
    return { x: cx + Math.cos(angle) * radius, y: cy - Math.sin(angle) * radius };
  });
}

/** The tile under the finger, or null when it is on none of them. */
export function tileAt(points: Point[], x: number, y: number, reach = REACH): number | null {
  let best: number | null = null;
  let bestD = reach * reach;
  points.forEach((p, i) => {
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export type HoldState = {
  items: HoldItem[];
  points: Point[];
  /** The middle of the slot that was held, which Create's options fly out of. */
  from: Point;
  layout: Layout;
  at: number | null;
  label: string;
} | null;

let state: HoldState = null;
const listeners = new Set<() => void>();

export const holdMenu = {
  get: (): HoldState => state,
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  set(next: HoldState): void {
    state = next;
    for (const fn of listeners) fn();
  },
};
