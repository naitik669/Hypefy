import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { Camera } from "lucide-react-native";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { SettingsHeader } from "@/settings/Header";
import {
  HUES,
  MAX_BIO,
  MAX_NAME,
  PROFILE_TAGS,
  checkUsername,
  cleanUsername,
  statusBeforeChecking,
  type UsernameStatus,
} from "@/onboarding/setup";
import {
  MAX_EDIT_TAGS,
  PRONOUNS,
  loadEditable,
  saveProfileEdit,
  toggleEditTag,
  togglePronouns,
  type EditForm,
} from "@/profile/edit";
import { uploadPhoneAvatar, type Render } from "@/profile/avatar-upload";
import { base, palette, type, family, radius } from "@/theme";

/**
 * Edit profile: the web's /settings/profile (EditProfileForm), reached from
 * the Profile tab's Edit profile button, as on the web.
 *
 * Ported: photo, avatar colour, display name, username (checked as you
 * type), bio, tags (up to five), pronouns. Not yet, and left as the web set
 * them because the save sends only these columns: banner, accent, interests.
 *
 * The photo is the platform's to crop: the system picker's own square crop
 * stands in for the web's ImageCropper, because a web crop component cannot
 * run here. A replaced photo's old files are left in storage, as the web
 * leaves them until Save; the phone does not remove them yet.
 */

/** A photo rendered square at `edge` px, as JPEG bytes. */
const render: Render = async (uri, edge) => {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width: edge, height: edge });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  const res = await fetch(saved.uri);
  return res.arrayBuffer();
};

export default function EditProfile() {
  const insets = useSafeAreaInsets();
  const [userId, setUserId] = useState<string | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uStatus, setUStatus] = useState<UsernameStatus>("idle");
  const [original, setOriginal] = useState("");
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef("");

  /** Who is signed in and their editable profile; no state set here. */
  async function fetchEditable(): Promise<
    { kind: "signed-out" } | { kind: "failed"; error: string } | { kind: "ok"; userId: string; form: EditForm }
  > {
    const { data, error: authError } = await supabase.auth.getUser();
    if (authError || !data.user) return { kind: "signed-out" };
    const result = await loadEditable(supabase as never, data.user.id);
    if (!result.ok) return { kind: "failed", error: result.error };
    return { kind: "ok", userId: data.user.id, form: result.form };
  }

  function apply(result: Awaited<ReturnType<typeof fetchEditable>>) {
    if (result.kind === "signed-out") {
      router.replace("/");
      return;
    }
    if (result.kind === "failed") {
      setLoadError(result.error);
      return;
    }
    setUserId(result.userId);
    setForm(result.form);
    setOriginal(result.form.username);
    latest.current = result.form.username;
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await fetchEditable();
      if (!cancelled) apply(result);
    })();
    return () => {
      cancelled = true;
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, []);

  function set<K extends keyof EditForm>(key: K, value: EditForm[K]) {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setError(null);
  }

  function onUsernameChange(raw: string) {
    const u = cleanUsername(raw);
    set("username", u);
    latest.current = u;
    if (debounce.current) clearTimeout(debounce.current);
    // Your own current username is yours: nothing to check.
    if (u === original) {
      setUStatus("idle");
      return;
    }
    const status = statusBeforeChecking(u);
    setUStatus(status);
    if (status !== "checking" || !userId) return;
    debounce.current = setTimeout(() => {
      void checkUsername(supabase as never, u, userId).then((s) => {
        if (latest.current === u) setUStatus(s);
      });
    }, 450);
  }

  async function pickPhoto() {
    if (!userId || uploading) return;
    setError(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    });
    if (picked.canceled || !picked.assets[0]) return;
    setUploading(true);
    const result = await uploadPhoneAvatar({
      bucket: supabase.storage.from("avatars") as never,
      userId,
      uri: picked.assets[0].uri,
      render,
    });
    setUploading(false);
    if (result.ok) set("avatarUrl", result.url);
    else setError(result.message);
  }

  async function save() {
    if (!form || !userId || pending) return;
    if (uStatus === "taken" || uStatus === "checking" || uStatus === "invalid") {
      setError("Add a display name and a valid, available username.");
      return;
    }
    setPending(true);
    setError(null);
    const result = await saveProfileEdit(supabase as never, userId, form);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.back();
  }

  if (loadError) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Edit profile" />
        <View style={base.centre}>
          <Text style={base.title}>That didn&apos;t load</Text>
          <Text style={[base.body, styles.gap]}>{loadError}</Text>
          <Pressable accessibilityRole="button" onPress={() => {
              setLoadError(null);
              void fetchEditable().then(apply);
            }}
            style={styles.retry}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!form) {
    return (
      <View style={base.screen}>
        <SettingsHeader title="Edit profile" />
        <View style={base.centre}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </View>
    );
  }

  const name = form.displayName || form.username || "?";
  return (
    <View style={base.screen}>
      <SettingsHeader title="Edit profile" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}
      >
        <View style={styles.photoRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change profile picture"
            onPress={() => void pickPhoto()}
            style={styles.photo}
          >
            <Avatar name={name} hue={form.avatarHue} size={84} src={form.avatarUrl} />
            <View style={styles.camera}>
              {uploading ? (
                <ActivityIndicator size="small" color={palette.accentInk} />
              ) : (
                <Camera size={14} color={palette.accentInk} />
              )}
            </View>
          </Pressable>
          {form.avatarUrl ? (
            <Pressable accessibilityRole="button" onPress={() => set("avatarUrl", null)} hitSlop={8}>
              <Text style={styles.remove}>Remove photo</Text>
            </Pressable>
          ) : null}
        </View>

        <Field label="Avatar color">
          <View style={styles.swatches}>
            {HUES.map((h) => (
              <Pressable
                key={h}
                accessibilityRole="button"
                accessibilityLabel={`Color ${h}`}
                accessibilityState={{ selected: form.avatarHue === h }}
                onPress={() => set("avatarHue", h)}
                style={[styles.swatchWrap, form.avatarHue === h && styles.swatchOn]}
              >
                <Avatar name={name} hue={h} size={32} src={null} />
              </Pressable>
            ))}
          </View>
        </Field>

        <Field label="Display name">
          <TextInput
            value={form.displayName}
            onChangeText={(v) => set("displayName", v.slice(0, MAX_NAME))}
            maxLength={MAX_NAME}
            placeholder="What people call you"
            placeholderTextColor={palette.faint}
            accessibilityLabel="Display name"
            style={styles.input}
          />
        </Field>

        <Field label="Username">
          <View style={styles.userRow}>
            <Text style={styles.prefix}>@</Text>
            <TextInput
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
          </View>
          {uStatus === "taken" && <Text style={styles.taken}>That username is taken.</Text>}
          {uStatus === "available" && <Text style={styles.free}>Available.</Text>}
          {uStatus === "invalid" && (
            <Text style={styles.hint}>3–20 characters: letters, numbers, . and _</Text>
          )}
        </Field>

        <Field label="Bio">
          <TextInput
            value={form.bio}
            onChangeText={(v) => set("bio", v.slice(0, MAX_BIO))}
            maxLength={MAX_BIO}
            multiline
            placeholder="Tell people what you're about."
            placeholderTextColor={palette.faint}
            accessibilityLabel="Bio"
            style={[styles.input, styles.bio]}
          />
          <Text style={styles.count}>
            {form.bio.length}/{MAX_BIO}
          </Text>
        </Field>

        <Field label="Tags" sub={`What do you do? Pick up to ${MAX_EDIT_TAGS}.`}>
          <View style={styles.chips}>
            {PROFILE_TAGS.map((tag) => {
              const on = form.tags.includes(tag);
              return (
                <Pressable
                  key={tag}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => set("tags", toggleEditTag(form.tags, tag))}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{tag}</Text>
                </Pressable>
              );
            })}
          </View>
        </Field>

        <Field label="Pronouns" sub="Shown beside your name. Leave it off if you would rather not say.">
          <View style={styles.chips}>
            {PRONOUNS.map((p) => {
              const on = form.pronouns === p;
              return (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => set("pronouns", togglePronouns(form.pronouns, p))}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{p}</Text>
                </Pressable>
              );
            })}
          </View>
        </Field>

        {error && <Text style={styles.error}>{error}</Text>}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: pending, disabled: pending || uploading }}
          disabled={pending || uploading}
          onPress={() => void save()}
          style={({ pressed }) => [styles.save, (pending || uploading) && styles.busy, pressed && styles.pressed]}
        >
          <Text style={styles.saveText}>{pending ? "Saving…" : "Save"}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Field({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 8 },
  gap: { marginTop: 10 },
  retry: {
    marginTop: 16,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 20,
    minHeight: 44,
    justifyContent: "center",
  },
  retryText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm },
  photoRow: { flexDirection: "row", alignItems: "center", gap: 16, marginBottom: 8 },
  photo: { width: 84, height: 84 },
  camera: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: palette.background,
  },
  remove: { color: palette.muted, fontFamily: family.semibold, fontSize: type.sm },
  field: { marginTop: 20 },
  label: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm, marginBottom: 6 },
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs, marginBottom: 8 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatchWrap: { borderRadius: 14, borderWidth: 3, borderColor: "transparent" },
  swatchOn: { borderColor: palette.accent },
  input: {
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
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipOn: { borderColor: palette.accent, backgroundColor: palette.accent },
  chipText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.xs },
  chipTextOn: { color: palette.accentInk },
  error: { marginTop: 16, color: palette.danger, fontFamily: family.normal, fontSize: type.sm },
  save: {
    marginTop: 24,
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  busy: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }] },
  saveText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
});
