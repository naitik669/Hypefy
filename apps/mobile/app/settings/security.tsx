import { useCallback, useEffect, useState, type ReactNode } from "react";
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
  Download,
  KeyRound,
  Laptop,
  Mail,
  ShieldCheck,
  Smartphone,
  type LucideIcon,
} from "lucide-react-native";
import { router } from "expo-router";
import { stillIn, stopEmailStep, turnOffWords } from "@hypefy/core/email-step";
import { supabase } from "@/supabase";
import { siteOrigin } from "@/site";
import { SettingsHeader } from "@/settings/Header";
import { NoticeStrip, SwitchTrack } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { useStepUp } from "@/settings/StepUp";
import { EmailStepSetup } from "@/settings/EmailStepSetup";
import {
  codesLine,
  codesText,
  confirmEnrol,
  generateCodes,
  loadTwoFactor,
  recoveryReady,
  startEnrol,
  turnOff,
  turnOffCodes,
  type SecurityAuth,
  type SecurityDb,
  type TwoFactor,
} from "@hypefy/core/two-factor";
import { authenticatorQrSvg } from "@hypefy/core/authenticator-qr";
import {
  DEVICES_SHOWN,
  endDevice,
  endDeviceWords,
  loadDevices,
  signOutOthers,
  type Device,
} from "@hypefy/core/devices";
import { tagPush, type Updatable } from "@/notifications/push";
import { base, palette, type, family } from "@/theme";

/**
 * Settings → Security — the website's /settings/security: two-step
 * verification as a list of switches that open their steps in place
 * (src/components/settings/TwoStepSwitches.tsx), then the devices you are
 * signed in on (SessionsCard.tsx). The deciding is @hypefy/core/two-factor and
 * @hypefy/core/devices, shared with the web.
 *
 * Forced by the platform, and so different here:
 *  - **Whether recovery works is asked of the site** (GET /api/mfa/recover).
 *    The web reads the service-role key in its own server render; the phone
 *    has none. Anything but a clear yes refuses enrolment, as the web does.
 *  - **"Confirm it's you" is a step inside the card**, not a modal, and is
 *    always asked fresh — the reasons are in src/settings/StepUp.tsx.
 *  - **Download opens the share sheet**: the phone has no downloads folder to
 *    drop a .txt in; the sheet saves the same text to Files, Drive or Notes.
 *  - **Confirmations are the system's dialog** (Alert) with the web's
 *    ConfirmDialog words, and answers are a strip at the foot: no app-wide
 *    toast or ConfirmDialog on the phone.
 */
const auth = supabase.auth as unknown as SecurityAuth;
const db = supabase as unknown as SecurityDb;

type Setup = { factorId: string; qr: string; secret: string };
type Asking = "email" | "authenticator" | "codes" | null;

export default function SecuritySettings() {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<TwoFactor | { stage: "loading" }>({ stage: "loading" });
  const [recovery, setRecovery] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [emailSetup, setEmailSetup] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [misses, setMisses] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Which row "Confirm it's you" is open under. */
  const [asking, setAsking] = useState<Asking>(null);
  const { ask, stepUp } = useStepUp({ backup: true });
  const [notice, say] = useNotice();

  const load = useCallback(
    () =>
      Promise.all([
        recoveryReady((url) => fetch(url), siteOrigin()),
        loadTwoFactor(auth, db).catch(() => ({ stage: "failed" }) as const),
      ]),
    [],
  );

  useEffect(() => {
    let live = true;
    void load().then(([ready, next]) => {
      if (!live) return;
      setRecovery(ready);
      setState(next);
    });
    return () => {
      live = false;
    };
  }, [load]);

  const retry = () => {
    setState({ stage: "loading" });
    void load().then(([ready, next]) => {
      setRecovery(ready);
      setState(next);
    });
  };

  const on = state.stage === "on";
  const remaining = on ? state.remaining : null;
  const factorId = on ? state.factorId : null;
  const email = on && state.email;

  const confirmed = async (row: Exclude<Asking, null>) => {
    setAsking(row);
    const ok = await ask();
    setAsking(null);
    return ok;
  };

  const closeSetup = () => {
    setSetup(null);
    setCode("");
    setError(null);
  };

  const begin = async () => {
    setBusy(true);
    setError(null);
    setMisses(0);
    const got = await startEnrol(auth).catch(() => ({ ok: false as const, error: "Couldn't start setup. Try again." }));
    setBusy(false);
    if (!got.ok) {
      say(got.error, "error");
      return;
    }
    setCode("");
    setSetup(got);
  };

  const finish = async () => {
    if (!setup || code.length < 6 || busy) return;
    setBusy(true);
    setError(null);
    const problem = await confirmEnrol(auth, db, setup.factorId, code, misses, email).catch(
      () => "Couldn't reach Hypefy. Check your connection and try again.",
    );
    if (problem) {
      setBusy(false);
      setMisses((n) => n + 1);
      setError(problem);
      return;
    }
    setState({ stage: "on", factorId: setup.factorId, email, remaining: remaining ?? 0 });
    closeSetup();
    say("Two-step verification is on", "success");
    // Straight on to the backup codes: without them a lost phone is a lost
    // account, and this is the one moment everybody is looking. Codes saved
    // for the other step still work, and are left alone.
    if (!remaining) await makeCodes({ factorId: setup.factorId, email });
  };

  const emailDone = async () => {
    setEmailSetup(false);
    setState({ stage: "on", factorId, email: true, remaining: remaining ?? 0 });
    say("Two-step verification is on", "success");
    if (!remaining) await makeCodes({ factorId, email: true });
  };

  const makeCodes = async (steps: { factorId: string | null; email: boolean }) => {
    setBusy(true);
    const list = await generateCodes(db).catch(() => null);
    setBusy(false);
    if (!list) {
      say("Couldn't make backup codes, try again", "error");
      return;
    }
    setCodes(list);
    setState({ stage: "on", ...steps, remaining: list.length });
  };

  /** Codes get someone past the second step, so showing a set asks who is looking. */
  const askForCodes = async () => {
    if (!on || busy) return;
    if (await confirmed("codes")) await makeCodes({ factorId, email });
  };

  const disableEmail = async () => {
    if (!email || !(await confirmed("email"))) return;
    setBusy(true);
    const ok = await stopEmailStep(db).catch(() => false);
    setBusy(false);
    if (!ok) {
      say("Couldn't turn it off, try again", "error");
      return;
    }
    if (factorId) {
      setState({ stage: "on", factorId, email: false, remaining: remaining ?? 0 });
      say("Email codes are off", "plain");
    } else {
      setCodes(null);
      setState({ stage: "off" });
      say("Two-step verification is off", "plain");
    }
  };

  const disable = async () => {
    if (!factorId || !(await confirmed("authenticator"))) return;
    setBusy(true);
    const ok = await turnOff(auth, db, factorId, email).catch(() => false);
    setBusy(false);
    if (!ok) {
      say("Couldn't turn it off, try again", "error");
      return;
    }
    if (email) {
      const inside = await stillIn(supabase.auth, db).catch(() => false);
      if (!inside) {
        router.replace("/verify-2fa");
        return;
      }
      setState({ stage: "on", factorId: null, email, remaining: remaining ?? 0 });
      say("The authenticator app is off", "plain");
      return;
    }
    setCodes(null);
    setState({ stage: "off" });
    say("Two-step verification is off", "plain");
  };

  const disableCodes = async () => {
    if (!on || !(await confirmed("codes"))) return;
    setBusy(true);
    const ok = await turnOffCodes(db).catch(() => false);
    setBusy(false);
    if (!ok) {
      say("Couldn't turn them off, try again", "error");
      return;
    }
    setCodes(null);
    setState({ ...state, remaining: 0 });
    say("Backup codes are off", "plain");
  };

  const sure = (title: string, body: string, then: () => Promise<void>) =>
    Alert.alert(title, body, [
      { text: "Cancel", style: "cancel" },
      { text: "Turn off", style: "destructive", onPress: () => void then() },
    ]);

  return (
    <KeyboardAvoidingView style={base.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <SettingsHeader title="Security" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}
      >
        <View>
          <Text accessibilityRole="header" style={styles.heading}>
            Two-step verification
          </Text>
          <Text style={styles.intro}>Signing in asks for a code as well as your password.</Text>

          {state.stage === "loading" ? (
            <View style={[styles.card, styles.line]}>
              <ActivityIndicator size="small" color={palette.muted} />
              <Text style={styles.muted}>Checking…</Text>
            </View>
          ) : state.stage === "failed" ? (
            <View style={[styles.card, styles.line]}>
              <Text style={[styles.muted, styles.flex]}>Couldn&apos;t check your security settings.</Text>
              <Pressable accessibilityRole="button" onPress={retry} style={styles.retry}>
                <Text style={styles.plainText}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.card}>
              <Row icon={Smartphone} title="Phone number" sub="A code on WhatsApp" soon first />
              <Row
                icon={Mail}
                title="Email"
                sub={recovery !== true && !email ? "Not available right now" : "A code to your inbox"}
                checked={email || emailSetup}
                disabled={busy || !!asking || (!email && !emailSetup && recovery !== true)}
                onFlip={() =>
                  emailSetup
                    ? setEmailSetup(false)
                    : email
                      ? sure("Turn off email codes?", turnOffWords(factorId ? "authenticator" : null), disableEmail)
                      : setEmailSetup(true)
                }
              >
                {asking === "email" ? (
                  stepUp
                ) : emailSetup ? (
                  <EmailStepSetup
                    hasAuthenticator={!!factorId}
                    onCancel={() => setEmailSetup(false)}
                    onDone={() => void emailDone()}
                  />
                ) : null}
              </Row>

              <Row
                icon={ShieldCheck}
                title="Authenticator app"
                sub={recovery !== true && !factorId ? "Not available right now" : "A code from an app on your phone"}
                checked={!!factorId || !!setup}
                disabled={busy || !!asking || (!factorId && !setup && recovery !== true)}
                onFlip={() =>
                  setup
                    ? closeSetup()
                    : factorId
                      ? sure(
                          "Turn off the authenticator app?",
                          turnOffWords(email ? "email" : null),
                          disable,
                        )
                      : void begin()
                }
              >
                {asking === "authenticator" ? (
                  stepUp
                ) : setup ? (
                  <>
                    <Text style={styles.para}>
                      Scan this with Google Authenticator, 1Password or any authenticator app.
                    </Text>
                    {/* White plate, as on the web: an inverted QR fails on many cameras. */}
                    <View accessible accessibilityRole="image" accessibilityLabel="Two-step setup QR code" style={styles.plate}>
                      <SvgXml xml={authenticatorQrSvg(setup.qr)} width={168} height={168} />
                    </View>
                    <CopyKey secret={setup.secret} say={say} />
                    <Text style={styles.label}>Then type the 6 digits it shows</Text>
                    <TextInput
                      accessibilityLabel="Then type the 6 digits it shows"
                      value={code}
                      onChangeText={(v) => setCode(v.replace(/\D/g, ""))}
                      keyboardType="number-pad"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="000000"
                      placeholderTextColor={palette.faint}
                      onSubmitEditing={() => void finish()}
                      style={styles.code}
                    />
                    {error ? (
                      <Text accessibilityLiveRegion="polite" style={styles.error}>
                        {error}
                      </Text>
                    ) : null}
                    <Text style={styles.sub}>Turning this on signs you out on your other devices.</Text>
                    <View style={styles.pair}>
                      <Plain onPress={closeSetup}>Cancel</Plain>
                      <Lime onPress={() => void finish()} disabled={busy || code.length < 6}>
                        {busy ? "Checking…" : "Done"}
                      </Lime>
                    </View>
                  </>
                ) : null}
              </Row>

              <Row
                icon={KeyRound}
                title="Backup codes"
                sub={codes ? "Get in if you lose your phone" : codesLine(remaining, !!factorId)}
                warn={remaining === 0 && !codes && !busy}
                checked={!!remaining}
                disabled={busy || !!asking || !on}
                onFlip={() =>
                  remaining
                    ? sure(
                        "Turn off backup codes?",
                        "The codes you saved stop working. If you lose your phone, you won't be able to get back in.",
                        disableCodes,
                      )
                    : void askForCodes()
                }
              >
                {asking === "codes" ? (
                  stepUp
                ) : codes ? (
                  <>
                    <Text style={styles.para}>
                      Each code works once if you lose your phone. We only show them now, so keep them somewhere else.
                    </Text>
                    <View style={styles.codeGrid}>
                      {codes.map((c) => (
                        <Text key={c} selectable style={styles.codeCell}>
                          {c}
                        </Text>
                      ))}
                    </View>
                    <CodeButtons codes={codes} say={say} />
                    <View style={styles.pair}>
                      <Lime onPress={() => setCodes(null)}>I&apos;ve saved them</Lime>
                    </View>
                  </>
                ) : remaining ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void askForCodes()}
                    style={[styles.again, busy && styles.dim]}
                  >
                    <Text style={styles.againText}>Get new codes</Text>
                  </Pressable>
                ) : null}
              </Row>
            </View>
          )}
        </View>

        <View>
          <Text accessibilityRole="header" style={[styles.heading, styles.gap]}>
            Where you&apos;re signed in
          </Text>
          <SessionsCard say={say} />
        </View>
      </ScrollView>
      <NoticeStrip text={notice} bottom={insets.bottom + 24} />
    </KeyboardAvoidingView>
  );
}

type Say = (text: string, kind?: "success" | "error" | "plain") => void;

/** One way to sign in: what it is, its switch, and its steps underneath. */
function Row({
  icon: Icon,
  title,
  sub,
  first = false,
  soon = false,
  warn = false,
  checked = false,
  disabled = false,
  onFlip,
  children,
}: {
  icon: LucideIcon;
  title: string;
  sub: string;
  first?: boolean;
  /** Not built yet: says so in place of a switch, so there is nothing to press. */
  soon?: boolean;
  warn?: boolean;
  checked?: boolean;
  disabled?: boolean;
  onFlip?: () => void;
  children?: ReactNode;
}) {
  return (
    <View style={first ? null : styles.rule}>
      <View style={styles.row}>
        <View style={styles.tile}>
          <Icon size={18} color={palette.foreground} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>{title}</Text>
          <View style={styles.subRow}>
            {warn ? <AlertTriangle size={12} color={palette.danger} /> : null}
            <Text style={[styles.sub, styles.shrink, warn && styles.bad]}>{sub}</Text>
          </View>
        </View>
        {soon ? (
          <View style={styles.soon}>
            <Text style={styles.soonText}>Soon</Text>
          </View>
        ) : (
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel={title}
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={onFlip}
            style={[styles.flip, disabled && styles.dim]}
          >
            <SwitchTrack on={checked} />
          </Pressable>
        )}
      </View>
      {children ? <View style={styles.steps}>{children}</View> : null}
    </View>
  );
}

function Lime({ children, onPress, disabled = false }: { children: ReactNode; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled ? styles.limeOff : styles.lime]}
    >
      <Text style={disabled ? styles.limeOffText : styles.limeText}>{children}</Text>
    </Pressable>
  );
}

function Plain({ children, icon: Icon, onPress }: { children: ReactNode; icon?: LucideIcon; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.button, styles.plain]}>
      {Icon ? <Icon size={15} color={palette.foreground} /> : null}
      <Text style={styles.plainText}>{children}</Text>
    </Pressable>
  );
}

function useCopied(say: Say): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  return [
    copied,
    (text) =>
      void Clipboard.setStringAsync(text).then(
        () => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        },
        () => say("Couldn't copy, write it down instead", "error"),
      ),
  ];
}

function CopyKey({ secret, say }: { secret: string; say: Say }) {
  const [copied, copy] = useCopied(say);
  const Icon = copied ? Check : Copy;
  return (
    <Pressable accessibilityRole="button" onPress={() => copy(secret)} style={styles.key}>
      <Icon size={15} color={palette.foreground} />
      <Text style={styles.keyText}>{copied ? "Key copied" : "Can't scan? Copy the key"}</Text>
    </Pressable>
  );
}

function CodeButtons({ codes, say }: { codes: string[]; say: Say }) {
  const [copied, copy] = useCopied(say);
  return (
    <View style={styles.pair}>
      <Plain icon={copied ? Check : Copy} onPress={() => copy(codes.join("\n"))}>
        {copied ? "Copied" : "Copy"}
      </Plain>
      <Plain
        icon={Download}
        onPress={() => void Share.share({ message: codesText(codes), title: "hypefy-backup-codes.txt" })}
      >
        Download
      </Plain>
    </View>
  );
}

/** The web's SessionsCard (src/components/settings/SessionsCard.tsx). */
function SessionsCard({ say }: { say: Say }) {
  const [devices, setDevices] = useState<Device[] | null | "loading">("loading");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => setDevices(await loadDevices(db).catch(() => null)), []);
  useEffect(() => {
    let live = true;
    void loadDevices(db)
      .catch(() => null)
      .then((d) => {
        if (live) setDevices(d);
      });
    return () => {
      live = false;
    };
  }, []);

  const endOne = async (device: Device) => {
    setBusy(device.id);
    const result = await endDevice(db, device.id).catch(() => "failed" as const);
    if (result === "failed") say("Couldn't sign out that device", "error");
    else {
      say(result === "ended" ? "Signed out" : "That device was already signed out", "success");
      await load();
    }
    setBusy(null);
  };

  const endOthers = async () => {
    setBusy("others");
    await tagPush(supabase as unknown as Updatable).catch(() => {});
    const ok = await signOutOthers(db).catch(() => false);
    if (ok) await load();
    setBusy(null);
    if (ok) say("Signed out everywhere else", "success");
    else say("Couldn't sign out the other devices", "error");
  };

  const askOne = (device: Device) =>
    Alert.alert(
      "Sign out this device?",
      endDeviceWords(device.name),
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: () => void endOne(device) },
      ],
    );

  const askOthers = () =>
    Alert.alert(
      "Sign out everywhere else?",
      // The web's last sentence ("Your saved accounts on this device are
      // cleared too…") is about its account switcher; the phone holds one
      // session and has none, so saying it here would be untrue.
      "Every other device will need to sign in again. It can take up to an hour to stop.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out others", style: "destructive", onPress: () => void endOthers() },
      ],
    );

  if (devices === "loading")
    return (
      <View style={[styles.card, styles.line]}>
        <ActivityIndicator size="small" color={palette.muted} />
        <Text style={styles.muted}>Loading your devices…</Text>
      </View>
    );

  const list = devices ?? [];
  const shown = all ? list : list.slice(0, DEVICES_SHOWN);

  return (
    <View style={styles.card}>
      {devices === null ? (
        <View style={styles.line}>
          <Text style={[styles.muted, styles.flex]}>Couldn&apos;t load your devices.</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setDevices("loading");
              void load();
            }}
            style={styles.retry}
          >
            <Text style={styles.btnText}>Try again</Text>
          </Pressable>
        </View>
      ) : null}
      {shown.map((d, i) => {
        const Icon = d.kind === "phone" ? Smartphone : Laptop;
        return (
          <View key={d.id} style={[styles.row, i > 0 && styles.rule]}>
            <View style={styles.tile}>
              <Icon size={18} color={palette.foreground} />
            </View>
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.title}>
                {d.name}
              </Text>
              <Text style={[styles.sub, styles.when]}>{d.when}</Text>
            </View>
            {d.current ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Sign out ${d.name}`}
                disabled={busy !== null}
                onPress={() => askOne(d)}
                style={[styles.out, busy !== null && styles.dim]}
              >
                {busy === d.id ? (
                  <ActivityIndicator size="small" color={palette.foreground} />
                ) : (
                  <Text style={styles.btnText}>Sign out</Text>
                )}
              </Pressable>
            )}
          </View>
        );
      })}
      {!all && list.length > DEVICES_SHOWN ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={[styles.rule, styles.showAll]}>
          <Text style={styles.btnText}>{`Show all ${list.length} devices`}</Text>
        </Pressable>
      ) : null}
      {/* Hidden only when this is known to be the one device. */}
      {devices === null || list.length > 1 ? (
        <View style={[styles.rule, styles.foot]}>
          <Pressable
            accessibilityRole="button"
            disabled={busy !== null}
            onPress={askOthers}
            style={[styles.wide, styles.surfaceBtn, busy !== null && styles.dim]}
          >
            {busy === "others" ? <ActivityIndicator size="small" color={palette.foreground} /> : null}
            <Text style={styles.btnText}>{busy === "others" ? "Signing out…" : "Sign out everywhere else"}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const mono = Platform.OS === "ios" ? "Menlo" : "monospace";

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 16, gap: 24 },
  heading: { paddingHorizontal: 4, color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  gap: { marginBottom: 12 },
  intro: {
    marginTop: 4,
    marginBottom: 12,
    paddingHorizontal: 4,
    color: palette.muted,
    fontFamily: family.normal,
    fontSize: 13,
    lineHeight: 19,
  },
  card: {
    overflow: "hidden",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
  },
  padded: { gap: 12, padding: 16 },
  line: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  muted: { color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  retry: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
  },
  rule: { borderTopWidth: 1, borderTopColor: palette.border },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  top: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  tile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.surface,
  },
  title: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  subRow: { marginTop: 2, flexDirection: "row", alignItems: "center", gap: 4 },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs, lineHeight: 16 },
  bad: { color: palette.danger },
  soon: { borderRadius: 999, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 10, paddingVertical: 4 },
  soonText: { color: palette.muted, fontFamily: family.bold, fontSize: 11 },
  flip: { marginRight: -4, width: 48, height: 44, alignItems: "center", justifyContent: "center" },
  dim: { opacity: 0.5 },
  steps: { gap: 12, paddingHorizontal: 16, paddingBottom: 16 },
  para: { color: palette.muted, fontFamily: family.normal, fontSize: 13, lineHeight: 19 },
  plate: { alignSelf: "center", borderRadius: 12, backgroundColor: "#ffffff", padding: 12 },
  key: { minHeight: 44, flexDirection: "row", alignItems: "center", alignSelf: "center", gap: 8 },
  keyText: { color: palette.foreground, fontFamily: family.semibold, fontSize: 13 },
  label: { color: palette.muted, fontFamily: family.semibold, fontSize: 13 },
  code: {
    marginTop: -4,
    minHeight: 54,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    color: palette.foreground,
    fontFamily: mono,
    fontSize: type.lg,
    letterSpacing: 5,
    textAlign: "center",
  },
  error: { color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  pair: { flexDirection: "row", gap: 10 },
  button: {
    flex: 1,
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 12,
  },
  lime: { backgroundColor: palette.accent },
  limeText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
  limeOff: { backgroundColor: "#333333" },
  limeOffText: { color: "#b4b4b4", fontFamily: family.bold, fontSize: type.sm },
  plain: { borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  plainText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  codeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 8,
    borderRadius: 12,
    backgroundColor: "rgba(10,10,10,0.6)",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  codeCell: { width: "50%", color: palette.foreground, fontFamily: mono, fontWeight: "600", fontSize: type.sm },
  again: { minHeight: 44, marginTop: -8, marginLeft: 48, alignSelf: "flex-start", justifyContent: "center" },
  againText: { color: palette.foreground, fontFamily: family.bold, fontSize: 13 },
  wide: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    minHeight: 44,
  },
  when: { marginTop: 2 },
  out: {
    minHeight: 44,
    minWidth: 78,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
  },
  showAll: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  foot: { padding: 14 },
  surfaceBtn: { borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  btnText: { color: palette.foreground, fontFamily: family.bold, fontSize: type.xs },
});
