import * as Haptics from "expo-haptics";
import { PEEK_HOLD_MS, openPeek, type PeekTarget } from "./peek";

/** Spread on a grid tile's Pressable: hold it to lift the post or Shot (web GridPeek). A tap still opens it. */
export function peekHold(target: PeekTarget) {
  return {
    delayLongPress: PEEK_HOLD_MS,
    onLongPress: () => {
      if (openPeek(target)) void Haptics.selectionAsync();
    },
  };
}
