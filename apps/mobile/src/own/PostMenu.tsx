import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Archive, Link2, MessageCircle, MessageCircleOff, Pencil, Pin, PinOff, Save, Trash2 } from "lucide-react-native";
import { setArchived, setCommentsOff, setPinned } from "@hypefy/core/post-controls";
import { Sheet } from "@/library/Sheet";
import { supabase } from "@/supabase";
import { toast } from "@/ui/toast";
import { family, palette, type } from "@/theme";
import { deleteOwn, takeAway } from "./held";
import { OwnRow } from "./OwnRow";
import { releaseRow } from "./release";
import {
  EDIT_BODY_MAX,
  EDIT_CAPTION_MAX,
  OWN_WORDS,
  deletePostRow,
  loadPostState,
  savePostWords,
  type OwnDb,
  type Words,
} from "./rows";
import { rememberWords } from "./words";

const db = supabase as unknown as OwnDb;

/**
 * The ⋯ menu on your own post: the web's PostActionsSheet for its owner, and
 * its EditPostSheet, which takes the menu's place in the same sheet (Sheet
 * says why two are never open together).
 *
 * Different from the web, and why: a sheet from the foot rather than a
 * popover at the corner, as every menu on the phone is; Share opens the
 * phone's Send to sheet, where the web's copies the link.
 */
export function PostMenu({
  open,
  onClose,
  postId,
  loaded,
  words,
  onShare,
}: {
  open: boolean;
  onClose: () => void;
  postId: string;
  /** The words the post arrived with, and the words on screen now. */
  loaded: Words;
  words: Words;
  onShare: () => void;
}) {
  const [state, setState] = useState<{ pinned: boolean; commentsOff: boolean } | null>(null);
  const [busy, setBusy] = useState<"archive" | "comments" | "pin" | null>(null);
  const [draft, setDraft] = useState<{ caption: string; body: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void loadPostState(db, postId).then((got) => {
      if (live) setState(got);
    });
    return () => {
      live = false;
    };
  }, [open, postId]);

  function close() {
    onClose();
    setDraft(null);
    setProblem(null);
  }

  async function archive() {
    setBusy("archive");
    const failed = await setArchived(supabase, "post", postId, true);
    setBusy(null);
    if (failed) return setProblem(failed);
    close();
    takeAway("post", postId);
    toast(OWN_WORDS.archived, "plain", { label: "Settings", offer: true, run: () => router.push("/settings/archive") });
  }

  async function togglePinned() {
    if (!state) return;
    const next = !state.pinned;
    setBusy("pin");
    const failed = await setPinned(supabase, postId, next);
    setBusy(null);
    if (failed) return setProblem(failed);
    close();
    toast(next ? OWN_WORDS.pinned : OWN_WORDS.unpinned);
  }

  async function toggleComments() {
    if (!state) return;
    const next = !state.commentsOff;
    setBusy("comments");
    const failed = await setCommentsOff(supabase, "post", postId, next);
    setBusy(null);
    if (failed) return setProblem(failed);
    close();
    toast(next ? OWN_WORDS.commentsOff : OWN_WORDS.commentsOn);
  }

  function remove() {
    close();
    let row: unknown = null;
    deleteOwn({
      kind: "post",
      id: postId,
      said: OWN_WORDS.postDeleted,
      remove: async () => {
        row = await deletePostRow(db, postId);
        return row ? null : OWN_WORDS.postDeleteFailed;
      },
      release: () => void releaseRow(row),
    });
  }

  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    setProblem(null);
    const got = await savePostWords(db, postId, draft);
    setSaving(false);
    if ("problem" in got) return setProblem(got.problem);
    rememberWords(postId, loaded, got.saved);
    close();
  }

  return (
    <Sheet open={open} onClose={close} title={draft ? "Edit post" : "Your post"}>
      {problem && <Text style={styles.problem}>{problem}</Text>}
      {draft ? (
        <View style={styles.form}>
          <View>
            <Text style={styles.label}>Caption</Text>
            <TextInput
              accessibilityLabel="Caption"
              value={draft.caption}
              onChangeText={(t) => setDraft({ ...draft, caption: t.slice(0, EDIT_CAPTION_MAX) })}
              placeholder="Write a caption…"
              placeholderTextColor={palette.faint}
              multiline
              style={[styles.input, styles.captionInput]}
            />
            <Text style={styles.count}>
              {draft.caption.length}/{EDIT_CAPTION_MAX}
            </Text>
          </View>
          <View>
            <Text style={styles.label}>Body (optional)</Text>
            <TextInput
              accessibilityLabel="Body (optional)"
              value={draft.body}
              onChangeText={(t) => setDraft({ ...draft, body: t.slice(0, EDIT_BODY_MAX) })}
              placeholder="Add more thoughts…"
              placeholderTextColor={palette.faint}
              multiline
              style={[styles.input, styles.bodyInput]}
            />
            <Text style={styles.count}>
              {draft.body.length}/{EDIT_BODY_MAX}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: saving }}
            disabled={saving}
            onPress={() => void save()}
            style={[styles.save, saving && styles.saveOff]}
          >
            {saving ? <ActivityIndicator size="small" color={palette.accentInk} /> : <Save size={16} color={palette.accentInk} />}
            <Text style={styles.saveText}>{saving ? "Saving…" : "Save changes"}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.menu}>
          <OwnRow
            icon={Link2}
            label="Share"
            onPress={() => {
              close();
              onShare();
            }}
          />
          <OwnRow
            icon={Pencil}
            label="Edit post"
            onPress={() => {
              setProblem(null);
              setDraft({ caption: words.caption ?? "", body: words.body ?? "" });
            }}
          />
          <OwnRow
            icon={state?.pinned ? PinOff : Pin}
            label={state?.pinned ? "Unpin from profile" : "Pin to profile"}
            disabled={!state}
            pending={busy === "pin"}
            onPress={() => void togglePinned()}
          />
          <OwnRow
            icon={state?.commentsOff ? MessageCircleOff : MessageCircle}
            label={state?.commentsOff ? "Turn comments on" : "Turn comments off"}
            disabled={!state}
            pending={busy === "comments"}
            onPress={() => void toggleComments()}
          />
          <OwnRow icon={Archive} label="Archive" sub="Only you can see it" pending={busy === "archive"} onPress={() => void archive()} />
          <OwnRow icon={Trash2} label="Delete post" danger onPress={remove} />
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  menu: { paddingBottom: 4 },
  form: { gap: 12, paddingBottom: 16 },
  label: { marginBottom: 4, color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
    textAlignVertical: "top",
  },
  captionInput: { minHeight: 80 },
  bodyInput: { minHeight: 100 },
  count: { marginTop: 2, textAlign: "right", color: palette.faint, fontFamily: family.normal, fontSize: 11 },
  problem: { marginBottom: 8, color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  save: { height: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 12, backgroundColor: palette.accent },
  saveOff: { opacity: 0.6 },
  saveText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
});
