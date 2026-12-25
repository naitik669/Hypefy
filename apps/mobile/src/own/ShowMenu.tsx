import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Bookmark, BookmarkCheck, Trash2 } from "lucide-react-native";
import { keepShow, unkeepShow } from "@hypefy/core/show-keep";
import { Sheet } from "@/library/Sheet";
import { supabase } from "@/supabase";
import { family, palette, type } from "@/theme";
import { deleteOwn } from "./held";
import { OwnRow } from "./OwnRow";
import { releaseRow } from "./release";
import { OWN_WORDS, deleteShowRow, loadShowKept, type OwnDb } from "./rows";

const db = supabase as unknown as OwnDb;

/**
 * The ⋯ menu on your own Show: the web ShowViewer's owner menu. Delete
 * closes the viewer at once and the row goes when Undo's window passes, so
 * the Undo is the app's toast and not the viewer's.
 */
export function ShowMenu({
  open,
  onClose,
  show,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  show: { id: string; user_id: string };
  /** Closes the viewer. */
  onDeleted: () => void;
}) {
  const [kept, setKept] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void loadShowKept(db, show.id).then((got) => {
      if (live) setKept(got);
    });
    return () => {
      live = false;
    };
  }, [open, show.id]);

  function close() {
    onClose();
    setProblem(null);
  }

  async function toggleKept() {
    setBusy(true);
    setProblem(null);
    const next = !kept;
    const ok = next ? await keepShow(supabase, show.user_id, show.id) : await unkeepShow(supabase, show.id);
    setBusy(false);
    if (!ok) return setProblem(OWN_WORDS.showcaseFailed);
    setKept(next);
    close();
  }

  function remove() {
    close();
    let row: unknown = null;
    deleteOwn({
      kind: "show",
      id: show.id,
      said: OWN_WORDS.showDeleted,
      remove: async () => {
        row = await deleteShowRow(db, show.id);
        return row ? null : OWN_WORDS.showDeleteFailed;
      },
      release: () => void releaseRow(row),
    });
    onDeleted();
  }

  return (
    <Sheet open={open} onClose={close} title="Your Show">
      {problem && <Text style={styles.problem}>{problem}</Text>}
      <View>
        <OwnRow
          icon={kept ? BookmarkCheck : Bookmark}
          label={kept ? "Remove from Showcase" : "Add to Showcase"}
          sub={kept ? "Remove from your profile highlights" : "Pin permanently to your profile"}
          disabled={kept === null}
          pending={busy}
          onPress={() => void toggleKept()}
        />
        <OwnRow icon={Trash2} label="Delete Show" sub="You get 5 seconds to undo" danger onPress={remove} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  problem: { marginBottom: 8, color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
});
