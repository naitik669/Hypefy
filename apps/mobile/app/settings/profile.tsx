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
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Camera, Check, ChevronRight, IdCard, X } from "lucide-react-native";
import { BANNERS } from "@hypefy/core/profile";
import { USERNAME_ONLY_DIGITS, isOnlyDigits } from "@hypefy/core/username";
import { ACCENTS, DEFAULT_ACCENT_ID } from "@hypefy/core/profile-accent";
import { supabase } from "@/supabase";
import { Avatar } from "@/avatar";
import { hslToHex } from "@/avatar-color";
import { SettingsHeader } from "@/settings/Header";
import { Gradient } from "@/onboarding/motion";
import { BannerArt, BannerFill } from "@/profile/BannerArt";
import {
  MAX_BIO,
  MAX_NAME,
  PROFILE_TAGS,
  checkUsername,
  cleanUsername,
  statusBeforeChecking,
  type UsernameStatus,
} from "@/onboarding/setup";
import {
  EDIT_HUES,
  INTERESTS,
  MAX_EDIT_TAGS,
  PRONOUNS,
  loadEditable,
  replacedFiles,
  saveProfileEdit,
  staleFiles,
  swatchStops,
  toggleEditTag,
  toggleInterest,
  togglePronouns,
  type EditForm,
  type Replaced,
} from "@/profile/edit";
import { uploadPhoneAvatar, uploadPhoneBanner, type Render, type RenderWide } from "@/profile/avatar-upload";
import { base, palette, type, family, radius } from "@/theme";

/**
 * Edit profile: the web's /settings/profile (EditProfileForm), drawn as the
 * web draws it — the banner-and-photo preview card, the photo pills, avatar
 * colours, the banner's upload and presets, name, username (checked as you
 * type), bio, tags, pronouns, accent, interests, and the Save button held
 * at the foot of the screen.
 *
 * **Where this differs from the web, and why**
 *  - The photo and banner are cropped by the system picker (allowsEditing,
 *    1:1 and 3:1) rather than the web's ImageCropper, which is a browser
 *    canvas component; they are written at the web's sizes (1080 square,
 *    1080 × 360).
 *  - No GIF banners: the picker's crop writes a still image, and the web
 *    uploads a GIF uncropped. The note under Banner is the web's.
 *  - No Profile card row under the title: the card is a web page the phone
 *    does not have yet.
 *  - No hover: the web darkens the photo with a camera on hover; a phone has
 *    no hover, so the camera shows only while a photo uploads.
 *
 * Files replaced during the edit are removed only once Save has worked, as
 * on the web, so leaving without saving never blanks the profile.
 */

/** A photo rendered square at `edge` px, as JPEG bytes. */
const render: Render = async (uri, edge) => renderSized(uri, edge, edge, 0.85);

/** A banner rendered at the web's 1080 × 360, as JPEG bytes (the web's cropper writes 0.9). */
const renderWide: RenderWide = async (uri, width, height) => renderSized(uri, width, height, 0.9);

async function renderSized(uri: string, width: number, height: number, compress: number): Promise<ArrayBuffer> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width, height });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress });
  const res = await fetch(saved.uri);
  return res.arrayBuffer();
}

export default function EditProfile() {
  const insets = useSafeAreaInsets();
  const [userId, setUserId] = useState<string | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [isPremium, setIsPremium] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uStatus, setUStatus] = useState<UsernameStatus>("idle");
  const [original, setOriginal] = useState("");
  const [uploading, setUploading] = useState(false);
  const [bannerUploading, setBannerUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef("");
  /** Files replaced during this edit, removed after a successful Save only. */
  const replaced = useRef<Replaced[]>([]);

  /** Who is signed in and their editable profile; no state set here. */
  async function fetchEditable(): Promise<
    | { kind: "signed-out" }
    | { kind: "failed"; error: string }
    | { kind: "ok"; userId: string; form: EditForm; isPremium: boolean }
  > {
    const { data, error: authError } = await supabase.auth.getUser();
    if (authError || !data.user) return { kind: "signed-out" };
    const result = await loadEditable(supabase as never, data.user.id);
    if (!result.ok) return { kind: "failed", error: result.error };
    return { kind: "ok", userId: data.user.id, form: result.form, isPremium: result.isPremium };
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
    setIsPremium(result.isPremium);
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
    if (!userId || !form || uploading) return;
    setError(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const previous = replacedFiles("avatar", form.avatarUrl, userId);
    setUploading(true);
    const result = await uploadPhoneAvatar({
      bucket: supabase.storage.from("avatars") as never,
      userId,
      uri: picked.assets[0].uri,
      render,
    });
    setUploading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    set("avatarUrl", result.url);
    if (previous) replaced.current.push(previous);
  }

  async function pickBanner() {
    if (!userId || !form || bannerUploading) return;
    setError(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [3, 1],
      quality: 1,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const previous = replacedFiles("banner", form.bannerUrl, userId);
    setBannerUploading(true);
    const result = await uploadPhoneBanner({
      bucket: supabase.storage.from("banners") as never,
      userId,
      uri: picked.assets[0].uri,
      render: renderWide,
    });
    setBannerUploading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    set("bannerUrl", result.url);
    if (previous) replaced.current.push(previous);
  }

  async function save() {
    if (!form || !userId || pending) return;
    if (!form.displayName.trim() || uStatus === "taken" || uStatus === "checking" || uStatus === "invalid") {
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
    // Saved, so the replaced files are no longer anyone's.
    for (const stale of staleFiles(replaced.current, form, userId)) {
      await supabase.storage.from(stale.bucket).remove(stale.paths);
    }
    replaced.current = [];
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

  const name = form.displayName || "U";
  const formValid =
    form.displayName.trim().length > 0 && uStatus !== "taken" && uStatus !== "checking" && uStatus !== "invalid";
  const accent = form.accentId ?? DEFAULT_ACCENT_ID;

  return (
    <View style={base.screen}>
      <SettingsHeader title="Edit profile" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 128 }}
      >
        <Text style={styles.lead}>Update how you appear on Hypefy.</Text>
        {/* The web's Profile card row: your links on the card, edited on the card's own screen. */}
        {original ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push({ pathname: "/card/[username]", params: { username: original, edit: "1" } })}
            style={({ pressed }) => [styles.cardRow, pressed && styles.cardRowPressed]}
          >
            <View style={styles.cardRowIcon}>
              <IdCard size={18} color={palette.accent} />
            </View>
            <View style={styles.cardRowWords}>
              <Text style={styles.cardRowTitle}>Profile card</Text>
              <Text style={styles.cardRowSub}>Your links on the card</Text>
            </View>
            <ChevronRight size={18} color={palette.muted} />
          </Pressable>
        ) : null}
        <View style={styles.body}>
          {/* Banner + avatar preview: overflow-hidden rounded-2xl border. */}
          <View style={styles.preview}>
            <BannerArt bannerId={form.bannerId} bannerUrl={form.bannerUrl} isPremium={isPremium} />
            <View style={styles.previewRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Change profile picture"
                onPress={() => void pickPhoto()}
                style={styles.photoRing}
              >
                <View style={styles.photo}>
                  <Avatar name={name} hue={form.avatarHue} size={80} src={form.avatarUrl} radius={24} />
                  {uploading && (
                    <View style={styles.photoBusy}>
                      <ActivityIndicator color="#fff" />
                    </View>
                  )}
                </View>
              </Pressable>
              <View style={styles.pills}>
                <Pill label={form.avatarUrl ? "Change photo" : "Upload photo"} onPress={() => void pickPhoto()} />
                {form.avatarUrl && <Pill label="Remove" icon="x" quiet onPress={() => set("avatarUrl", null)} />}
              </View>
            </View>
          </View>

          {/* Avatar colour, the fallback when there is no photo. */}
          {!form.avatarUrl && (
            <Field label="Avatar color">
              <View style={styles.swatches}>
                {EDIT_HUES.map((h) => {
                  const on = form.avatarHue === h;
                  const { from, to } = swatchStops(h);
                  return (
                    <Pressable
                      key={h}
                      accessibilityRole="button"
                      accessibilityLabel={`Color ${h}`}
                      accessibilityState={{ selected: on }}
                      onPress={() => set("avatarHue", h)}
                      style={[styles.swatchRing, on && styles.swatchRingOn]}
                    >
                      <Svg width={40} height={40}>
                        <Defs>
                          <LinearGradient id={`sw${h}`} x1="0.18" y1="0.12" x2="0.82" y2="0.88">
                            <Stop offset="0" stopColor={hslToHex(from.h, from.s, from.l)} />
                            <Stop offset="1" stopColor={hslToHex(to.h, to.s, to.l)} />
                          </LinearGradient>
                        </Defs>
                        <Rect width={40} height={40} rx={14} ry={14} fill={`url(#sw${h})`} />
                      </Svg>
                    </Pressable>
                  );
                })}
              </View>
            </Field>
          )}

          <Field label="Banner">
            <View style={styles.bannerActions}>
              <Pill
                label={form.bannerUrl ? "Change image" : "Upload image"}
                icon={bannerUploading ? "busy" : "camera"}
                disabled={bannerUploading}
                onPress={() => void pickBanner()}
              />
              {form.bannerUrl && <Pill label="Use a preset" icon="x" quiet onPress={() => set("bannerUrl", null)} />}
            </View>
            {/*
              Forced by the platform (Play's Payments policy): the web's
              "GIF banners come with Premium." is left out. Premium is sold
              only on the website, and Play bars in-app messaging that leads
              to a payment method other than its own billing. Someone who
              already has Premium is told what it does here; nobody is told
              to get it. (The phone cannot upload a GIF banner either: the
              system picker's crop writes a still.)
            */}
            {isPremium && <Text style={styles.bannerNote}>Premium: GIF banners play on your profile.</Text>}
            {!form.bannerUrl && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presets}>
                {BANNERS.map((b) => {
                  const on = form.bannerId === b.id;
                  return (
                    <Pressable
                      key={b.id}
                      accessibilityRole="button"
                      accessibilityLabel={b.label}
                      accessibilityState={{ selected: on }}
                      onPress={() => set("bannerId", b.id)}
                      style={styles.preset}
                    >
                      <View style={[styles.presetArt, on && styles.presetOn]}>
                        <BannerFill bannerId={b.id} />
                      </View>
                      <Text style={[styles.presetLabel, on && styles.presetLabelOn]}>{b.label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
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
              {uStatus === "checking" && <ActivityIndicator size="small" color={palette.muted} />}
              {uStatus === "available" && <Check size={16} color={palette.accent} />}
            </View>
            {uStatus === "taken" && <Text style={styles.taken}>That username is taken.</Text>}
            {uStatus === "invalid" && (
              <Text style={styles.hint}>
                {isOnlyDigits(form.username) ? USERNAME_ONLY_DIGITS : "3–20 characters: a–z, 0–9, dot, underscore."}
              </Text>
            )}
          </Field>

          <Field label="Bio">
            <TextInput
              value={form.bio}
              onChangeText={(v) => set("bio", v.slice(0, MAX_BIO))}
              maxLength={MAX_BIO}
              multiline
              numberOfLines={2}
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

          <Field label="Accent" sub="Colours your profile and card for everyone who visits.">
            <View style={styles.accents}>
              {ACCENTS.map((a) => {
                const on = a.id === accent;
                return (
                  <Pressable
                    key={a.id}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}
                    accessibilityState={{ selected: on }}
                    onPress={() => set("accentId", a.id)}
                    style={[styles.accentRing, on && styles.accentRingOn]}
                  >
                    <View style={[styles.accentDot, { backgroundColor: a.color }]}>
                      {on && <Check size={16} color={a.ink} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </Field>

          <Field label="Interests" sub="Topics you want more of. These shape your feed.">
            <View style={styles.chips}>
              {INTERESTS.map((interest) => {
                const on = form.interests.includes(interest);
                return (
                  <Pressable
                    key={interest}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => set("interests", toggleInterest(form.interests, interest))}
                    style={[styles.interest, on && styles.chipOn]}
                  >
                    <Text style={[styles.interestText, on && styles.chipTextOn]}>{interest}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Field>
        </View>
      </ScrollView>

      {/* Sticky save: the foot of the screen, over a fade from the background. */}
      <View style={[styles.saveBar, { paddingBottom: insets.bottom + 12 }]} pointerEvents="box-none">
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Gradient
            x2={0}
            y2={1}
            stops={[
              { offset: 0, color: palette.background, opacity: 0 },
              { offset: 0.5, color: palette.background, opacity: 1 },
              { offset: 1, color: palette.background, opacity: 1 },
            ]}
          />
        </View>
        {error && <Text style={styles.error}>{error}</Text>}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: pending, disabled: pending || uploading || bannerUploading || !formValid }}
          disabled={pending || uploading || bannerUploading || !formValid}
          onPress={() => void save()}
          style={({ pressed }) => [
            styles.save,
            (pending || uploading || bannerUploading || !formValid) && styles.busy,
            pressed && styles.pressed,
          ]}
        >
          {pending ? (
            <>
              <ActivityIndicator size="small" color={palette.accentInk} />
              <Text style={styles.saveText}>Saving…</Text>
            </>
          ) : (
            <Text style={styles.saveText}>Save changes</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

/** rounded-pill border border-border bg-surface px-3 py-1.5 text-xs font-semibold */
function Pill({
  label,
  icon,
  quiet,
  disabled,
  onPress,
}: {
  label: string;
  icon?: "x" | "camera" | "busy";
  quiet?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const colour = quiet ? palette.muted : palette.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, disabled && styles.pillDisabled, pressed && styles.pillPressed]}
    >
      {icon === "x" && <X size={12} color={colour} />}
      {icon === "camera" && <Camera size={13} color={colour} />}
      {icon === "busy" && <ActivityIndicator size="small" color={colour} />}
      <Text style={[styles.pillText, { color: colour }]}>{label}</Text>
    </Pressable>
  );
}

function Field({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  // mx-4 mt-3 flex gap-3 rounded-2xl border border-border bg-surface px-4 py-3
  cardRow: {
    marginHorizontal: 16,
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  cardRowPressed: { backgroundColor: palette.elevated, transform: [{ scale: 0.99 }] },
  // h-9 w-9 rounded-[11px] bg-accent/15
  cardRowIcon: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(163,230,53,0.15)" },
  cardRowWords: { flex: 1, minWidth: 0 },
  cardRowTitle: { fontFamily: family.bold, fontSize: 14, color: palette.foreground },
  cardRowSub: { fontFamily: family.normal, fontSize: 12, color: palette.muted },
  // px-5 pb-1 pt-1 text-sm text-muted
  lead: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 4, color: palette.muted, fontFamily: family.normal, fontSize: type.sm },
  // flex flex-col gap-6 px-5 pt-4
  body: { paddingHorizontal: 20, paddingTop: 16, gap: 24 },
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

  preview: { overflow: "hidden", borderRadius: 16, borderWidth: 1, borderColor: palette.border },
  // flex items-center gap-3 px-3 pb-3
  previewRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingBottom: 12 },
  // h-20 w-20 -mt-7 rounded-[24px] ring-4 ring-background: the ring is drawn
  // outside the 80px box on the web, so here the box grows by 8 and moves
  // up and left by 4 to keep the picture where the web puts it.
  photoRing: {
    width: 88,
    height: 88,
    marginTop: -32,
    marginLeft: -4,
    marginRight: -4,
    borderRadius: 28,
    borderWidth: 4,
    borderColor: palette.background,
    backgroundColor: palette.background,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  photo: { width: 80, height: 80, borderRadius: 24, overflow: "hidden" },
  photoBusy: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  pills: { flexDirection: "row", gap: 8, paddingTop: 4 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillDisabled: { opacity: 0.6 },
  pillPressed: { backgroundColor: palette.elevated },
  pillText: { fontFamily: family.semibold, fontSize: type.xs },

  // mb-1.5 block text-sm font-semibold
  label: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.sm, marginBottom: 6 },
  // mb-2 -mt-0.5 text-xs text-muted
  sub: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs, marginTop: -2, marginBottom: 8 },

  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  // ring-2 ring-accent ring-offset-2: outside the 40px box, so a 2px border
  // and 2px gap round it, pulled back by 4 so the row does not move.
  swatchRing: { margin: -4, padding: 2, borderRadius: 18, borderWidth: 2, borderColor: "transparent" },
  swatchRingOn: { borderColor: palette.accent },

  bannerActions: { flexDirection: "row", gap: 8, marginBottom: 12 },
  bannerNote: { marginTop: -4, marginBottom: 12, color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  presets: { gap: 12, paddingBottom: 4 },
  preset: { alignItems: "center", gap: 6 },
  // h-16 w-28 rounded-xl border-2
  presetArt: { width: 112, height: 64, overflow: "hidden", borderRadius: 12, borderWidth: 2, borderColor: palette.border },
  presetOn: {
    borderColor: palette.accent,
    shadowColor: "#a3e635",
    shadowOpacity: 0.6,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
  },
  presetLabel: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  presetLabelOn: { color: palette.foreground, fontFamily: family.semibold },

  // .input: min-height 3rem, radius 1rem, border, surface, 0.75rem 1rem, text-sm
  input: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  bio: { minHeight: 68, textAlignVertical: "top" },
  count: { marginTop: 4, textAlign: "right", color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  // flex items-center gap-2 rounded-xl border border-border bg-surface px-3
  userRow: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
  },
  prefix: { color: palette.faint, fontFamily: family.normal, fontSize: type.sm },
  userInput: { flex: 1, minWidth: 0, height: 48, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm },
  taken: { marginTop: 4, color: palette.danger, fontFamily: family.normal, fontSize: type.xs },
  hint: { marginTop: 4, color: palette.muted, fontFamily: family.normal, fontSize: type.xs },

  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  // rounded-lg border px-3 py-1.5 text-xs font-semibold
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
  // rounded-pill border px-3.5 py-1.5 text-sm font-medium, muted until picked
  interest: { borderRadius: 999, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 14, paddingVertical: 6 },
  interestText: { color: palette.muted, fontFamily: family.medium, fontSize: type.sm },

  accents: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  // outline 3px foreground, offset 2px: outside the 40px circle.
  accentRing: { margin: -5, padding: 2, borderRadius: 999, borderWidth: 3, borderColor: "transparent" },
  accentRingOn: { borderColor: palette.foreground },
  accentDot: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },

  // fixed inset-x-0 bottom px-5 pb-3 pt-4, over a fade from the background
  saveBar: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 16 },
  // mb-2 rounded-lg bg-danger/10 px-3 py-2 text-center text-xs text-danger
  error: {
    marginBottom: 8,
    overflow: "hidden",
    borderRadius: 8,
    backgroundColor: "rgba(255,69,69,0.1)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    textAlign: "center",
    color: palette.danger,
    fontFamily: family.normal,
    fontSize: type.xs,
  },
  // h-13 w-full rounded-pill bg-accent py-4 text-base font-bold
  save: {
    height: 52,
    flexDirection: "row",
    gap: 8,
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  busy: { opacity: 0.5 },
  pressed: { transform: [{ scale: 0.98 }] },
  saveText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.base },
});
