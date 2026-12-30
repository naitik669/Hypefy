import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { FIRST_INTERESTS, FIRST_TAGS, profileMissing, SIGNUP_MAX_TAGS, signupLink } from "@hypefy/core/signup-flow";
import { hueFromId, INTERESTS, PROFILE_TAGS, pronounLabel, PRONOUNS } from "@hypefy/core/profile";
import { packDraft, readDraft } from "@hypefy/core/profile-draft";
import { isUsernameAllowed } from "@hypefy/core/username";
import { supabase } from "@/supabase";
import { Gate } from "@/auth/Gate";
import { Chips } from "@/auth/flow/Chips";
import { Tiles } from "@/auth/flow/Tiles";
import { Big, FlowScreen, Message, Sub, Title } from "@/auth/flow/FlowScreen";
import { dropClaimedName, readClaimedName } from "@/auth/signing-up";
import { dropProfileDraft, keepProfileDraft, readProfileDraft } from "@/onboarding/draft-store";
import { EditCard, SmallProfile, type PictureKind, type ProfileForm } from "@/onboarding/ProfileCard";
import { saveSetup } from "@/onboarding/setup";
import { useUsernameCheck } from "@/onboarding/useUsernameCheck";
import { uploadPhoneAvatar, uploadPhoneBanner } from "@/profile/avatar-upload";
import { render, renderWide } from "@/profile/render-image";
import { base, palette, family } from "@/theme";

/**
 * /setup-profile, as the web has it (SetupStepper): who you are (photo,
 * banner, name, username, bio, link; only the name and username are needed),
 * then more about you, which can be skipped. Nothing is saved to the account
 * until the end of the second; until then it is kept on this phone. The launch router sends an account here while its profile is
 * not finished.
 *
 * One difference, forced by the platform: the photo and banner are cropped by
 * the system picker, because the web's cropper is a browser canvas.
 */

const COLUMNS =
  "display_name, username, bio, profile_tags, pronouns, interests, avatar_hue, avatar_url, banner_url";

/**
 * Behind the invite wall, like /signup: Google on the sign-in screen can start
 * a new account, and finishing one is joining. Whoever signed up on this phone
 * has already passed it.
 */
export default function SetupProfileScreen() {
  return (
    <Gate>
      <SetupProfile />
    </Gate>
  );
}

function SetupProfile() {
  const [userId, setUserId] = useState<string | null>(null);
  const [step, setStep] = useState<"profile" | "about">("profile");
  const [form, setForm] = useState<ProfileForm>({
    displayName: "",
    avatarHue: 200,
    avatarUrl: null,
    bannerUrl: null,
    bio: "",
    link: "",
    tags: [],
    interests: [],
    pronouns: null,
  });
  const name = useUsernameCheck(userId);
  const [uploading, setUploading] = useState<PictureKind | null>(null);
  const [linkBad, setLinkBad] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // A refused read is said, not drawn as an empty form: an empty form saved
  // would write blanks over a name and bio that exist (the query-debt
  // ratchet, tests/query-errors.test.ts, is what caught this).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (cancelled) return;
      if (authError && !auth?.user) {
        setLoadError(authError.message || "Couldn't check who is signed in.");
        return;
      }
      const user = auth?.user;
      if (!user) {
        router.replace("/signin");
        return;
      }
      const { data: p, error: readError } = await supabase.from("profiles").select(COLUMNS).eq("id", user.id).maybeSingle();
      if (cancelled) return;
      if (readError) {
        setLoadError(readError.message || "Couldn't load your profile.");
        return;
      }
      const row = (p ?? {}) as {
        display_name?: string | null;
        username?: string | null;
        bio?: string | null;
        profile_tags?: string[] | null;
        pronouns?: string | null;
        interests?: string[] | null;
        avatar_hue?: number | null;
        avatar_url?: string | null;
        banner_url?: string | null;
      };
      setLoadError(null);
      const kept = readDraft(await readProfileDraft(), user.id);
      if (cancelled) return;
      setUserId(user.id);
      setForm({
        displayName: row.display_name ?? "",
        bio: row.bio ?? "",
        link: "",
        tags: row.profile_tags ?? [],
        interests: row.interests ?? [],
        pronouns: pronounLabel(row.pronouns ?? null),
        avatarHue: row.avatar_hue ?? hueFromId(user.id),
        avatarUrl: row.avatar_url ?? null,
        bannerUrl: row.banner_url ?? null,
        // Left halfway, here and back.
        ...kept,
      });
      // The name claimed on the first screen: on the account itself, or, for
      // Google, which hands back one that never saw our form, in this app.
      const claimed: unknown = user.user_metadata?.claimed_username;
      const first = row.username ?? (typeof claimed === "string" && isUsernameAllowed(claimed) ? claimed : readClaimedName());
      if (first) name.change(first, 0, user.id);
    })();
    return () => {
      cancelled = true;
    };
    // Once per attempt, for the profile the screen opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // Only once the screen has been filled, so an empty one is never kept.
  useEffect(() => {
    if (userId) void keepProfileDraft(packDraft(userId, form));
  }, [userId, form]);

  function set<K extends keyof ProfileForm>(key: K, val: ProfileForm[K]) {
    setForm((prev) => ({ ...prev, [key]: val }));
    setError(null);
  }

  async function pick(kind: PictureKind) {
    if (!userId || uploading) return;
    setError(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: kind === "avatar" ? [1, 1] : [3, 1],
      quality: 1,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const { uri } = picked.assets[0];
    setUploading(kind);
    const result =
      kind === "avatar"
        ? await uploadPhoneAvatar({ bucket: supabase.storage.from("avatars") as never, userId, uri, render })
        : await uploadPhoneBanner({ bucket: supabase.storage.from("banners") as never, userId, uri, render: renderWide });
    setUploading(null);
    if (!result.ok) setError(result.message);
    else set(kind === "avatar" ? "avatarUrl" : "bannerUrl", result.url);
  }

  const missing = profileMissing({ displayName: form.displayName, usernameReady: name.ready });
  const offline = name.status === "offline";
  const toProfile = useCallback(() => setStep("profile"), []);

  function next() {
    if (offline) return name.recheck();
    if (missing || uploading) return;
    if (!signupLink(form.link).ok) return setLinkBad(true);
    setError(null);
    setStep("about");
  }

  async function finish() {
    if (!userId || pending) return;
    setError(null);
    setPending(true);
    const result = await saveSetup(supabase as never, userId, { ...form, username: name.username });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      // Everything that can be refused is on the first page.
      setStep("profile");
      name.recheck();
      return;
    }
    dropClaimedName();
    await dropProfileDraft();
    router.replace("/find-people");
  }

  if (loadError) {
    return (
      <View style={[base.screen, base.centre]}>
        <Text style={base.title}>That didn{"’"}t load</Text>
        <Text style={[base.body, styles.loadError]}>{loadError}</Text>
        <View style={styles.retry}>
          <Big onPress={() => setAttempt((n) => n + 1)}>Try again</Big>
        </View>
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

  if (step === "about") {
    const some = form.tags.length + form.interests.length > 0 || !!form.pronouns;
    return (
      <FlowScreen
        key="about"
        step="about"
        pinned
        onBack={toProfile}
        footer={
          <Big kind={some ? "primary" : "quiet"} disabled={pending} onPress={() => void finish()}>
            {pending ? "Setting up…" : some ? "Next" : "Skip for now"}
          </Big>
        }
      >
        <Title>More about you.</Title>
        <SmallProfile form={form} username={name.username} />
        <View style={styles.questions}>
          <Tiles label="What are you into?" note="Shapes your feed" options={INTERESTS} first={FIRST_INTERESTS} picked={form.interests} onChange={(v) => set("interests", v)} />
          <Chips label="What do you do?" options={PROFILE_TAGS} first={FIRST_TAGS} picked={form.tags} onChange={(v) => set("tags", v)} max={SIGNUP_MAX_TAGS} />
          <Chips label="Pronouns" note="Optional" options={PRONOUNS} picked={form.pronouns ? [form.pronouns] : []} onChange={(v) => set("pronouns", v[0] ?? null)} max={1} />
        </View>
      </FlowScreen>
    );
  }

  return (
    <FlowScreen
      key="profile"
      step="profile"
      footer={
        <>
          <Big disabled={(!!missing && !offline) || !!uploading} onPress={next}>
            {uploading ? "Uploading…" : offline ? "Check again" : (missing ?? "Next")}
          </Big>
          <Text style={styles.later}>You can change all of it later.</Text>
        </>
      }
    >
      <Title>Make your profile.</Title>
      <Sub>This is what people see. Tap a part to change it.</Sub>
      {error && <Message>{error}</Message>}
      <View style={styles.wide}>
        <EditCard form={form} uploading={uploading} onPick={(kind) => void pick(kind)} name={name} set={set} linkBad={linkBad} onLinkBad={setLinkBad} onNameEdit={() => setError(null)} />
      </View>
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  loadError: { marginTop: 10, textAlign: "center" },
  retry: { alignSelf: "stretch", marginTop: 24 },
  wide: { marginHorizontal: -8 },
  questions: { gap: 24, paddingTop: 4 },
  later: { height: 44, color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, lineHeight: 44, textAlign: "center" },
});
