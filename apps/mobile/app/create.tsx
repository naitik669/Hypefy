import { useCallback, useRef, useState } from "react";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { acceptCaptionEdit, tagCounter, TAG_LIMIT_MESSAGE } from "@hypefy/core/caption-tags";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import {
  CameraView,
  useCameraPermissions,
  type CameraType,
  type CameraCapturedPicture,
} from "expo-camera";
import { ArrowLeft, Images, Plus, SwitchCamera, X } from "lucide-react-native";
import { supabase } from "@/supabase";
import { MAX_PHOTOS, publishPhotos } from "@/create/post";
import { mergePicks, preparePhoto, type Picked, type Render } from "@/create/photo-prep";
import { base, palette, type, family, radius } from "@/theme";

/**
 * Taking a photo and posting it — the phone's first creation flow.
 *
 * The web's audit named this as the biggest native payoff after video:
 * the WebView could not read the camera permission state, and worked
 * around a 3x zoom crop with `resizeMode: "none"`. Neither problem
 * exists here, because the camera is the platform's.
 *
 * Permission is asked for ON THE SCREEN, not at launch: a phone that
 * demands the camera before showing anything is one people refuse. If it
 * is denied the screen says what that means and offers Settings, rather
 * than showing a black rectangle.
 *
 * Photos come from the camera or the gallery (up to ten, as the web's
 * composer), and every one is made ready the way the web makes it: fitted
 * inside the same 2048px box, a grid thumbnail beside it, and checked
 * against photos taken down before anything uploads (create/photo-prep.ts,
 * create/post.ts publishPhotos). The order is the order picked; a photo can
 * be removed but not dragged, which the web can do and this cannot yet.
 *
 * **Video is NOT captured here yet**, even though expo-camera can: a Shot
 * needs a trim, a poster frame and an upload that survives the app being
 * backgrounded, and a record button that produced an untrimmed clip with
 * no thumbnail would be worse than no record button.
 */

/**
 * The camera's own quality for a capture. The photo is then fitted and
 * re-encoded like any gallery pick (photo-prep.ts), so this only keeps the
 * file the manipulator reads from reasonable.
 */
const CAPTURE_QUALITY = 0.9;

/** A picked or captured photo rendered at a size, as bytes. */
const render: Render = async (uri, size, format, quality) => {
  const context = ImageManipulator.manipulate(uri);
  context.resize(size);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({
    format: format === "png" ? SaveFormat.PNG : SaveFormat.JPEG,
    compress: quality,
  });
  // Bytes, not a file object: supabase-js uploads zero bytes from a React
  // Native file object and reports success.
  const res = await fetch(saved.uri);
  return res.arrayBuffer();
};

type Stage =
  | { kind: "camera" }
  | { kind: "review"; photos: Picked[] }
  | { kind: "posting"; photos: Picked[] };

export default function Create() {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>("back");
  const [stage, setStage] = useState<Stage>({ kind: "camera" });
  const [caption, setCaption] = useState("");
  const [error, setError] = useState<string | null>(null);
  const camera = useRef<CameraView>(null);

  const photos = stage.kind === "camera" ? [] : stage.photos;

  const take = useCallback(async () => {
    setError(null);
    const shot: CameraCapturedPicture | undefined = await camera.current?.takePictureAsync({
      quality: CAPTURE_QUALITY,
    });
    if (!shot) {
      setError("The camera did not return a photo. Try again.");
      return;
    }
    const picked: Picked = { uri: shot.uri, width: shot.width, height: shot.height };
    setStage((s) => ({ kind: "review", photos: s.kind === "camera" ? [picked] : [...s.photos, picked].slice(0, MAX_PHOTOS) }));
  }, []);

  /** The gallery, for as many as are left of the ten. */
  const pick = useCallback(async () => {
    setError(null);
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      setError(`Up to ${MAX_PHOTOS} photos in a post.`);
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: room,
      orderedSelection: true,
      quality: 1,
    });
    if (result.canceled || !result.assets.length) return;
    const added = result.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
    setStage({ kind: "review", photos: mergePicks(photos, added) });
  }, [photos]);

  const remove = useCallback((index: number) => {
    setStage((s) => {
      if (s.kind !== "review") return s;
      const left = s.photos.filter((_, i) => i !== index);
      return left.length ? { kind: "review", photos: left } : { kind: "camera" };
    });
  }, []);

  const onCaption = useCallback((next: string) => {
    setCaption((prev) => {
      const { text, refused } = acceptCaptionEdit(prev, next);
      setError(refused ? TAG_LIMIT_MESSAGE : null);
      return text;
    });
  }, []);

  const post = useCallback(async () => {
    if (stage.kind !== "review") return;
    const picked = stage.photos;
    setError(null);
    setStage({ kind: "posting", photos: picked });

    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError || !data.user) {
        router.replace("/");
        return;
      }
      const prepared = [];
      for (const p of picked) prepared.push(await preparePhoto(p, render));
      const result = await publishPhotos(supabase as never, { userId: data.user.id, caption, photos: prepared });
      if ("error" in result) {
        setError(result.error);
        // Back to the review with every photo kept: they are the one thing
        // that cannot be recovered.
        setStage({ kind: "review", photos: picked });
        return;
      }
      // Home, where it will be at the top. `replace` rather than `push`:
      // going back to a review holding photos that have been posted is a
      // way to post them twice.
      router.replace("/home");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not post that.");
      setStage({ kind: "review", photos: picked });
    }
  }, [stage, caption]);

  if (!permission) {
    return (
      <View style={[base.screen, base.centre]}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[base.screen, base.centre, { paddingTop: insets.top }]}>
        <Text style={base.title}>Hypefy needs the camera</Text>
        <Text style={[base.body, styles.gap]}>
          {permission.canAskAgain
            ? "To take a photo for a post, Hypefy needs permission to use the camera."
            : "Camera access is turned off for Hypefy. You can turn it back on in your phone's settings."}
        </Text>
        {permission.canAskAgain && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Allow the camera"
            style={styles.primary}
            onPress={() => void requestPermission()}
          >
            <Text style={styles.primaryText}>Allow the camera</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.secondary}
          onPress={() => router.back()}
        >
          <Text style={styles.secondaryText}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  if (stage.kind === "camera") {
    return (
      <View style={styles.full}>
        <CameraView ref={camera} style={styles.full} facing={facing} />
        <View style={[styles.topRow, { paddingTop: insets.top + 8 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close the camera"
            hitSlop={10}
            onPress={() => router.back()}
            style={styles.round}
          >
            <X size={22} color={palette.foreground} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={facing === "back" ? "Switch to the front camera" : "Switch to the back camera"}
            hitSlop={10}
            onPress={() => setFacing((f) => (f === "back" ? "front" : "back"))}
            style={styles.round}
          >
            <SwitchCamera size={22} color={palette.foreground} />
          </Pressable>
        </View>

        {error && <Text style={[styles.error, { bottom: insets.bottom + 140 }]}>{error}</Text>}

        {/* What to make, as the web's create screen switches modes. */}
        <View style={[styles.modeRow, { bottom: insets.bottom + 128 }]}>
          <View accessibilityRole="tab" accessibilityState={{ selected: true }} style={[styles.mode, styles.modeOn]}>
            <Text style={styles.modeText}>Post</Text>
          </View>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: false }}
            accessibilityLabel="Shot"
            onPress={() => router.replace("/create-shot")}
            style={styles.mode}
          >
            <Text style={styles.modeText}>Shot</Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: false }}
            accessibilityLabel="Show"
            onPress={() => router.replace("/create-show")}
            style={styles.mode}
          >
            <Text style={styles.modeText}>Show</Text>
          </Pressable>
        </View>

        <View style={[styles.shutterRow, { paddingBottom: insets.bottom + 32 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose from your photos"
            hitSlop={10}
            onPress={() => void pick()}
            style={[styles.round, styles.gallery]}
          >
            <Images size={22} color={palette.foreground} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take a photo"
            onPress={() => void take()}
            style={({ pressed }) => [styles.shutter, pressed && styles.shutterDown]}
          >
            <View style={styles.shutterInner} />
          </Pressable>
        </View>
      </View>
    );
  }

  const busy = stage.kind === "posting";

  return (
    <KeyboardAvoidingView
      style={base.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to the camera"
          hitSlop={10}
          disabled={busy}
          onPress={() => setStage({ kind: "camera" })}
          style={styles.back}
        >
          <ArrowLeft size={22} color={palette.foreground} />
        </Pressable>
        <Text style={styles.barTitle}>New post</Text>
        <View style={styles.back} />
      </View>

      {photos[0] && (
        <Image
          source={{ uri: photos[0].uri }}
          style={styles.preview}
          resizeMode="cover"
          accessibilityLabel="Your first photo, the post's cover"
        />
      )}

      <ScrollView horizontal contentContainerStyle={styles.strip} showsHorizontalScrollIndicator={false}>
        {photos.map((p, i) => (
          <View key={`${p.uri}-${i}`} style={styles.tile}>
            <Image source={{ uri: p.uri }} style={styles.tileImage} accessibilityLabel={`Photo ${i + 1}`} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove photo ${i + 1}`}
              hitSlop={8}
              disabled={busy}
              onPress={() => remove(i)}
              style={styles.tileRemove}
            >
              <X size={12} color={palette.foreground} />
            </Pressable>
          </View>
        ))}
        {photos.length < MAX_PHOTOS && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add photos"
            disabled={busy}
            onPress={() => void pick()}
            style={[styles.tile, styles.addTile]}
          >
            <Plus size={20} color={palette.muted} />
          </Pressable>
        )}
      </ScrollView>
      <Text style={styles.count}>
        {photos.length}/{MAX_PHOTOS} photos · {tagCounter(caption)}
      </Text>

      <View style={styles.composer}>
        {error && <Text style={styles.composerError}>{error}</Text>}
        <TextInput
          accessibilityLabel="Caption"
          placeholder="Say something about it…"
          placeholderTextColor={palette.faint}
          value={caption}
          onChangeText={onCaption}
          editable={!busy}
          multiline
          style={styles.input}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Post"
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          onPress={() => void post()}
          style={({ pressed }) => [styles.primary, busy && styles.busy, pressed && styles.pressed]}
        >
          {busy ? (
            <ActivityIndicator color={palette.accentInk} />
          ) : (
            <Text style={styles.primaryText}>Post</Text>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: "#000000" },

  topRow: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  round: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },

  shutterRow: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", flexDirection: "row" },
  gallery: { position: "absolute", left: 32 },
  shutter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: palette.foreground,
    alignItems: "center",
    justifyContent: "center",
  },
  shutterDown: { opacity: 0.7 },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: palette.foreground,
  },

  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  back: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  barTitle: { color: palette.foreground, fontFamily: family.bold, fontSize: type.base },

  preview: { width: "100%", aspectRatio: 1, backgroundColor: palette.elevated },
  strip: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  tile: { width: 64, height: 64, borderRadius: 12, overflow: "hidden", backgroundColor: palette.elevated },
  tileImage: { width: "100%", height: "100%" },
  tileRemove: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  addTile: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: palette.border },
  count: { paddingHorizontal: 16, paddingTop: 6, color: palette.faint, fontFamily: family.normal, fontSize: type.xs },

  composer: { padding: 16, gap: 12 },
  input: {
    minHeight: 80,
    maxHeight: 160,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
  },
  composerError: { color: palette.danger, fontFamily: family.normal, fontSize: type.xs },

  primary: {
    marginTop: 8,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
    paddingHorizontal: 22,
    minWidth: 140,
    alignSelf: "center",
  },
  busy: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }] },
  primaryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },

  secondary: { marginTop: 10, minHeight: 44, justifyContent: "center", paddingHorizontal: 22 },
  secondaryText: { color: palette.muted, fontFamily: family.medium, fontSize: type.sm },

  error: {
    position: "absolute",
    left: 24,
    right: 24,
    color: palette.danger,
    fontFamily: family.medium,
    fontSize: type.sm,
    textAlign: "center",
  },
  gap: { marginTop: 10 },
  modeRow: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
  },
  mode: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 999 },
  modeOn: { backgroundColor: "rgba(255,255,255,0.10)" },
  modeText: { color: palette.foreground, fontSize: type.sm, fontFamily: family.semibold },
});
