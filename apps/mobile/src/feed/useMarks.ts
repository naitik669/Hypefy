import { useCallback, useSyncExternalStore } from "react";
import { didFirstThing } from "@hypefy/core/first-things";
import { optimistic, settle, type HypeState } from "@hypefy/core/hype";
import { followAction, optimisticFollow, settleFollow, type FollowState } from "@hypefy/core/follow";
import { setRehype } from "@hypefy/core/rehype";
import { supabase } from "../supabase";
import { toast } from "../ui/toast";
import { setSaved } from "./post-view";
import { setShotSaved } from "../shots/viewer";
import { markBusy, noteDone, onMarks, readMark, tap, type MarkKind, type Marks } from "./marks";

/**
 * A card's hype, save, rehype and follow, read from and written through
 * feed/marks. `initial` is what the card was given, for something no read
 * has told the store about.
 *
 * feed/useHype stays for the Shots reel, which keeps its own marks.
 */
export function useMark<F extends keyof Marks>(kind: MarkKind, id: string, field: F, initial: Marks[F]): Marks[F] {
  const read = () => readMark(kind, id, field);
  return useSyncExternalStore(onMarks, read, read) ?? initial;
}

function useBusy(kind: MarkKind, id: string, field: keyof Marks): boolean {
  const read = () => markBusy(kind, id, field);
  return useSyncExternalStore(onMarks, read, read);
}

/** toggle_hype, with its optimistic update and its rollback (rules in core/hype). */
export function useHypeMark(kind: "post" | "shot" | "show", id: string, ownerId: string, initial: HypeState): { state: HypeState; pending: boolean; toggle: () => void } {
  const hyped = useMark(kind, id, "hyped", initial.hyped);
  const count = useMark(kind, id, "hypes", initial.count);
  const pending = useBusy(kind, id, "hyped");
  const toggle = useCallback(() => {
    const guess = optimistic({ hyped, count });
    const mine = tap(kind, id, { hyped: guess.hyped, hypes: guess.count }, { hyped, hypes: count });
    if (!mine) return;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("toggle_hype", { p_target_type: kind, p_target_id: id, p_owner_id: ownerId });
        if (error) throw error;
        const now = settle(guess, data);
        mine.settle({ hyped: now.hyped, hypes: now.count });
        if (now.hyped) didFirstThing();
      } catch {
        if (mine.fail()) toast("Couldn't hype. Try again.", "error");
      }
    })();
  }, [kind, id, ownerId, hyped, count]);
  return { state: { hyped, count }, pending, toggle };
}

/**
 * The web's toggleRehype. `toggle` answers which way it went, or null when
 * it did nothing.
 *
 * Takes the kind because a Shot is rehyped exactly as a post is, through
 * the same core function, and from 30 Dec 2026 the Shot card in the feed
 * has the control (the Home audit: it had only a star).
 */
export function useRehypeMark(
  postId: string,
  viewerId: string | null,
  initial: { on: boolean; count: number },
  kind: "post" | "shot" = "post",
) {
  const on = useMark(kind, postId, "rehyped", initial.on);
  const count = useMark(kind, postId, "rehypes", initial.count);
  const pending = useBusy(kind, postId, "rehyped");
  function toggle(): "up" | "down" | null {
    if (!viewerId) return null;
    const mine = tap(kind, postId, { rehyped: !on, rehypes: Math.max(0, count + (on ? -1 : 1)) }, { rehyped: on, rehypes: count });
    if (!mine) return null;
    void (async () => {
      const res = await setRehype(supabase as never, viewerId, kind, postId, !on, null);
      if (res.ok) mine.settle({ rehyped: res.rehyped });
      else mine.fail();
    })();
    return on ? "down" : "up";
  }
  return { on, count, pending, toggle };
}

/** The web's persistSave. `toggle` answers whether it did anything; `persist` whether it was written. */
export function useSaveMark(
  postId: string,
  viewerId: string | null,
  initial: boolean,
  kind: "post" | "shot" = "post",
) {
  const on = useMark(kind, postId, "saved", initial);
  const pending = useBusy(kind, postId, "saved");
  function write(next: boolean): Promise<boolean> | null {
    if (!viewerId) return null;
    const mine = tap(kind, postId, { saved: next }, { saved: on });
    if (!mine) return null;
    return (async () => {
      // A Shot is kept in the same Library through its own table, which is
      // what setShotSaved writes (shots/viewer).
      const ok = await (kind === "shot"
        ? setShotSaved(supabase as never, viewerId, postId, next)
        : setSaved(supabase as never, viewerId, postId, next)
      ).catch(() => false);
      if (ok) mine.settle();
      else if (mine.fail()) toast(next ? "Couldn't save" : "Couldn't unsave", "error");
      return ok;
    })();
  }
  return {
    on,
    pending,
    toggle: () => write(!on) !== null,
    persist: (next: boolean) => write(next) ?? Promise.resolve(false),
    /** Filing it in a playlist saved it, or was refused: no request of its own. */
    note: (saved: boolean) => noteDone(kind, postId, { saved }),
  };
}

/** Following an author, one state for all their cards (rules in core/follow). */
export function useFollowMark(authorId: string, initial: FollowState) {
  const state = useMark("author", authorId, "follow", initial);
  const pending = useBusy("author", authorId, "follow");
  function toggle() {
    const mine = tap("author", authorId, { follow: optimisticFollow(state) }, { follow: state });
    if (!mine) return;
    const action = followAction(state);
    void (async () => {
      try {
        const { data, error } = await supabase.rpc(action, { p_target: authorId });
        if (error) throw error;
        mine.settle(action === "follow_user" ? { follow: settleFollow(data) } : undefined);
        if (action === "follow_user") didFirstThing();
      } catch {
        // Said out loud, as on the web: a follow that slips back is an empty feed later.
        if (mine.fail()) toast(action === "follow_user" ? "Couldn't follow. Try again." : "Couldn't update that. Try again.", "error");
      }
    })();
  }
  return { state, pending, toggle };
}
