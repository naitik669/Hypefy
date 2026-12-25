import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Whether the phone asks for less movement (Android's Remove animations,
 * iOS's Reduce Motion): the web's prefers-reduced-motion.
 *
 * One listener for the whole app rather than one read per component, so a
 * list of fifty rows does not ask fifty times. Until the phone answers it
 * is false, as CSS is before a media query matches.
 */
let reduced = false;
let asked = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (next === reduced) return;
  reduced = next;
  listeners.forEach((tell) => tell());
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  if (!asked) {
    asked = true;
    AccessibilityInfo.addEventListener("reduceMotionChanged", set);
    // Not known: motion stays on, which is what the phone does by default.
    void AccessibilityInfo.isReduceMotionEnabled().then(set, () => {});
  }
  return () => {
    listeners.delete(tell);
  };
}

const read = () => reduced;

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, read, read);
}
