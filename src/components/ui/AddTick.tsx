"use client";

import { Check, Loader2, Plus } from "lucide-react";
import { ADD_FACE, ADD_RADIUS, ADD_SIZE, ADDED_FACE, ADDED_MARK, addLabel } from "@hypefy/core/add-tick";

/**
 * Add, and added: a plus, then a tick (his note 12).
 *
 * The words are gone from the face and kept for screen readers, where they
 * are the only thing that can carry them.
 */
export function AddTick({
  name,
  added,
  busy,
  onAdd,
}: {
  name: string;
  added: boolean;
  busy?: boolean;
  onAdd: () => void;
}) {
  return (
    <button
      type="button"
      data-add-tick={added ? "added" : "add"}
      onClick={onAdd}
      disabled={added || busy}
      aria-label={addLabel(name, added)}
      className="flex shrink-0 items-center justify-center transition-transform active:scale-95 disabled:opacity-100"
      style={{
        width: ADD_SIZE,
        height: ADD_SIZE,
        borderRadius: ADD_RADIUS,
        background: added ? ADDED_FACE : ADD_FACE,
        color: added ? ADDED_MARK : undefined,
      }}
    >
      {busy ? (
        <Loader2 size={18} className="animate-spin" />
      ) : added ? (
        <Check size={20} strokeWidth={3} />
      ) : (
        <Plus size={20} strokeWidth={2.6} />
      )}
    </button>
  );
}
