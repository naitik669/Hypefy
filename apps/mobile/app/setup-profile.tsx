import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { ArrowLeft, ArrowRight, Check, Sparkles } from "lucide-react-native";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { ProfilePreviewCard } from "@/onboarding/ProfilePreviewCard";
import {
  HUES,
  MAX_BIO,
  MAX_NAME,
  MAX_TAGS,
  PROFILE_TAGS,
  PROFILE_URL_PREFIX,
  STEPS,
  TOTAL_STEPS,
  USERNAME_ONLY_DIGITS,
  canAdvance,
  checkUsername,
  cleanUsername,
  isOnlyDigits,
  isUsernameAllowed,
  saveSetup,
  statusBeforeChecking,
  toggleTag,
  usernameFromName,
  type SetupForm,
  type UsernameStatus,
} from "@/onboarding/setup";
import { hueFromId } from "@hypefy/core/profile";
import { base, palette, type, family, radius } from "@/theme";

/**
 * /setup-profile, as the web has it: name, username, photo, bio, tags, then
 * "You're in." with the card. The launch router sends a signed-in account
 * here when its profile is not completed, so a phone sign-up no longer
 * lands in the app without a username.
 *
 * Same steps, labels, limits, copy, Skip on the three optional steps, the
 * username suggested from the name, the debounced availability check and
 * the live preview. The logic is in src/onboarding/setup.ts.
 *
 * Two differences, both recorded rather than hidden:
 *  - **No photo upload yet.** The web's Photo step uploads and crops a
 *    picture; the phone has no image picker until expo-image-picker is in
 *    a native build (it is in the planned build). Until then the step is the
 *    colour choice the web offers beside the upload, and the photo can be
 *    added later. Not a platform reason; a native module not yet shipped.
 *  - **After setup the web opens /onboarding/follow.** The phone has no such
 *    screen yet, so "Enter Hypefy" opens the feed. A porting gap.
 */
export default function SetupProfile() {
  const insets = useSafeAreaInsets();
  const [userId, setUserId] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<SetupForm>({
    displayName: "",
    username: "",
    avatarHue: 200,
    avatarUrl: null,
    bio: "",
    tags: [],
  });
  const [uStatus, setUStatus] = useState<UsernameStatus>("idle");
  const latest = useRef("");
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // What the web's page reads before drawing the stepper: the profile so
  // far, with the hue from the user id when none is set.
  //
  // A refused read is said, not drawn as an empty form: an empty form saved
  // would write blanks over a name and bio that exist (the query-debt
  // ratchet, tests/query-errors.test.ts, is what caught this).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoadError(null);
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (cancelled) return;
      if (authError && !auth?.user) {
        setLoadError(authError.message || "Couldn't check who is signed in.");
        return;
      }
      const id = auth?.user?.id;
      if (!id) {
        router.replace("/signin");
        return;
      }
      const { data: p, error: readError } = await supabase
        .from("profiles")
        .select("display_name, username, bio, profile_tags, avatar_hue, avatar_url")
        .eq("id", id)
        .maybeSingle();
      if (cancelled) return;
      if (readError) {
        setLoadError(readError.message || "Couldn't load your profile.");
        return;
      }
      setUserId(id);
      const row = (p ?? {}) as {
        display_name?: string | null;
        username?: string | null;
        bio?: string | null;
        profile_tags?: string[] | null;
        avatar_hue?: number | null;
        avatar_url?: string | null;
      };
      const username = row.username ?? "";
      setForm({
        displayName: row.display_name ?? "",
        username,
        bio: row.bio ?? "",
        tags: row.profile_tags ?? [],
        avatarHue: row.avatar_hue ?? hueFromId(id),
        avatarUrl: row.avatar_url ?? null,
      });
      latest.current = username;
      setUStatus(statusBeforeChecking(username));
      if (isUsernameAllowed(username)) void verify(username, id);
    })();
    return () => {
      cancelled = true;
    };
    // Once per attempt, for the profile the screen opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  function set<K extends keyof SetupForm>(key: K, val: SetupForm[K]) {
    setForm((prev) => ({ ...prev, [key]: val }));
    setError(null);
  }

  async function verify(u: string, id = userId) {
    if (!id) return;
    const status = await checkUsername(supabase as never, u, id);
    if (latest.current !== u) return;
    setUStatus(status);
  }

  function onUsernameChange(raw: string) {
    const u = cleanUsername(raw);
    set("username", u);
    latest.current = u;
    if (debounce.current) clearTimeout(debounce.current);
    const status = statusBeforeChecking(u);
    setUStatus(status);
    if (status !== "checking") return;
    debounce.current = setTimeout(() => void verify(u), 450);
  }

  function next() {
    if (step === 0 && form.username.length === 0) {
      const guess = usernameFromName(form.displayName);
      if (guess) onUsernameChange(guess);
    }
    setStep((s) => Math.min(s + 1, TOTAL_STEPS - 1));
    setError(null);
  }

  function back() {
    setStep((s) => Math.max(s - 1, 0));
    setError(null);
  }

  async function finish() {
    if (!userId || pending) return;
    setError(null);
    setPending(true);
    const result = await saveSetup(supabase as never, userId, form);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.replace("/home");
  }

  const isLast = step === TOTAL_STEPS - 1;
  const isSecondLast = step === TOTAL_STEPS - 2;
  const current = STEPS[step];
  const allowed = canAdvance(step, form, uStatus) && !pending && !!userId;

  if (loadError) {
    return (
      <View style={[base.screen, base.centre]}>
        <Text style={base.title}>That didn{"’"}t load</Text>
        <Text style={[base.body, styles.loadError]}>{loadError}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try again"
          onPress={() => setAttempt((n) => n + 1)}
          style={[styles.primary, styles.retry]}
        >
          <Text style={styles.primaryText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (!userId) {
    return (
      <View style={[base.screen, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={base.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {!isLast && current && (
        <View style={[styles.header, { paddingTop: insets.top + 20 }]}>
          <View style={styles.headerRow}>
            <Text style={styles.wordmark}>
              Hypefy<Text style={styles.dot}>.</Text>
            </Text>
            <Text style={styles.stepLabel}>
              {current.label.toUpperCase()} · {step + 1} OF {STEPS.length}
            </Text>
          </View>
          <View style={styles.bars}>
            {STEPS.map((s, i) => (
              <View key={s.key} style={styles.bar}>
                {/* Done fills; the step you are on reads as in progress. */}
                <View
                  style={[
                    styles.barFill,
                    i < step ? styles.barDone : styles.barNow,
                    { width: i < step ? "100%" : i === step ? "45%" : "0%" },
                  ]}
                />
              </View>
            ))}
          </View>
        </View>
      )}

      <ScrollView
        contentContainerStyle={[styles.content, isLast && { paddingTop: insets.top + 40 }]}
        keyboardShouldPersistTaps="handled"
      >
        {step === 0 && (
          <View>
            <StepHeader
              title="What should people call you?"
              sub="This is how your name shows up across Hypefy."
            />
            <TextInput
              autoFocus
              value={form.displayName}
              onChangeText={(v) => set("displayName", v.slice(0, MAX_NAME))}
              maxLength={MAX_NAME}
              placeholder="Your name"
              placeholderTextColor={palette.faint}
              accessibilityLabel="Your name"
              style={styles.input}
            />
            <Text style={styles.count}>
              {form.displayName.length}/{MAX_NAME}
            </Text>
          </View>
        )}

        {step === 1 && (
          <View>
            <StepHeader
              title="Claim your username"
              sub="This is your link. Pick something people can find you with."
            />
            <View style={styles.userRow}>
              <Text style={styles.prefix}>{PROFILE_URL_PREFIX}</Text>
              <TextInput
                autoFocus
                value={form.username}
                onChangeText={onUsernameChange}
                placeholder="username"
                placeholderTextColor={palette.faint}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                accessibilityLabel="Username"
                style={styles.userInput}
              />
              {uStatus === "checking" && <ActivityIndicator size="small" color={palette.muted} />}
              {uStatus === "available" && <Check size={16} color={palette.accent} />}
            </View>
            {uStatus === "taken" && <Text style={styles.taken}>That username is taken.</Text>}
            {uStatus === "available" && <Text style={styles.free}>Nice, that one{"’"}s free.</Text>}
            {uStatus === "invalid" && form.username.length > 0 && (
              <Text style={styles.hint}>
                {isOnlyDigits(form.username) ? USERNAME_ONLY_DIGITS : "3–20 characters: a–z, 0–9, dot, underscore."}
              </Text>
            )}
          </View>
        )}

        {step === 2 && (
          <View>
            <StepHeader
              title="Add your profile picture"
              sub="Roll with a colour and your initial. You can add a photo later."
            />
            <View style={styles.avatarRow}>
              <Avatar name={form.displayName || "?"} hue={form.avatarHue} size={84} />
            </View>
            <Text style={styles.section}>PICK A COLOUR</Text>
            <View style={styles.swatches}>
              {HUES.map((h) => (
                <Pressable
                  key={h}
                  accessibilityRole="button"
                  accessibilityLabel={`Colour ${h}`}
                  accessibilityState={{ selected: form.avatarHue === h }}
                  onPress={() => set("avatarHue", h)}
                  style={[styles.swatchWrap, form.avatarHue === h && styles.swatchOn]}
                >
                  <Swatch hue={h} />
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {step === 3 && (
          <View>
            <StepHeader
              title="Say a little about yourself"
              sub="A short line that tells people what you're about."
            />
            <TextInput
              autoFocus
              multiline
              value={form.bio}
              onChangeText={(v) => set("bio", v.slice(0, MAX_BIO))}
              placeholder="creator mode, late night energy, building quietly..."
              placeholderTextColor={palette.faint}
              accessibilityLabel="Bio"
              style={[styles.input, styles.bio]}
            />
            <Text style={styles.count}>
              {form.bio.length}/{MAX_BIO}
            </Text>
          </View>
        )}

        {step === 4 && (
          <View>
            <StepHeader title="What do you do?" sub={`Pick up to ${MAX_TAGS} tags that describe you.`} />
            <View style={styles.tagWrap}>
              {PROFILE_TAGS.map((tag) => {
                const on = form.tags.includes(tag);
                const muted = form.tags.length >= MAX_TAGS && !on;
                return (
                  <Pressable
                    key={tag}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => set("tags", toggleTag(form.tags, tag))}
                    style={[styles.tagBtn, on && styles.tagOn, muted && styles.tagMuted]}
                  >
                    <Text style={[styles.tagText, on && styles.tagTextOn, muted && styles.tagTextMuted]}>
                      {tag}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.picked}>
              {form.tags.length > 0 ? form.tags.join(" · ") : `Nothing picked yet — ${MAX_TAGS} max.`}
            </Text>
          </View>
        )}

        {isLast && (
          <View>
            <View style={styles.done}>
              <View style={styles.doneMark}>
                <Sparkles size={30} color={palette.accent} />
              </View>
              <Text style={styles.doneTitle}>
                You{"’"}re in<Text style={styles.dot}>.</Text>
              </Text>
              <Text style={styles.doneSub}>Your profile is ready. Start the hype.</Text>
            </View>
            <ProfilePreviewCard
              displayName={form.displayName}
              username={form.username}
              bio={form.bio}
              tags={form.tags}
              avatarHue={form.avatarHue}
            />
            <Text style={styles.finalLink}>
              {PROFILE_URL_PREFIX}
              {form.username}
            </Text>
          </View>
        )}

        {!isLast && (
          <View style={styles.preview}>
            <View style={styles.previewHead}>
              <View style={styles.previewDot} />
              <Text style={styles.section}>LIVE PREVIEW</Text>
            </View>
            <ProfilePreviewCard
              displayName={form.displayName}
              username={form.username}
              bio={form.bio}
              tags={form.tags}
              avatarHue={form.avatarHue}
              compact
            />
          </View>
        )}
      </ScrollView>

      <View style={[styles.cta, { paddingBottom: insets.bottom + 24 }]}>
        {error && <Text style={styles.error}>{error}</Text>}
        <View style={styles.ctaRow}>
          {step > 0 && !isLast && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={back}
              style={styles.backBtn}
            >
              <ArrowLeft size={20} color={palette.muted} />
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isLast ? "Enter Hypefy" : isSecondLast ? "Finish" : "Next"}
            accessibilityState={{ disabled: !allowed, busy: pending }}
            disabled={!allowed}
            onPress={() => (isLast ? void finish() : next())}
            style={({ pressed }) => [styles.primary, !allowed && styles.off, pressed && styles.pressed]}
          >
            {pending ? (
              <>
                <ActivityIndicator color={palette.accentInk} />
                <Text style={styles.primaryText}>Setting up…</Text>
              </>
            ) : (
              <>
                <Text style={styles.primaryText}>
                  {isLast ? "Enter Hypefy" : isSecondLast ? "Finish" : "Next"}
                </Text>
                <ArrowRight size={20} strokeWidth={2.6} color={palette.accentInk} />
              </>
            )}
          </Pressable>
        </View>
        {!isLast && current?.optional && (
          <Pressable accessibilityRole="button" onPress={next} hitSlop={8} style={styles.skip}>
            <Text style={styles.skipText}>Skip — you can add this later</Text>
          </Pressable>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

/** The web's swatch: linear-gradient(140deg, hsl(h 75% 52%), hsl(h+50 70% 38%)). */
function Swatch({ hue }: { hue: number }) {
  const id = `sw${hue}`;
  return (
    <Svg width={44} height={44}>
      <Defs>
        <LinearGradient id={id} x1="0.2" y1="0" x2="0.8" y2="1">
          <Stop offset="0" stopColor={`hsl(${hue}, 75%, 52%)`} />
          <Stop offset="1" stopColor={`hsl(${(hue + 50) % 360}, 70%, 38%)`} />
        </LinearGradient>
      </Defs>
      <Rect width={44} height={44} rx={16} fill={`url(#${id})`} />
    </Svg>
  );
}

function StepHeader({ title, sub }: { title: string; sub: string }) {
  return (
    <View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.sub}>{sub}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 24,
    paddingBottom: 12,
    backgroundColor: palette.background,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  wordmark: {
    color: "rgba(255,255,255,0.7)",
    fontFamily: family.extrabold,
    fontSize: 15,
    letterSpacing: -0.3,
  },
  dot: { color: palette.accent },
  stepLabel: { color: palette.faint, fontFamily: family.semibold, fontSize: type.xs, letterSpacing: 1 },
  bars: { flexDirection: "row", gap: 6 },
  bar: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: palette.border },
  barFill: { height: "100%", borderRadius: 3 },
  barDone: { backgroundColor: palette.accent },
  barNow: { backgroundColor: "rgba(163,230,53,0.4)" },
  content: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 180 },
  title: {
    color: palette.foreground,
    fontFamily: family.extrabold,
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -0.6,
  },
  sub: { marginTop: 6, color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  input: {
    marginTop: 20,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.base,
  },
  bio: { minHeight: 88, paddingTop: 12, textAlignVertical: "top", fontSize: type.sm },
  count: { marginTop: 4, textAlign: "right", color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  userRow: {
    marginTop: 20,
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
  },
  prefix: { color: palette.faint, fontFamily: family.normal, fontSize: type.sm },
  userInput: { flex: 1, minWidth: 0, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm },
  taken: { marginTop: 6, color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  free: { marginTop: 6, color: palette.accent, fontFamily: family.normal, fontSize: type.xs },
  hint: { marginTop: 6, color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  avatarRow: { marginTop: 20, flexDirection: "row", alignItems: "center", gap: 16 },
  section: {
    color: palette.faint,
    fontFamily: family.semibold,
    fontSize: type.xs,
    letterSpacing: 1,
  },
  swatches: { marginTop: 10, flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatchWrap: { borderRadius: 19, borderWidth: 3, borderColor: "transparent", padding: 0 },
  swatchOn: { borderColor: palette.accent },
  tagWrap: { marginTop: 20, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tagBtn: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  tagOn: { borderColor: palette.accent, backgroundColor: palette.accent },
  tagMuted: { borderColor: "rgba(42,42,42,0.6)" },
  tagText: { color: palette.muted, fontFamily: family.medium, fontSize: type.sm },
  tagTextOn: { color: palette.accentInk },
  tagTextMuted: { color: palette.faint },
  picked: { marginTop: 12, color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  preview: { marginTop: 32 },
  previewHead: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10 },
  previewDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.accent },
  done: { alignItems: "center", marginBottom: 24 },
  doneMark: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(163,230,53,0.15)",
  },
  doneTitle: {
    marginTop: 16,
    color: palette.foreground,
    fontFamily: family.extrabold,
    fontSize: 30,
    letterSpacing: -0.6,
  },
  doneSub: { marginTop: 6, color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  finalLink: { marginTop: 16, textAlign: "center", color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  cta: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 24,
    paddingTop: 24,
    backgroundColor: palette.background,
  },
  error: {
    marginBottom: 8,
    borderRadius: 12,
    backgroundColor: "rgba(255,69,69,0.1)", // bg-danger/10
    paddingHorizontal: 12,
    paddingVertical: 8,
    textAlign: "center",
    color: palette.danger,
    fontFamily: family.normal,
    fontSize: type.xs,
  },
  ctaRow: { flexDirection: "row", gap: 8 },
  backBtn: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: {
    flex: 1,
    height: 56,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
  },
  off: { opacity: 0.5 },
  pressed: { transform: [{ scale: 0.98 }] },
  primaryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.base },
  skip: { marginTop: 12, alignSelf: "center" },
  loadError: { marginTop: 10, textAlign: "center" },
  retry: { flex: 0, marginTop: 24, paddingHorizontal: 28 },
  skipText: { color: palette.faint, fontFamily: family.semibold, fontSize: type.xs },
});
