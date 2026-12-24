import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DiaryEntry } from "@hypefy/core/spotlight";
import { undoable } from "@/comments/actions";
import { supabase } from "@/supabase";
import type { Me } from "@/spotlight/load";
import { clearNote, type MyNote } from "@/spotlight/note";

/**
 * Your UpDate as the screen shows it: the server's, until you save or
 * remove one here (web PagesStrip's justSaved). `undefined` means nothing
 * written this visit; null is a real value, a removed UpDate.
 *
 * Remove is held for Undo's window and only then sent (clear_note), as the
 * web's toast does; leaving the screen inside the window still removes it.
 */
export function useMyUpdate(serverMine: DiaryEntry | null, me: Me | null, userId: string | null) {
  const [justSaved, setJustSaved] = useState<MyNote | undefined>(undefined);
  const [undo, setUndo] = useState<{ run: () => void } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const held = useRef<{ cancel: () => void; flush: () => void } | null>(null);
  // Whether a removal is waiting out Undo's window (state, so render can read it).
  const [holding, setHolding] = useState(false);
  useEffect(() => () => held.current?.flush(), []);

  // A fresh read from the server is the truth again.
  const [seenServer, setSeenServer] = useState(serverMine);
  if (seenServer !== serverMine) {
    setSeenServer(serverMine);
    if (!holding) setJustSaved(undefined);
  }

  const current: MyNote = useMemo(
    () =>
      justSaved !== undefined
        ? justSaved
        : serverMine
          ? { text: serverMine.text, audience: serverMine.audience, track: serverMine.track, color: serverMine.color, imageUrl: serverMine.imageUrl }
          : null,
    [justSaved, serverMine],
  );

  // Drawn from the save the moment it lands, so the bubble changes under
  // your thumb rather than after a round trip.
  const mine: DiaryEntry | null = current
    ? {
        ...(serverMine ?? {
          userId: userId ?? "me",
          isSelf: true,
          name: me?.name ?? "You",
          username: null,
          hue: me?.hue ?? 280,
          avatarUrl: me?.avatarUrl ?? null,
          createdAt: new Date().toISOString(),
          color: null,
          imageUrl: null,
        }),
        text: current.text,
        audience: current.audience,
        track: current.track,
        ...(current.color !== undefined ? { color: current.color } : {}),
        ...(current.imageUrl !== undefined ? { imageUrl: current.imageUrl } : {}),
      }
    : null;

  const remove = useCallback(() => {
    const was = current;
    held.current?.flush();
    const h = undoable(async () => {
      held.current = null;
      setHolding(false);
      setUndo(null);
      const problem = await clearNote(supabase as never);
      if (problem) {
        setJustSaved(was);
        setFailed(problem);
      }
    });
    held.current = h;
    setHolding(true);
    setJustSaved(null);
    setFailed(null);
    setUndo({
      run: () => {
        h.cancel();
        held.current = null;
        setHolding(false);
        setUndo(null);
        setJustSaved(was);
      },
    });
  }, [current]);

  return { current, mine, saved: setJustSaved, remove, undo, failed };
}
