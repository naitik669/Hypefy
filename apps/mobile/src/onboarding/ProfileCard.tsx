import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { Camera, Link2, Plus } from "lucide-react-native";
import { LINK_PROBLEM, SIGNUP_BIO_MAX, SIGNUP_NAME_MAX, signupLink } from "@hypefy/core/signup-flow";
import { usernameFromName } from "@hypefy/core/username-seed";
import { Avatar } from "@/avatar";
import { hslToHex } from "@/avatar-color";
import { Field, LongField } from "@/auth/flow/Field";
import { NameIdeas } from "@/auth/flow/NameIdeas";
import { Gradient } from "@/onboarding/motion";
import type { SetupForm } from "@/onboarding/setup";
import type { useUsernameCheck } from "@/onboarding/useUsernameCheck";
import { family, palette } from "@/theme";

/**
 * The profile being made, as the web's onboarding/ProfileCard.tsx. The web's
 * big card, for the desktop's left panel, has no place on a phone.
 */

export type ProfileForm = Omit<SetupForm, "username">;
export type PictureKind = "avatar" | "banner";
type Name = ReturnType<typeof useUsernameCheck>;
type Set = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) => void;

/** Their banner, or their colour until there is one. */
function Banner({ form }: { form: ProfileForm }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Gradient
        x2={1}
        y2={1}
        stops={[
          { offset: 0, color: hslToHex(form.avatarHue, 45, 46), opacity: 1 },
          { offset: 1, color: hslToHex((form.avatarHue + 36) % 360, 45, 34), opacity: 1 },
        ]}
      />
      {!!form.bannerUrl && <Image source={{ uri: form.bannerUrl }} contentFit="cover" style={StyleSheet.absoluteFill} />}
    </View>
  );
}

function Face({ form, username, size }: { form: ProfileForm; username: string; size: number }) {
  return <Avatar name={form.displayName.trim() || username} hue={form.avatarHue} src={form.avatarUrl} size={size} />;
}

/** The card so far, small: the top of "More about you". */
export function SmallProfile({ form, username }: { form: ProfileForm; username: string }) {
  return (
    <View style={styles.small}>
      <View style={styles.smallBanner}><Banner form={form} /></View>
      <View style={styles.smallRow}>
        <View style={styles.smallFace}><Face form={form} username={username} size={56} /></View>
        <View style={styles.smallWho}>
          <Text numberOfLines={1} style={styles.smallName}>{form.displayName}</Text>
          <Text style={styles.smallWords}>{[`@${username}`, form.pronouns, ...form.tags].filter(Boolean).join(" · ")}</Text>
        </View>
      </View>
    </View>
  );
}

/** The profile, changed right where it shows. */
export function EditCard({
  form,
  uploading,
  onPick,
  name,
  set,
  linkBad,
  onLinkBad,
  onNameEdit,
}: {
  form: ProfileForm;
  uploading: PictureKind | null;
  onPick: (kind: PictureKind) => void;
  name: Name;
  set: Set;
  linkBad: boolean;
  onLinkBad: (bad: boolean) => void;
  onNameEdit: () => void;
}) {
  const [using, setUsing] = useState(false);
  const icon = (kind: PictureKind, color: string) =>
    uploading === kind ? <ActivityIndicator size="small" color={color} /> : <Camera size={20} strokeWidth={2.2} color={color} />;
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={form.bannerUrl ? "Change banner" : "Add a banner"}
        disabled={!!uploading}
        onPress={() => onPick("banner")}
        style={styles.banner}
      >
        <Banner form={form} />
        <View style={styles.bannerCamera}>{icon("banner", palette.foreground)}</View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={form.avatarUrl ? "Change photo" : "Add a photo"}
        disabled={!!uploading}
        onPress={() => onPick("avatar")}
        style={styles.face}
      >
        <Face form={form} username={name.username} size={100} />
        <View style={styles.faceCamera}>
          <View style={styles.faceCameraIn}>{icon("avatar", palette.accentInk)}</View>
        </View>
      </Pressable>
      <View style={styles.rows}>
        <TextInput
          accessibilityLabel="Name"
          placeholder="Your name"
          placeholderTextColor="#a0a0a0"
          autoComplete="name"
          maxLength={SIGNUP_NAME_MAX}
          value={form.displayName}
          onChangeText={(v) => set("displayName", v.slice(0, SIGNUP_NAME_MAX))}
          onFocus={() => setUsing(true)}
          // Nobody who came straight through Google has claimed a name yet,
          // so offer one made from this.
          onBlur={() => {
            setUsing(false);
            const guess = name.username ? "" : usernameFromName(form.displayName);
            if (guess) name.change(guess, 0);
          }}
          cursorColor="#a3e635"
          selectionColor="#a3e635"
          style={[styles.name, using && styles.nameUsing]}
        />
        <UsernameRow name={name} onEdit={onNameEdit} />
        <Optional icon={<Plus size={18} color="#cfcfcf" />} prompt="Add a line about you" filled={!!form.bio}>
          {(autoFocus) => <LongField label="Bio" placeholder="What are you about?" autoFocus={autoFocus} max={SIGNUP_BIO_MAX} value={form.bio} onChange={(v) => set("bio", v)} />}
        </Optional>
        <Optional icon={<Link2 size={18} color="#cfcfcf" />} prompt="Add a link" filled={!!form.link}>
          {(autoFocus) => (
            <Field
              label="Link"
              placeholder="yoursite.com"
              keyboardType="url"
              autoComplete="url"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus={autoFocus}
              value={form.link}
              onChange={(v) => {
                set("link", v);
                onLinkBad(false);
              }}
              onBlur={() => onLinkBad(!signupLink(form.link).ok)}
              error={linkBad ? LINK_PROBLEM : null}
            />
          )}
        </Optional>
      </View>
    </View>
  );
}

/** A line that can be left out: a row that says what it is for, and the field itself once it is tapped. */
function Optional({ icon, prompt, filled, children }: { icon: ReactNode; prompt: string; filled: boolean; children: (autoFocus: boolean) => ReactNode }) {
  const [tapped, setTapped] = useState(false);
  // Open for good once it has something in it: folding it away on blur would
  // move the row below out from under the finger that is tapping it.
  const [open] = useState(filled);
  if (open || tapped) return children(tapped);
  return (
    <Pressable accessibilityRole="button" onPress={() => setTapped(true)} style={styles.optional}>
      {icon}
      <Text style={styles.prompt}>{prompt}</Text>
      <Text style={styles.optionalNote}>Optional</Text>
    </Pressable>
  );
}

/** "@maya" with a way to change it. The field is there from the start only while there is no name to show. */
function UsernameRow({ name, onEdit }: { name: Name; onEdit: () => void }) {
  const [editing, setEditing] = useState(false);
  /** The good name being changed, to go back to. */
  const [kept, setKept] = useState<string | null>(null);
  const settled = name.ready || name.status === "checking";

  if (!editing && settled) {
    return (
      <View style={styles.user}>
        <Text numberOfLines={1} style={styles.userName}>@{name.username}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setKept(name.username);
            setEditing(true);
          }}
          style={styles.button}
        >
          <Text style={styles.buttonText}>Change username</Text>
        </Pressable>
      </View>
    );
  }

  const changed = name.username !== kept;
  return (
    <View style={styles.change}>
      <Field
        label={kept ? "New username" : "Username"}
        prefix="@"
        placeholder="@yourname"
        autoComplete="username-new"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoFocus={editing && !!kept}
        value={name.username}
        onChange={(v) => {
          setEditing(true);
          name.change(v);
          onEdit();
        }}
        error={name.problem}
        ok={name.ready && changed}
        note={name.ready && changed ? "It's yours if you want it." : null}
      />
      <NameIdeas name={name} />
      {editing && (
        <View style={styles.choices}>
          {changed && !name.problem && (
            <Pressable accessibilityRole="button" disabled={!name.ready} onPress={() => setEditing(false)} style={[styles.button, styles.half, name.ready ? styles.use : styles.useOff]}>
              <Text numberOfLines={1} style={[styles.buttonText, { color: name.ready ? palette.accentInk : "#a6a6a6" }]}>
                {name.username ? `Use @${name.username}` : "Use this name"}
              </Text>
            </Pressable>
          )}
          {kept && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (changed) name.change(kept, 0);
                setEditing(false);
              }}
              style={[styles.button, styles.half]}
            >
              <Text numberOfLines={1} style={styles.buttonText}>Keep @{kept}</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { overflow: "hidden", borderRadius: 28, backgroundColor: "#161616" },
  banner: { height: 132 },
  bannerCamera: { position: "absolute", right: 12, top: 12, width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "#0a0a0aa6" },
  face: { alignSelf: "flex-start", marginLeft: 16, marginTop: -54, borderRadius: 37, backgroundColor: "#161616", padding: 5 },
  faceCamera: { position: "absolute", right: -10, bottom: -6, borderRadius: 18, backgroundColor: "#161616", padding: 4 },
  faceCameraIn: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: palette.accent },
  rows: { gap: 8, padding: 12 },
  name: {
    height: 56,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: "#2a2a2a",
    paddingHorizontal: 12,
    paddingVertical: 0,
    color: palette.foreground,
    fontFamily: family.extrabold,
    fontSize: 28,
    letterSpacing: -0.84,
    includeFontPadding: false,
  },
  nameUsing: { borderColor: "#ffffff" },
  user: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingLeft: 12 },
  userName: { flexShrink: 1, color: "#cfcfcf", fontFamily: family.semibold, fontSize: 15 },
  button: { height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "#272727", paddingHorizontal: 16 },
  buttonText: { color: palette.foreground, fontFamily: family.bold, fontSize: 14 },
  change: { gap: 10 },
  choices: { flexDirection: "row", gap: 8 },
  half: { flex: 1, minWidth: 0, paddingHorizontal: 12 },
  use: { backgroundColor: palette.accent },
  useOff: { backgroundColor: "#2a2a2a" },
  optional: { height: 52, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, backgroundColor: "#272727", paddingHorizontal: 14 },
  prompt: { flex: 1, color: "#cfcfcf", fontFamily: family.semibold, fontSize: 15 },
  optionalNote: { color: "#b4b4b4", fontFamily: family.semibold, fontSize: 13 },

  small: { overflow: "hidden", borderRadius: 22, backgroundColor: "#161616" },
  smallBanner: { height: 64 },
  smallRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingBottom: 12 },
  smallFace: { marginTop: -24, borderRadius: 22, backgroundColor: "#161616", padding: 4 },
  smallWho: { flex: 1, minWidth: 0, paddingTop: 8 },
  smallName: { color: palette.foreground, fontFamily: family.extrabold, fontSize: 17, lineHeight: 22 },
  smallWords: { color: "#cfcfcf", fontFamily: family.semibold, fontSize: 13, lineHeight: 18 },
});
