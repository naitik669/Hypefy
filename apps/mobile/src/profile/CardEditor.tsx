import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ArrowLeft, GripVertical, Plus, Trash2 } from "lucide-react-native";
import type { ProfileLink } from "@hypefy/core/profile-card";
import { undoable } from "@/comments/actions";
import { supabase } from "@/supabase";
import { family, palette } from "@/theme";
import { addCardLink, linkProblem, MAX_LINKS, removeCardLink, type LinkClient } from "./card";

/**
 * The web's ProfileCardEditor: the owner's link buttons, added and removed.
 *
 * A removed link leaves the list at once and its delete is held for Undo,
 * as the web holds it; leaving the editor inside the window still deletes.
 *
 * Platform difference, and why: the web's Undo is a toast. The phone has
 * no toast layer, so it is a strip at the foot of the editor, as the
 * phone's Library and comments do it.
 *
 * The grip is drawn, as on the web, where it does not drag either.
 */
export function CardEditor({
  userId,
  links,
  accent,
  accentInk,
  onChange,
  onDone,
}: {
  userId: string;
  links: ProfileLink[];
  accent: string;
  accentInk: string;
  onChange: (links: ProfileLink[]) => void;
  onDone: () => void;
}) {
  const client = supabase as unknown as LinkClient;
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ cancel: () => void } | null>(null);
  const pending = useRef<{ flush: () => void } | null>(null);
  const full = links.length >= MAX_LINKS;

  useEffect(() => () => pending.current?.flush(), []);

  async function add() {
    if (busy || full) return;
    setError(null);
    const checked = linkProblem(label, url);
    if ("error" in checked) return setError(checked.error);
    setBusy(true);
    const res = await addCardLink(client, userId, checked, links.length);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onChange([...links, res.link]);
    setLabel("");
    setUrl("");
  }

  function remove(id: string) {
    pending.current?.flush();
    const before = links;
    onChange(links.filter((l) => l.id !== id));
    const held = undoable(async () => {
      pending.current = null;
      setUndo(null);
      if (!(await removeCardLink(client, id))) {
        onChange(before);
        setError("Could not remove that link.");
      }
    });
    pending.current = held;
    setUndo({
      cancel: () => {
        held.cancel();
        pending.current = null;
        setUndo(null);
        onChange(before);
      },
    });
  }

  const canAdd = !busy && !!label.trim() && !!url.trim();
  return (
    <View style={styles.panel}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to card" onPress={onDone} style={styles.back}>
          <ArrowLeft size={18} color={palette.foreground} />
        </Pressable>
        <Text style={styles.title}>Edit card</Text>
      </View>
      <View style={styles.section}>
        <Text style={styles.label}>
          LINKS{links.length > 0 ? ` (${links.length}/${MAX_LINKS})` : ""}
        </Text>
        {links.map((l) => (
          <View key={l.id} style={styles.item}>
            <GripVertical size={14} color={palette.faint} />
            <View style={styles.itemWords}>
              <Text numberOfLines={1} style={styles.itemLabel}>
                {l.label}
              </Text>
              <Text numberOfLines={1} style={styles.itemUrl}>
                {l.url}
              </Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${l.label}`} onPress={() => remove(l.id)} style={styles.trash}>
              <Trash2 size={14} color={palette.faint} />
            </Pressable>
          </View>
        ))}
        {full ? (
          <Text style={styles.full}>That is the maximum. Remove one to add another.</Text>
        ) : (
          <View style={styles.form}>
            <TextInput
              value={label}
              onChangeText={setLabel}
              maxLength={40}
              placeholder="Button label"
              placeholderTextColor={palette.faint}
              accessibilityLabel="Button label"
              style={styles.input}
            />
            <View style={styles.formRow}>
              <TextInput
                value={url}
                onChangeText={setUrl}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="example.com/shop"
                placeholderTextColor={palette.faint}
                accessibilityLabel="Link address"
                onSubmitEditing={() => void add()}
                style={[styles.input, styles.urlInput]}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => void add()}
                disabled={!canAdd}
                style={[styles.add, { backgroundColor: accent }, !canAdd && styles.dim]}
              >
                <Plus size={15} color={accentInk} />
                <Text style={[styles.addText, { color: accentInk }]}>Add</Text>
              </Pressable>
            </View>
          </View>
        )}
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
      </View>
      {undo ? (
        <View style={styles.strip}>
          <Text style={styles.stripText}>Link removed</Text>
          <Pressable accessibilityRole="button" onPress={undo.cancel}>
            <Text style={[styles.stripAction, { color: accent }]}>Undo</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // rounded-[28px] border border-white/10 bg-white/[0.04] p-6, gap-5
  panel: {
    gap: 20,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    backgroundColor: "rgba(255,255,255,0.04)",
    padding: 24,
  },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  back: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: family.bold, fontSize: 14, color: palette.foreground },
  section: { gap: 8 },
  label: { fontFamily: family.bold, fontSize: 12, letterSpacing: 1.2, color: palette.faint },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    backgroundColor: "rgba(255,255,255,0.04)",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  itemWords: { flex: 1, minWidth: 0 },
  itemLabel: { fontFamily: family.semibold, fontSize: 14, color: palette.foreground },
  itemUrl: { fontFamily: family.normal, fontSize: 11, color: palette.faint },
  trash: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  full: { fontFamily: family.normal, fontSize: 12, color: palette.faint },
  form: { gap: 8 },
  formRow: { flexDirection: "row", gap: 8 },
  input: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.05)",
    backgroundColor: "rgba(255,255,255,0.06)",
    paddingHorizontal: 12,
    fontFamily: family.normal,
    fontSize: 14,
    color: palette.foreground,
  },
  urlInput: { flex: 1, minWidth: 0 },
  add: { height: 44, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 12, paddingHorizontal: 16 },
  addText: { fontFamily: family.bold, fontSize: 14 },
  dim: { opacity: 0.5 },
  error: {
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "rgba(255,69,69,0.1)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: family.normal,
    fontSize: 12,
    color: palette.danger,
  },
  strip: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stripText: { color: palette.foreground, fontFamily: family.semibold, fontSize: 12 },
  stripAction: { fontFamily: family.bold, fontSize: 12 },
});
