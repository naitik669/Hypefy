import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SvgXml } from "react-native-svg";
import * as Clipboard from "expo-clipboard";
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  LogOut,
  RefreshCw,
  Share2,
  ShieldCheck,
  ShieldOff,
  type LucideIcon,
} from "lucide-react-native";
import { supabase } from "@/supabase";
import { siteOrigin } from "@/site";
import { SettingsHeader } from "@/settings/Header";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import {
  confirmIdentity,
  sendIdentityCode,
  stepUpFor,
  type DeleteAuth,
  type StepUp,
} from "@/settings/delete";
import {
  codesButton,
  codesLine,
  codesText,
  confirmEnrol,
  generateCodes,
  loadTwoFactor,
  recoveryReady,
  signOutOthers,
  startEnrol,
  turnOff,
  type SecurityAuth,
  type SecurityDb,
} from "@hypefy/core/two-factor";
import { base, palette, type, family } from "@/theme";
import { authenticatorQrSvg } from "@hypefy/core/authenticator-qr";

/**
 * Settings → Security — the website's /settings/security: two-factor,
 * recovery codes, and "Sign out everywhere else", in the web's order and
 * words. The deciding is in src/settings/security.ts.
 *
 * Forced by the platform, and so different here:
 *  - **Whether recovery works is asked of the site** (GET /api/mfa/recover).
 *    The web reads the service-role key in its own server render; the phone
 *    has none. Anything but a clear yes refuses enrolment, as the web does.
 *  - **"Confirm it's you" is a step inside the card**, not a modal — the
 *    reason is in src/settings/DeleteAccount.tsx. It is always asked fresh
 *    before turning two-factor off, the web's `maxAge: 0`.
 *  - **Download becomes Share**: the phone has no downloads folder to drop a
 *    .txt in; the share sheet saves the same text to Files, Drive or Notes.
 *  - **Confirmations are the system's dialog** (Alert) with the web's
 *    ConfirmDialog words, and answers are a strip at the foot: no app-wide
 *    toast or ConfirmDialog on the phone.
 *  - **The "I've saved these" tick is a pressable row**; RN has no checkbox.
 */
const auth = supabase.auth as unknown as SecurityAuth;
const stepAuth = supabase.auth as unknown as DeleteAuth;
const db = supabase as unknown as SecurityDb;

type Stage =
  | { kind: "loading" }
  | { kind: "off" }
  | { kind: "enrolling"; factorId: string; qr: string; secret: string }
  | { kind: "on"; factorId: string };

export default function SecuritySettings() {
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<Stage>({ kind: "loading" });
  const [recovery, setRecovery] = useState<boolean | null | "asking">("asking");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [mustSaveCodes, setMustSaveCodes] = useState(false);
  const [code, setCode] = useState("");
  const [misses, setMisses] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [step, setStep] = useState<StepUp | null>(null);
  const [stepValue, setStepValue] = useState("");
  const [stepError, setStepError] = useState<string | null>(null);
  const [stepNote, setStepNote] = useState<string | null>(null);
  const [notice, say] = useNotice();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [ready, tf] = await Promise.all([
        recoveryReady((url) => fetch(url), siteOrigin()),
        loadTwoFactor(auth, db).catch(() => ({ stage: "off" as const })),
      ]);
      if (cancelled) return;
      setRecovery(ready);
      if (tf.stage === "on") {
        setStage({ kind: "on", factorId: tf.factorId });
        setRemaining(tf.remaining);
      } else {
        setStage({ kind: "off" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const begin = async () => {
    setBusy(true);
    setError(null);
    setMisses(0);
    const got = await startEnrol(auth).catch(() => ({ ok: false as const, error: "Couldn't start setup. Try again." }));
    setBusy(false);
    if (!got.ok) {
      setError(got.error);
      return;
    }
    setCode("");
    setStage({ kind: "enrolling", factorId: got.factorId, qr: got.qr, secret: got.secret });
  };

  const verify = async () => {
    if (stage.kind !== "enrolling" || code.length < 6 || busy) return;
    setBusy(true);
    setError(null);
    const problem = await confirmEnrol(auth, db, stage.factorId, code, misses);
    setBusy(false);
    if (problem) {
      setMisses((n) => n + 1);
      setError(problem);
      return;
    }
    setStage({ kind: "on", factorId: stage.factorId });
    setRemaining(0);
    setMustSaveCodes(true);
    setCode("");
    say("Two-factor is on", "success");
  };

  const askOff = () =>
    Alert.alert(
      "Turn off two-factor?",
      "Your password alone will be enough to sign in again, and your recovery codes stop working.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Turn off", style: "destructive", onPress: () => void openStepUp() },
      ],
    );

  const openStepUp = async () => {
    setStepError(null);
    setStepNote(null);
    setStepValue("");
    try {
      const next = await stepUpFor(stepAuth);
      setStep(next);
      if (next.mode === "email_code") {
        const problem = await sendIdentityCode(stepAuth, next.email);
        if (problem) setStepError(problem);
        else setStepNote(`We sent a code to ${next.email}.`);
      }
    } catch {
      say("Couldn't reach Hypefy. Check your connection and try again.", "error");
    }
  };

  const finishOff = async () => {
    if (!step || stage.kind !== "on" || busy) return;
    setBusy(true);
    const problem = await confirmIdentity(stepAuth, step, stepValue);
    if (problem) {
      setBusy(false);
      setStepError(problem);
      setStepValue("");
      return;
    }
    const ok = await turnOff(auth, db, stage.factorId);
    setBusy(false);
    setStep(null);
    if (!ok) {
      say("Couldn't turn it off — try again", "error");
      return;
    }
    setRemaining(null);
    setStage({ kind: "off" });
    say("Two-factor is off", "plain");
  };

  const on = stage.kind === "on";

  return (
    <KeyboardAvoidingView style={base.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <SettingsHeader title="Security" />
      {stage.kind === "loading" || recovery === "asking" ? (
        <View style={styles.body}>
          <View style={[styles.card, styles.row]}>
            <ActivityIndicator size="small" color={palette.muted} />
            <Text style={styles.muted}>Checking…</Text>
          </View>
        </View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}
        >
          {recovery !== true && stage.kind === "off" ? (
            <View style={[styles.card, styles.top]}>
              <View style={styles.warnIcon}>
                <AlertTriangle size={18} color={palette.faint} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.title}>Two-factor isn&apos;t available</Text>
                <Text style={styles.sub}>
                  {recovery === null
                    ? "Couldn't reach Hypefy to check that account recovery works. Try again in a moment."
                    : "This deployment can't perform account recovery, so turning two-factor on would risk locking you out for good."}
                </Text>
              </View>
            </View>
          ) : (
            <View style={[styles.card, styles.top]}>
              <Tile icon={on ? ShieldCheck : ShieldOff} lit={on} />
              <View style={styles.flex}>
                <View style={styles.titleRow}>
                  <Text style={styles.title}>Two-factor authentication</Text>
                  {on ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>ON</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.sub}>
                  {on
                    ? "Signing in needs a code from your authenticator app as well as your password."
                    : "A code from an authenticator app on top of your password, so a stolen password isn't enough on its own."}
                </Text>
                {stage.kind === "off" ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void begin()}
                    style={[styles.small, styles.lime, busy && styles.dim]}
                  >
                    <Text style={styles.limeText}>{busy ? "Setting up…" : "Turn on"}</Text>
                  </Pressable>
                ) : null}
                {on && !step ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={askOff}
                    style={[styles.small, styles.outline, busy && styles.dim]}
                  >
                    <Text style={styles.outlineText}>Turn off</Text>
                  </Pressable>
                ) : null}
                {stage.kind === "off" && error ? <Text style={styles.error}>{error}</Text> : null}
              </View>
            </View>
          )}

          {on && step ? (
            <View style={styles.card}>
              <View style={styles.titleRow}>
                <ShieldCheck size={18} color={palette.accent} />
                <Text style={styles.title}>Confirm it&apos;s you</Text>
              </View>
              <Text style={styles.sub}>
                {step.mode === "totp"
                  ? "Enter the current code from your authenticator app."
                  : step.mode === "email_code"
                    ? "Enter the code we emailed you."
                    : "Enter your password to continue."}
              </Text>
              {stepNote ? <Text style={styles.sub}>{stepNote}</Text> : null}
              <TextInput
                accessibilityLabel={step.mode === "password" ? "Password" : "Code"}
                value={stepValue}
                onChangeText={(v) => setStepValue(step.mode === "password" ? v : v.replace(/\D/g, ""))}
                placeholder={step.mode === "password" ? "Your password" : "000000"}
                placeholderTextColor={palette.faint}
                secureTextEntry={step.mode === "password"}
                keyboardType={step.mode === "password" ? "default" : "number-pad"}
                autoComplete={step.mode === "password" ? "current-password" : "one-time-code"}
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus
                onSubmitEditing={() => void finishOff()}
                style={[styles.input, step.mode !== "password" && styles.codeInput]}
              />
              {stepError ? <Text style={styles.error}>{stepError}</Text> : null}
              <View style={styles.pair}>
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => setStep(null)} style={[styles.half, styles.outline]}>
                  <Text style={styles.outlineBig}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void finishOff()}
                  style={[styles.half, styles.lime, busy && styles.dim]}
                >
                  <Text style={styles.limeBig}>{busy ? "Checking…" : "Confirm"}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {stage.kind === "enrolling" ? (
            <View style={styles.card}>
              <View>
                <Text style={styles.titleBold}>Scan this</Text>
                <Text style={styles.sub}>
                  Open your authenticator app — Google Authenticator, 1Password, Authy, whichever you use — and
                  scan the square.
                </Text>
              </View>
              {/* White plate, as on the web: an inverted QR fails on many cameras. */}
              <View style={styles.plate}>
                <SvgXml xml={authenticatorQrSvg(stage.qr)} width={168} height={168} />
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void Clipboard.setStringAsync(stage.secret).then(() => {
                    setCopiedSecret(true);
                    setTimeout(() => setCopiedSecret(false), 2000);
                  });
                }}
                style={[styles.wide, styles.surfaceBtn, styles.slim]}
              >
                {copiedSecret ? <Check size={13} color={palette.muted} /> : <Copy size={13} color={palette.muted} />}
                <Text style={styles.keyText}>{copiedSecret ? "Key copied" : "Can't scan? Copy the setup key"}</Text>
              </Pressable>
              <View>
                <Text style={styles.label}>Then enter the 6-digit code it shows</Text>
                <TextInput
                  accessibilityLabel="Then enter the 6-digit code it shows"
                  value={code}
                  onChangeText={(v) => setCode(v.replace(/\D/g, ""))}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  placeholderTextColor={palette.faint}
                  onSubmitEditing={() => void verify()}
                  style={[styles.input, styles.codeInput, styles.codeBig]}
                />
              </View>
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <Text style={styles.fine}>Turning this on signs you out on your other devices.</Text>
              <View style={styles.pair}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setStage({ kind: "off" });
                    setError(null);
                  }}
                  style={[styles.half, styles.outline]}
                >
                  <Text style={styles.outlineBig}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy || code.length < 6}
                  onPress={() => void verify()}
                  style={[styles.half, styles.lime, (busy || code.length < 6) && styles.faded]}
                >
                  <Text style={styles.limeBig}>{busy ? "Checking…" : "Confirm"}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {on ? (
            <View style={styles.stack}>
              {remaining === 0 && !mustSaveCodes ? (
                <View style={styles.alarm}>
                  <AlertTriangle size={16} color={palette.danger} />
                  <Text style={[styles.alarmText, styles.flex]}>
                    <Text style={styles.bold}>No recovery codes.</Text> If you lose your authenticator you will not be
                    able to get back in. Generate a set now.
                  </Text>
                </View>
              ) : null}
              <RecoveryCodes
                remaining={remaining}
                onRemaining={setRemaining}
                onAcknowledged={() => setMustSaveCodes(false)}
                say={say}
              />
            </View>
          ) : null}

          <SessionsCard say={say} />
        </ScrollView>
      )}
      <NoticeStrip text={notice} bottom={insets.bottom + 24} />
    </KeyboardAvoidingView>
  );
}

function Tile({ icon: Icon, lit = false }: { icon: LucideIcon; lit?: boolean }) {
  return (
    <View style={[styles.tile, lit && styles.tileLit]}>
      <Icon size={18} color={lit ? palette.accent : palette.foreground} />
    </View>
  );
}

type Say = (text: string, kind?: "success" | "error" | "plain") => void;

function RecoveryCodes({
  remaining,
  onRemaining,
  onAcknowledged,
  say,
}: {
  remaining: number | null;
  onRemaining: (n: number) => void;
  onAcknowledged: () => void;
  say: Say;
}) {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const generate = async () => {
    setBusy(true);
    const list = await generateCodes(db).catch(() => null);
    setBusy(false);
    if (!list) {
      say("Couldn't make new codes, try again", "error");
      return;
    }
    setCodes(list);
    setSaved(false);
    onRemaining(list.length);
  };

  if (codes) {
    return (
      <View style={[styles.card, styles.fresh]}>
        <View>
          <Text style={styles.titleBold}>Save these now</Text>
          <Text style={styles.sub}>
            Each code works once, and this is the only time they are shown. Keep them somewhere you can reach{" "}
            <Text style={styles.italic}>without</Text> your phone.
          </Text>
        </View>
        <View style={styles.codeGrid}>
          {codes.map((c) => (
            <Text key={c} selectable style={styles.codeCell}>
              {c}
            </Text>
          ))}
        </View>
        <View style={styles.pair}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              Clipboard.setStringAsync(codes.join("\n")).then(
                () => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                },
                () => say("Couldn't copy — write them down instead", "error"),
              );
            }}
            style={[styles.half, styles.surfaceBtn, styles.slim]}
          >
            {copied ? <Check size={14} color={palette.foreground} /> : <Copy size={14} color={palette.foreground} />}
            <Text style={styles.btnText}>{copied ? "Copied" : "Copy"}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => void Share.share({ message: codesText(codes), title: "hypefy-recovery-codes.txt" })}
            style={[styles.half, styles.surfaceBtn, styles.slim]}
          >
            <Share2 size={14} color={palette.foreground} />
            <Text style={styles.btnText}>Save</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: saved }}
          onPress={() => setSaved((v) => !v)}
          style={styles.tickRow}
        >
          <View style={[styles.tick, saved && styles.tickOn]}>
            {saved ? <Check size={12} color={palette.accentInk} strokeWidth={3} /> : null}
          </View>
          <Text style={styles.tickText}>I&apos;ve saved these somewhere safe</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!saved}
          onPress={() => {
            setCodes(null);
            onAcknowledged();
          }}
          style={[styles.wide, styles.lime, !saved && styles.faded]}
        >
          <Text style={styles.limeBig}>Done</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Tile icon={KeyRound} />
        <View style={styles.flex}>
          <Text style={styles.title}>Recovery codes</Text>
          <Text style={styles.sub}>{codesLine(remaining)}</Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void generate()}
        style={[styles.wide, styles.surfaceBtn, busy && styles.dim]}
      >
        <RefreshCw size={14} color={palette.foreground} />
        <Text style={styles.btnText}>{codesButton(remaining, busy)}</Text>
      </Pressable>
      {remaining !== null && remaining > 0 ? (
        <Text style={styles.fine}>Generating replaces the whole set — the codes you have now stop working.</Text>
      ) : null}
    </View>
  );
}

function SessionsCard({ say }: { say: Say }) {
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    const ok = await signOutOthers(auth, db).catch(() => false);
    setBusy(false);
    if (ok) say("Signed out everywhere else", "success");
    else say("Couldn't sign out the other devices", "error");
  };

  const ask = () =>
    Alert.alert(
      "Sign out everywhere else?",
      // The web's second sentence ("Your saved accounts on this device are
      // cleared too…") is about its account switcher; the phone holds one
      // session and has none, so saying it here would be untrue.
      "Every other device will need to sign in again.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out others", style: "destructive", onPress: () => void run() },
      ],
    );

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Tile icon={LogOut} />
        <View style={styles.flex}>
          <Text style={styles.title}>Sign out everywhere else</Text>
          <Text style={styles.sub}>
            Ends every other session — old phones, shared computers, anything you can&apos;t reach. This device stays
            signed in.
          </Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={ask}
        style={[styles.wide, styles.surfaceBtn, busy && styles.dim]}
      >
        {busy ? <ActivityIndicator size="small" color={palette.foreground} /> : null}
        <Text style={styles.btnText}>{busy ? "Signing out…" : "Sign out other devices"}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 16, gap: 16 },
  stack: { gap: 12 },
  card: {
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    padding: 16,
  },
  fresh: { borderColor: "rgba(163,230,53,0.4)", backgroundColor: "rgba(163,230,53,0.06)" },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  top: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  tile: {
    marginTop: 2,
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surface,
  },
  tileLit: { backgroundColor: "rgba(163,230,53,0.15)" },
  warnIcon: { marginTop: 2 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  titleBold: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  sub: { marginTop: 2, color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
  muted: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  badge: { borderRadius: 999, backgroundColor: "rgba(163,230,53,0.15)", paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { color: palette.accent, fontFamily: family.black, fontSize: 10, letterSpacing: 0.5 },
  small: { marginTop: 12, alignSelf: "flex-start", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 8 },
  lime: { backgroundColor: palette.accent },
  limeText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.xs },
  limeBig: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  outline: { borderWidth: 1, borderColor: palette.border },
  outlineText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.xs },
  outlineBig: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  dim: { opacity: 0.5 },
  faded: { opacity: 0.4 },
  error: { marginTop: 4, color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  plate: { alignSelf: "center", borderRadius: 12, backgroundColor: "#ffffff", padding: 12 },
  wide: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    paddingVertical: 10,
  },
  slim: { paddingVertical: 8 },
  surfaceBtn: { borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  keyText: { color: palette.muted, fontFamily: family.semibold, fontSize: 11 },
  btnText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.xs },
  label: { color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },
  input: {
    marginTop: 6,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  codeInput: { textAlign: "center", fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace", letterSpacing: 5 },
  codeBig: { paddingVertical: 12, fontSize: type.lg },
  fine: { color: palette.faint, fontFamily: family.normal, fontSize: 11, lineHeight: 15 },
  pair: { flexDirection: "row", gap: 8 },
  half: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    paddingVertical: 10,
  },
  alarm: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,69,69,0.4)",
    backgroundColor: "rgba(255,69,69,0.07)",
    padding: 14,
  },
  alarmText: { color: palette.foreground, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
  bold: { fontFamily: family.bold },
  italic: { fontStyle: "italic" },
  codeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 6,
    borderRadius: 12,
    backgroundColor: "rgba(10,10,10,0.6)",
    padding: 12,
  },
  codeCell: {
    width: "50%",
    color: palette.foreground,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: 13,
  },
  tickRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  tick: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  tickOn: { backgroundColor: palette.accent, borderColor: palette.accent },
  tickText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.xs },
});
