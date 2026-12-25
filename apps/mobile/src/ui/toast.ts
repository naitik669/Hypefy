import { useSyncExternalStore } from "react";
import { NOTICE_MS, type NoticeKind } from "../settings/notice";
import { UNDO_MS } from "../comments/actions";

/**
 * The web's toast (src/components/ui/ToastProvider.tsx), for a notice that
 * outlives the screen that raised it: deleting a Show closes its viewer, and
 * its Undo has to stay up over whatever is behind. A notice about the screen
 * you are still on keeps using useNotice and NoticeStrip.
 *
 * One at a time, as useNotice is; the web stacks them.
 */
export type ToastAction = { label: string; run: () => void };
export type Toast = { id: number; text: string; action: ToastAction | null };

let current: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let count = 0;
const listeners = new Set<() => void>();

function show(next: Toast | null) {
  current = next;
  listeners.forEach((l) => l());
}

export function currentToast(): Toast | null {
  return current;
}

/** Takes a toast down: the one on screen, or only `id` if that is still it. */
export function clearToast(id?: number): void {
  if (!current || (id !== undefined && current.id !== id)) return;
  if (timer) clearTimeout(timer);
  timer = null;
  show(null);
}

/** Says something over whatever is on screen. With an action it stays for Undo's window. */
export function toast(text: string, kind: NoticeKind = "plain", action: ToastAction | null = null): number {
  if (timer) clearTimeout(timer);
  const id = ++count;
  show({ id, text, action });
  timer = setTimeout(() => clearToast(id), action ? UNDO_MS : NOTICE_MS[kind]);
  return id;
}

export function useToastNow(): Toast | null {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, currentToast);
}
