import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Trash2 } from "lucide-react-native";
import { confirmWord, isArmed } from "@hypefy/core/account-delete";
import { Field } from "@/auth/flow/Field";
import { supabase } from "@/supabase";
import { siteOrigin } from "@/site";
import { deleteMyAccount, type DeleteAuth } from "@/settings/delete";
import { useStepUp } from "@/settings/StepUp";
import { palette, type, family, radius } from "@/theme";

/**
 * Danger zone: permanent account deletion, inside the app.
 *
 * Google Play requires that an app which creates accounts lets them be
 * deleted from inside it. This is the website's Danger zone
 * (src/components/settings/DeleteAccount.tsx) with the same copy, the same
 * word to type, the same "Confirm it's you" step and the same route.
 *
 * "Confirm it's you" is a step in this card, not a dialog: StepUp.tsx says why.
 */
const auth: DeleteAuth = supabase.auth;

export function DeleteAccount({ username }: { username: string | null }) {
  const word = confirmWord(username);
  const { ask, stepUp } = useStepUp({ backup: true });
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const armed = isArmed(typed, username);

  const reset = () => {
    setOpen(false);
    setTyped("");
    setError(null);
  };

  // Typing the username guards against a mis-tap; ask() guards against
  // someone else holding an unlocked phone.
  const destroy = async () => {
    if (!armed || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!(await ask())) return;
      const result = await deleteMyAccount({
        auth,
        site: siteOrigin(),
        transport: (url, init) => fetch(url, init),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.replace("/onboarding");
    } catch {
      setError("Deletion failed. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.zone}>
      <Text style={styles.kicker}>Danger zone</Text>

      {!open ? (
        <>
          <Text style={styles.note}>
            Permanently delete your account, posts, Shots, messages, and followers. This cannot be
            undone.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete account"
            onPress={() => setOpen(true)}
            style={({ pressed }) => [styles.open, pressed && styles.pressed]}
          >
            <Trash2 size={15} color={palette.danger} />
            <Text style={styles.openText}>Delete account</Text>
          </Pressable>
        </>
      ) : stepUp ? (
        <View style={styles.step}>{stepUp}</View>
      ) : (
        <View style={styles.stack}>
          <Text style={styles.note}>
            Type <Text style={styles.word}>{word}</Text> to confirm. Everything is wiped, no
            recovery.
          </Text>
          <Field label={`Type ${word}`} value={typed} onChange={setTyped} autoComplete="off" />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.buttons}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              onPress={reset}
              style={styles.cancel}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete forever"
              accessibilityState={{ disabled: !armed || busy, busy }}
              disabled={!armed || busy}
              onPress={() => void destroy()}
              style={[styles.destroy, (!armed || busy) && styles.dim]}
            >
              {busy ? (
                <ActivityIndicator color={palette.foreground} />
              ) : (
                <Text style={styles.destroyText}>Delete forever</Text>
              )}
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  zone: {
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: "rgba(255,69,69,0.3)",
    backgroundColor: "rgba(255,69,69,0.04)",
    padding: 16,
  },
  kicker: {
    color: palette.danger,
    fontFamily: family.semibold,
    fontSize: type.xs,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  note: { marginTop: 8, color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  word: { color: palette.foreground, fontFamily: family.bold },
  open: {
    marginTop: 12,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,69,69,0.4)",
  },
  openText: { color: palette.danger, fontFamily: family.bold, fontSize: type.sm },
  pressed: { backgroundColor: "rgba(255,69,69,0.1)" },
  step: { marginTop: 12 },
  stack: { marginTop: 4, gap: 8 },
  error: { color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  buttons: { flexDirection: "row", gap: 8 },
  cancel: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
  },
  cancelText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  destroy: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: palette.danger,
  },
  dim: { opacity: 0.4 },
  destroyText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
});
