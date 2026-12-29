import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import { Camera } from "lucide-react-native";
import {
  LINK_PROBLEM,
  profileMissing,
  SIGNUP_BIO_MAX,
  SIGNUP_MAX_TAGS,
  SIGNUP_NAME_MAX,
  SIGNUP_NAME_MIN,
  signupLink,
} from "@hypefy/core/signup-flow";
import { hueFromId, INTERESTS, PROFILE_TAGS, pronounLabel, PRONOUNS } from "@hypefy/core/profile";
import { isUsernameAllowed } from "@hypefy/core/username";
import { usernameFromName } from "@hypefy/core/username-seed";
import { supabase } from "@/supabase";
import { Gate } from "@/auth/Gate";
import { Field, LongField } from "@/auth/flow/Field";
import { Big, FlowScreen, Message, Title } from "@/auth/flow/FlowScreen";
import { NameIdeas } from "@/auth/flow/NameIdeas";
import { PickField } from "@/auth/flow/PickField";
import { dropClaimedName, readClaimedName } from "@/auth/signing-up";
import { saveSetup, type SetupForm } from "@/onboarding/setup";
import { useUsernameCheck } from "@/onboarding/useUsernameCheck";
import { uploadPhoneAvatar, uploadPhoneBanner } from "@/profile/avatar-upload";
import { render, renderWide } from "@/profile/render-image";
import { base, palette, family } from "@/theme";

/**
 * /setup-profile, as the web has it (SetupStepper): who you are (photo,
 * banner, name, username, bio, link; only the name and username are needed),
 * then more about you, which can be skipped. Nothing is saved until the end
 * of the second. The launch router sends an account here while its profile is
 * not finished.
 *
 * One difference, forced by the platform: the photo and banner are cropped by
 * the system picker, because the web's cropper is a browser canvas.
 */

type Kind = "avatar" | "banner";
type Form = Omit<SetupForm, "username">;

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
  const [form, setForm] = useState<Form>({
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
  const [uploading, setUploading] = useState<Kind | null>(null);
  const [open, setOpen] = useState<string | null>(null);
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

  function set<K extends keyof Form>(key: K, val: Form[K]) {
    setForm((prev) => ({ ...prev, [key]: val }));
    setError(null);
  }

  async function pick(kind: Kind) {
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
    const list = (label: string) => ({ label, open: open === label, onOpen: (o: boolean) => setOpen(o ? label : null) });
    return (
      <FlowScreen
        key="about"
        step="about"
        onBack={toProfile}
        footer={
          <Big kind={some ? "primary" : "plain"} disabled={pending} onPress={() => void finish()}>
            {pending ? "Setting up…" : some ? "Next" : "Skip for now"}
          </Big>
        }
      >
        <Title>More about you</Title>
        <View style={styles.summary}>
          <Face url={form.avatarUrl} size={64} />
          <View style={styles.summaryText}>
            <Text numberOfLines={1} style={styles.summaryName}>{form.displayName}</Text>
            <Text numberOfLines={1} style={styles.summaryUser}>
              @{name.username}
              {form.pronouns ? ` · ${form.pronouns}` : ""}
            </Text>
            {form.tags.length > 0 && (
              <View style={styles.tags}>
                {form.tags.map((t) => (
                  <Text key={t} style={styles.tag}>{t}</Text>
                ))}
              </View>
            )}
          </View>
        </View>
        <View style={styles.fields}>
          <PickField {...list("What do you do?")} options={PROFILE_TAGS} picked={form.tags} onChange={(v) => set("tags", v)} max={SIGNUP_MAX_TAGS} />
          <PickField {...list("What are you into?")} options={INTERESTS} picked={form.interests} onChange={(v) => set("interests", v)} />
          <PickField {...list("Pronouns")} options={PRONOUNS} picked={form.pronouns ? [form.pronouns] : []} onChange={(v) => set("pronouns", v[0] ?? null)} max={1} />
        </View>
        <Text style={styles.note}>
          What you do and your pronouns show on your profile. What you{"'"}re into shapes your feed.
        </Text>
      </FlowScreen>
    );
  }

  return (
    <FlowScreen
      key="profile"
      step="profile"
      footer={
        <Big disabled={(!!missing && !offline) || !!uploading} onPress={next}>
          {uploading ? "Uploading…" : offline ? "Check again" : (missing ?? "Next")}
        </Big>
      }
    >
      <Title>Make your profile</Title>
      <View style={styles.wide}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={form.bannerUrl ? "Change banner" : "Add a banner"}
          disabled={!!uploading}
          onPress={() => void pick("banner")}
          style={styles.banner}
        >
          {form.bannerUrl ? (
            <>
              <Image source={{ uri: form.bannerUrl }} contentFit="cover" style={StyleSheet.absoluteFill} />
              <View style={styles.bannerCamera}>
                <CameraMark busy={uploading === "banner"} />
              </View>
            </>
          ) : (
            <>
              <CameraMark busy={uploading === "banner"} />
              <Text style={styles.bannerText}>Add a banner</Text>
            </>
          )}
        </Pressable>
        <View style={styles.under}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={form.avatarUrl ? "Change photo" : "Add a photo"}
            disabled={!!uploading}
            onPress={() => void pick("avatar")}
            style={styles.face}
          >
            <Face url={form.avatarUrl} size={92} />
            {!form.avatarUrl && (
              <View style={styles.addPhoto}>
                <Text style={styles.addPhotoText}>Add photo</Text>
              </View>
            )}
            <View style={styles.faceCamera}>
              <CameraMark busy={uploading === "avatar"} />
            </View>
          </Pressable>
          <Text numberOfLines={1} style={[styles.name, !form.displayName && styles.nameEmpty]}>
            {form.displayName || "Your name"}
          </Text>
          <Text numberOfLines={1} style={styles.user}>
            @{name.username || "username"}
            {form.pronouns ? ` · ${form.pronouns}` : ""}
          </Text>
          {!!form.bio && <Text numberOfLines={3} style={styles.bio}>{form.bio}</Text>}
        </View>
      </View>
      {error && <Message>{error}</Message>}
      <View style={[styles.wide, styles.fields]}>
        <Field
          label="Name"
          placeholder="What people call you"
          autoComplete="name"
          maxLength={SIGNUP_NAME_MAX}
          value={form.displayName}
          onChange={(v) => set("displayName", v.slice(0, SIGNUP_NAME_MAX))}
          // Nobody who came straight through Google has claimed a name yet,
          // so offer one made from this.
          onBlur={() => {
            const guess = name.username ? "" : usernameFromName(form.displayName);
            if (guess) name.change(guess, 0);
          }}
          ok={form.displayName.trim().length >= SIGNUP_NAME_MIN}
        />
        <Field
          label="Username"
          prefix="@"
          placeholder="@yourname"
          autoComplete="username-new"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          value={name.username}
          onChange={(v) => {
            name.change(v);
            setError(null);
          }}
          error={name.problem}
          ok={name.ready}
        />
        <NameIdeas name={name} />
        <LongField label="Bio" placeholder="What are you about?" max={SIGNUP_BIO_MAX} value={form.bio} onChange={(v) => set("bio", v)} />
        <Field
          label="Link"
          placeholder="yoursite.com"
          keyboardType="url"
          autoComplete="url"
          autoCapitalize="none"
          autoCorrect={false}
          value={form.link}
          onChange={(v) => {
            set("link", v);
            setLinkBad(false);
          }}
          onBlur={() => setLinkBad(!signupLink(form.link).ok)}
          error={linkBad ? LINK_PROBLEM : null}
        />
      </View>
    </FlowScreen>
  );
}

function Face({ url, size }: { url: string | null; size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, overflow: "hidden", backgroundColor: "#2a2a2a" }}>
      {url && <Image source={{ uri: url }} contentFit="cover" style={StyleSheet.absoluteFill} />}
    </View>
  );
}

function CameraMark({ busy }: { busy: boolean }) {
  return (
    <View style={styles.camera}>
      {busy ? <ActivityIndicator size="small" color={palette.accentInk} /> : <Camera size={18} strokeWidth={2.4} color={palette.accentInk} />}
    </View>
  );
}

const styles = StyleSheet.create({
  loadError: { marginTop: 10, textAlign: "center" },
  retry: { alignSelf: "stretch", marginTop: 24 },
  wide: { marginHorizontal: -4 },
  fields: { gap: 12 },

  banner: { width: "100%", aspectRatio: 3, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, overflow: "hidden", borderRadius: 18, backgroundColor: "#1a1a1a" },
  bannerText: { color: palette.foreground, fontFamily: family.bold, fontSize: 15 },
  bannerCamera: { position: "absolute", right: 12, top: 12 },
  camera: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: palette.accent },
  under: { paddingHorizontal: 12 },
  // 42% of the photo sits over the banner, as on the web.
  face: { alignSelf: "flex-start", marginTop: -39, borderRadius: 33, backgroundColor: palette.background, padding: 5 },
  faceCamera: { position: "absolute", right: -4, bottom: -4, borderRadius: 15, backgroundColor: palette.background, padding: 3 },
  addPhoto: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  addPhotoText: { color: "#b4b4b4", fontFamily: family.bold, fontSize: 14 },
  name: { marginTop: 8, color: palette.foreground, fontFamily: family.extrabold, fontSize: 28, lineHeight: 33, letterSpacing: -1 },
  nameEmpty: { color: "#8f8f8f" },
  user: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 15 },
  bio: { marginTop: 6, color: "#e4e4e4", fontFamily: family.normal, fontSize: 15, lineHeight: 20 },

  summary: { flexDirection: "row", alignItems: "flex-start", gap: 14, borderRadius: 22, backgroundColor: "#161616", padding: 14 },
  summaryText: { flex: 1, minWidth: 0, paddingTop: 4 },
  summaryName: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 20, letterSpacing: -0.5 },
  summaryUser: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 14 },
  tags: { marginTop: 8, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: { overflow: "hidden", borderRadius: 10, backgroundColor: "#2a2a2a", paddingHorizontal: 10, paddingVertical: 4, color: palette.foreground, fontFamily: family.bold, fontSize: 13 },
  note: { color: "#b4b4b4", fontFamily: family.normal, fontSize: 14, lineHeight: 21 },
});
