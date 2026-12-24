import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState, BackHandler, Keyboard, Modal, StyleSheet, Text, View } from "react-native";
import { Lock } from "lucide-react-native";
import { family, palette, type } from "@/theme";
import { PinPad } from "@/vault/PinPad";
import { appLock } from "./session";

/**
 * The web's AppLockGate, over the whole app. Mounted once, in the root layout.
 *
 * A Modal rather than a view on top: sheets here are Modals, and one left
 * open when the app went away would otherwise sit above the lock. Back
 * leaves the app, since there is nowhere behind this to go back to.
 */
export function AppLockGate() {
  const armed = useSyncExternalStore(appLock.subscribe, appLock.armed, appLock.armed);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    let stop: (() => void) | null = null;
    void import("@/supabase").then(({ supabase }) => {
      if (gone) return;
      const watch = supabase.auth.onAuthStateChange((_event, session) => {
        // After the callback returns: supabase-js holds its lock during it.
        setTimeout(() => void appLock.signedIn(session?.user.id ?? null), 0);
      });
      stop = () => watch.data.subscription.unsubscribe();
    });
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") appLock.back();
      else if (state === "background") appLock.away();
    });
    return () => {
      gone = true;
      stop?.();
      app.remove();
    };
  }, []);

  useEffect(() => {
    if (armed) Keyboard.dismiss();
  }, [armed]);

  if (!armed) return null;
  return (
    <Modal visible statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={() => BackHandler.exitApp()}>
      <View style={styles.page}>
        <View style={styles.icon}>
          <Lock size={24} color={palette.accent} />
        </View>
        <View style={styles.words}>
          <Text accessibilityRole="header" style={styles.title}>
            Hypefy is locked
          </Text>
          <Text style={styles.sub}>Enter your PIN to carry on.</Text>
        </View>
        <PinPad
          length={null}
          error={error}
          onSubmit={async (pin) => {
            setError(null);
            const problem = await appLock.open(pin);
            setError(problem);
            return problem === null;
          }}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", gap: 24, paddingHorizontal: 32, backgroundColor: palette.background },
  icon: { width: 56, height: 56, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: palette.surface },
  words: { alignItems: "center" },
  title: { color: palette.foreground, fontFamily: family.bold, fontSize: 18 },
  sub: { marginTop: 4, color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
});
