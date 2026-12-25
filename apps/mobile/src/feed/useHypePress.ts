import * as Haptics from "expo-haptics";
import type { HypeState } from "@hypefy/core/hype";
import { useHypeFx } from "./HypeFx";
import { pressHype } from "./hype-press";

/** The web's haptics.success and haptics.tap. */
export function buzz(kind: "up" | "down") {
  if (kind === "up") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  else void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}

/** A hype star's press, with its burst or its break and the phone's answer. Draw `fx` on a HypeStar. */
export function useHypePress(state: HypeState, busy: boolean, toggle: () => void) {
  const { fx, play } = useHypeFx();
  return { fx, play, press: () => pressHype({ state, busy }, { play, buzz, toggle }) };
}
