import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { X } from "lucide-react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { readSignInPerson, type PersonDb, type SignInPerson } from "@hypefy/core/sign-in-person";
import { helloName } from "@hypefy/core/signup-flow";
import { resendLabel, type SendResult } from "@hypefy/core/step-up";
import { LOST_APP, type ProofDb, type ProofSide } from "@hypefy/core/session-proofs";
import { Avatar } from "@/avatar";
import { CodeBoxes } from "@/auth/flow/CodeBoxes";
import { Field } from "@/auth/flow/Field";
import { Big, TextLink } from "@/auth/flow/FlowScreen";
import { createSideClient } from "@/auth/side";
import { useCountdown } from "@/auth/useCountdown";
import { supabase } from "@/supabase";
import { confirmIdentity, sendIdentityCode, stepUpFor, type DeleteAuth, type StepUp } from "@/settings/delete";
import { palette, family } from "@/theme";

/**
 * "Confirm it's you", for a settings form: the web's useStepUp
 * (src/components/auth/StepUpDialog.tsx).
 *
 * Two differences. It is a step inside the card that asked rather than a
 * dialog: a React Native Modal is a second native window with its own
 * keyboard handling, and a password field in it is the part most likely to
 * misbehave on a device nobody has tested. Inline, the keyboard pushes one
 * ScrollView and nothing else. And it always asks: the
 * web lets an answer from the last five minutes count again, remembered for
 * the life of the tab, and an app left open has no such end.
 *
 * And one in the look: no blur behind the boxes. On Android a blur over a
 * picture is redrawn for every frame of a scroll, eight times over here.
 */
const auth = supabase.auth as unknown as DeleteAuth;
const db = supabase as unknown as ProofDb;

/** `backup`: a backup code will do, because the change does not need the auth server's own second step. */
export function useStepUp({ backup = false }: { backup?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const waiting = useRef<((ok: boolean) => void) | null>(null);

  const finish = useCallback((ok: boolean) => {
    setOpen(false);
    waiting.current?.(ok);
    waiting.current = null;
  }, []);

  const ask = useCallback(() => {
    waiting.current?.(false);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      waiting.current = resolve;
    });
  }, []);

  // Leaving the screen is backing out, not a promise left hanging.
  useEffect(() => () => waiting.current?.(false), []);

  return { ask, stepUp: open ? <StepUpCard backup={backup} onDone={finish} /> : null };
}

function StepUpCard({ backup, onDone }: { backup: boolean; onDone: (ok: boolean) => void }) {
  // Keeps no session: see @hypefy/core/session-proofs.
  const [side] = useState(() => createSideClient() as unknown as ProofSide);
  const [step, setStep] = useState<StepUp | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The words before the address, once a code has gone out. */
  const [sentWords, setSentWords] = useState<string | null>(null);
  const [person, setPerson] = useState<SignInPerson | null>(null);
  const [wait, startWait] = useCountdown();

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const next = await stepUpFor(auth);
        if (!live) return;
        setStep(next);
        if (next.mode !== "email_code") return;
        const sent = await sendIdentityCode(side.auth, next.email);
        if (!live) return;
        if (sent.ok) {
          setSentWords("We sent a code to");
          startWait(sent.wait);
        } else setError(sent.error);
      } catch {
        if (live) setError("Couldn't reach Hypefy. Check your connection and try again.");
      }
    })();
    return () => {
      live = false;
    };
  }, [side, startWait]);

  // Only decoration: without it the card has no picture.
  useEffect(() => {
    let live = true;
    void supabase.auth
      .getSession()
      .then((got) => (got.data.session ? readSignInPerson(supabase as unknown as PersonDb, "id", got.data.session.user.id) : null))
      .then((next) => live && setPerson(next), () => {});
    return () => {
      live = false;
    };
  }, []);

  const resend = async (email: string) => {
    setError(null);
    const sent = await sendIdentityCode(side.auth, email).catch(
      (): SendResult => ({ ok: false, error: "Couldn't send the code. Try again in a minute." }),
    );
    if (sent.ok) {
      setSentWords("New code sent to");
      startWait(sent.wait);
    } else setError(sent.error);
  };

  const submit = async () => {
    if (!step || busy || !value.trim()) return;
    setBusy(true);
    setError(null);
    const problem = await confirmIdentity(auth, step, value, side, db).catch(
      () => "Couldn't reach Hypefy. Check your connection and try again.",
    );
    setBusy(false);
    if (problem) {
      setError(problem);
      setValue("");
      return;
    }
    onDone(true);
  };

  const edit = (next: string) => {
    setValue(next);
    setError(null);
  };
  const mode = step?.mode;
  const banner = person?.bannerUrl;

  return (
    <View style={styles.card}>
      {/* Their own profile, small: the banner filling the card, zoomed in,
          with the photo and name on it. */}
      {!!banner && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image source={{ uri: banner }} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} />
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="veil" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#0a0a0a" stopOpacity="0.05" />
                <Stop offset="0.3" stopColor="#0a0a0a" stopOpacity="0.4" />
                <Stop offset="0.58" stopColor="#0a0a0a" stopOpacity="0.84" />
                <Stop offset="1" stopColor="#0a0a0a" stopOpacity="0.96" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#veil)" />
          </Svg>
        </View>
      )}
      <View style={[styles.body, !!banner && styles.underBanner]}>
        {person && <Avatar name={person.name} hue={person.avatarHue} src={avatarFullUrl(person.avatarUrl)} size={88} />}
        <View style={!person && styles.besideClose}>
          <Text accessibilityRole="header" style={styles.title}>
            {person ? `Is that you, ${helloName(person.name)}?` : "Confirm it's you"}
          </Text>
          {mode === "email_code" ? (
            sentWords && (
              <Text style={styles.sub}>
                {sentWords}{"\n"}
                <Text style={styles.address}>{step?.mode === "email_code" ? step.email : ""}</Text>
              </Text>
            )
          ) : (
            <Text style={styles.sub}>
              {mode === "totp"
                ? "Enter the current code from your authenticator app."
                : mode === "backup"
                  ? "Enter one of your backup codes. Each one works once."
                  : mode === "password"
                    ? "Enter your password to continue."
                    : error
                      ? ""
                      : "Checking…"}
            </Text>
          )}
        </View>

        {(mode === "totp" || mode === "email_code") && (
          <CodeBoxes
            key={mode}
            label={mode === "totp" ? "Code from your app" : "Code from your email"}
            app={mode === "totp"}
            value={value}
            onChange={edit}
            onEnter={() => void submit()}
            error={error}
          />
        )}
        {(mode === "backup" || mode === "password") && (
          <Field
            key={mode}
            label={mode === "backup" ? "Backup code" : "Your password"}
            secret={mode === "password"}
            autoComplete={mode === "backup" ? "off" : "current-password"}
            autoFocus
            placeholder={mode === "backup" ? "xxxxx-xxxxx" : undefined}
            value={value}
            onChange={edit}
            onSubmitEditing={() => void submit()}
            error={error}
          />
        )}
        {!step && !!error && (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        )}

        {(mode === "email_code" || (mode === "totp" && backup)) && (
          <View style={styles.links}>
            {backup && (
              <TextLink
                strong="Use a backup code"
                onPress={() => {
                  setStep({ mode: "backup" });
                  edit("");
                }}
              />
            )}
            {step?.mode === "email_code" && (
              <Pressable accessibilityRole="button" disabled={wait > 0} onPress={() => void resend(step.email)} style={styles.again}>
                <Text style={[styles.againText, wait > 0 && styles.waiting]}>{resendLabel(wait)}</Text>
              </Pressable>
            )}
          </View>
        )}
        {mode === "totp" && !backup && <Text style={styles.lost}>{LOST_APP}</Text>}

        {step && (
          <Big
            disabled={busy || !value.trim()}
            icon={busy ? <ActivityIndicator color="#a6a6a6" /> : undefined}
            onPress={() => void submit()}
          >
            Confirm
          </Big>
        )}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={() => onDone(false)} style={styles.close}>
        <X size={20} color="#ffffff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { overflow: "hidden", borderRadius: 28, backgroundColor: palette.elevated },
  body: { gap: 16, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 16 },
  underBanner: { paddingTop: 88 },
  besideClose: { paddingRight: 48 },
  title: { color: "#ffffff", fontFamily: family.extrabold, fontSize: 28, lineHeight: 32, letterSpacing: -0.8 },
  sub: { marginTop: 4, color: "#e4e4e4", fontFamily: family.normal, fontSize: 15, lineHeight: 22 },
  address: { color: "#ffffff", fontFamily: family.bold },
  error: { color: "#fca5a5", fontFamily: family.semibold, fontSize: 14, lineHeight: 19 },
  links: { marginVertical: -6, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 16 },
  again: { height: 44, justifyContent: "center" },
  againText: { color: "#ffffff", fontFamily: family.semibold, fontSize: 14 },
  waiting: { color: "#d4d4d4" },
  lost: { color: "#d4d4d4", fontFamily: family.normal, fontSize: 14, lineHeight: 20 },
  close: {
    position: "absolute",
    right: 12,
    top: 12,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    backgroundColor: "#141414b3",
  },
});
