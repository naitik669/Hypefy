import { useCallback, useState } from "react";
import { optimistic, settle, type HypeState } from "@hypefy/core/hype";
import { didFirstThing } from "@hypefy/core/first-things";
import { supabase } from "@/supabase";
import { toast } from "@/ui/toast";

/**
 * Hyping one post, with the optimistic update and the rollback.
 *
 * The first write the phone makes. The three rules it has to get right are
 * in @hypefy/core/hype, shared with the web's FeedCard, so what is left
 * here is the round trip and the in-flight guard:
 *
 *  - **One at a time.** Two overlapping toggles on one row race, and
 *    whichever RPC answers last wins — so the count settles on a value
 *    neither tap asked for. Refusing the second tap is cheaper than
 *    reconciling them, and it is what the web does.
 *  - **Roll back to what was there BEFORE**, not to the opposite of now.
 *    Those are the same thing until two taps overlap, which the guard
 *    prevents — so this is belt and braces, and cheap.
 *
 * `toggle_hype` is the same RPC the web calls, with the same three
 * arguments. It does the counting server-side and returns the true state,
 * which is why `settle` exists: the client's guess is for the 200ms before
 * the answer arrives, not the thing of record.
 *
 * A failure puts the star and the count back and says so, in the web's words.
 * Until 25 Dec 2026 it only put them back, which read as a button that does
 * nothing, above all to someone who had just been suspended.
 */
export function useHype(
  postId: string,
  ownerId: string,
  initial: HypeState,
  /** What is being hyped: `hypes` and toggle_hype serve posts, Shots and Shows alike. */
  targetType: "post" | "shot" = "post",
): {
  state: HypeState;
  pending: boolean;
  failed: boolean;
  toggle: () => void;
} {
  const [state, setState] = useState<HypeState>(initial);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const toggle = useCallback(() => {
    if (pending) return;
    const before = state;
    const guess = optimistic(before);
    setPending(true);
    setFailed(false);
    setState(guess);

    void (async () => {
      try {
        const { data, error } = await supabase.rpc("toggle_hype", {
          p_target_type: targetType,
          p_target_id: postId,
          p_owner_id: ownerId,
        });
        if (error) throw error;
        const next = settle(guess, data);
        setState(next);
        if (next.hyped) didFirstThing();
      } catch {
        setState(before);
        setFailed(true);
        toast("Couldn't hype. Try again.", "error");
      } finally {
        setPending(false);
      }
    })();
  }, [pending, state, postId, ownerId, targetType]);

  return { state, pending, failed, toggle };
}
