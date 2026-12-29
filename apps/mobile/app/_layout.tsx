import { useEffect, useState } from "react";
import { Stack, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppState, Platform, View } from "react-native";
import * as Updates from "expo-updates";
import * as SplashScreen from "expo-splash-screen";
import { createDeviceSeen } from "@/auth/device-seen";
import { usePushTaps } from "@/notifications/taps";
import { startReporting } from "@/report";
import { createLiveUpdates } from "@/updates/live";
import { siteOrigin } from "@/site";
import { palette, base } from "@/theme";
import { VaultAutoLock } from "@/vault/VaultAutoLock";
import { AppLockGate } from "@/applock/AppLockGate";
import { PeekHost } from "@/feed/PeekHost";
import { AboveHost } from "@/nav/Above";
import { ToastHost } from "@/ui/ToastHost";

/**
 * The root of the native app.
 *
 * Deliberately thin. What belongs here is what every screen needs before it
 * can draw: the safe-area provider, the status bar's colour, and holding the
 * splash screen until the fonts are in — a screen that renders text in the
 * system face and then swaps to Jakarta reflows every line, which is worse
 * than waiting a beat.
 *
 * NOT here: the Supabase client, which is a module and needs no provider,
 * and nothing resembling the web's shell. The web's (app)/layout.tsx carries
 * nine providers because it is one document that never unmounts; a native
 * app has a navigator, and putting the same nine here would be porting the
 * web's structure rather than building the app's.
 */

// Held until the fonts are ready. Failing to prevent auto-hide is not worth
// crashing over — the worst case is a frame of unstyled text.
void SplashScreen.preventAutoHideAsync().catch(() => {});

/*
 * Reporting starts at MODULE scope, before any component renders.
 *
 * An error thrown while this file is still evaluating — a bad import, a
 * module that throws at load, the font loader failing in a way the catch
 * below does not cover — happens before any effect runs. Starting the
 * reporter in a useEffect would miss exactly the crashes that are hardest
 * to diagnose, because they leave nothing on screen to describe.
 *
 * Nothing tears this down: the root layout lives as long as the process,
 * and a reporter that stopped when it unmounted would stop at the moment
 * something had gone wrong enough to unmount it.
 */
startReporting({ site: siteOrigin() });

/*
 * Published updates applied while the app is in use, not two cold starts
 * later (updates/live.ts says when it reloads and why). Not in development,
 * where Metro serves the code and expo-updates is off.
 */
const live = createLiveUpdates(Updates);
function useLiveUpdates() {
  useEffect(() => {
    if (__DEV__) return;
    void live.onWake();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void live.onWake();
      else if (state === "background") void live.onSleep();
    });
    return () => sub.remove();
  }, []);
}

/**
 * The database wants a code this phone did not know was owed, or has suspended
 * the account since launch. See auth/second-factor-owed.ts.
 *
 * @/supabase is imported here and not at the top because it throws when its
 * settings are missing, and that must reach the reporter above rather than
 * stop this file from loading.
 */
function useSecondFactorOwed() {
  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    void import("@/supabase").then(({ secondFactorOwed, supabase }) => {
      if (gone) return;
      stop = secondFactorOwed.listen(async () => {
        // Fresh factors, or no session if it was signed out elsewhere. The
        // launch router then sends them to the code screen, to sign in, or to
        // the suspended screen.
        await supabase.auth.refreshSession();
        router.replace("/");
      });
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
}

/** What you hyped, saved, rehyped and followed is one account's (feed/marks): signing out or switching empties it. */
function useMarksOwner() {
  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    // Imported here for the reason given above.
    void Promise.all([import("@/supabase"), import("@/feed/marks")]).then(([{ supabase }, marks]) => {
      if (!gone) stop = marks.followOwner(supabase.auth);
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
}

/** Tells the database which device this is. See auth/device-seen.ts. */
function useDeviceSeen() {
  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    // Imported here for the reason given above. push.ts pulls in
    // expo-notifications, which must not stop this file from loading either.
    void Promise.all([import("@/supabase"), import("@/notifications/push")]).then(([{ supabase }, push]) => {
      if (gone) return;
      const seen = createDeviceSeen({
        label: `Hypefy on ${Platform.OS === "ios" ? "iOS" : "Android"}`,
        rpc: (fn, args) => supabase.rpc(fn as never, args as never),
        tagPush: () => push.tagPush(supabase as never),
      });
      const auth = supabase.auth.onAuthStateChange((_event, session) => {
        // After the callback returns: supabase-js holds its lock during it,
        // and the request inside needs that lock.
        setTimeout(() => void seen(session), 0);
      });
      const app = AppState.addEventListener("change", (state) => {
        if (state === "active") void supabase.auth.getSession().then((got) => seen(got.data.session));
      });
      stop = () => {
        auth.data.subscription.unsubscribe();
        app.remove();
      };
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
}

/** Chat drafts: cleared at sign-out and when a chat is locked, saved when the app is left. See messages/drafts.ts. */
function useDraftRules() {
  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    // Imported here for the reason given above.
    void Promise.all([import("@/supabase"), import("@/messages/drafts"), import("@/messages/saved-drafts"), import("@/vault/level-news")]).then(
      ([{ supabase }, { keepDraftRules }, { drafts }, { onLevels }]) => {
        if (gone) return;
        const rules = keepDraftRules(supabase.auth, onLevels, drafts);
        const app = AppState.addEventListener("change", (state) => {
          if (state === "background") void drafts.flush();
        });
        stop = () => {
          rules();
          app.remove();
        };
      },
    );
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
}

/** The one channel behind the inbox and the unread badge. See messages/stream.ts. */
function useChatStream() {
  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    // Imported here for the reason given above.
    void Promise.all([import("@/supabase"), import("@/messages/stream")]).then(([{ supabase }, { chatStream, keepChatStream }]) => {
      if (gone) return;
      const onWake = (fn: () => void) => {
        const app = AppState.addEventListener("change", (state) => {
          if (state === "active") fn();
        });
        return () => app.remove();
      };
      stop = keepChatStream(supabase as never, onWake, chatStream);
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  // A tapped notification has to reach a screen, and the tap that LAUNCHED
  // the app happened before any screen existed. See notifications/taps.ts.
  usePushTaps();
  useLiveUpdates();
  useSecondFactorOwed();
  useDeviceSeen();
  useDraftRules();
  useChatStream();
  useMarksOwner();

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        // Loaded dynamically so a missing font file is a caught error rather
        // than a module that fails to evaluate and takes the app with it.
        // The five .ttf files are not in the repo yet — see assets/fonts.
        const { loadAsync } = await import("expo-font");
        const { fontAssets } = await import("@/fonts");
        await loadAsync(fontAssets);
      } catch {
        // No fonts: the app runs in the system face. A worse-looking app is
        // a far better outcome than one that will not start, and this is
        // the state until the Jakarta files are added.
      } finally {
        if (!cancelled) setReady(true);
        await SplashScreen.hideAsync().catch(() => {});
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // A plain ground rather than a spinner: the splash is still up, and this
  // is what shows for the frame between it hiding and the first screen.
  if (!ready) return <View style={base.screen} />;

  return (
    <SafeAreaProvider>
      {/* The app is dark-only, as the web is. */}
      <StatusBar style="light" />
      <VaultAutoLock />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.background },
          animation: "slide_from_right",
        }}
      />
      <AboveHost />
      <ToastHost />
      <PeekHost />
      <AppLockGate />
    </SafeAreaProvider>
  );
}
