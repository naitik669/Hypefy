import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { fromAsset, fromParams, type HandoffParams } from "@/create/handoff";
import * as ImagePicker from "expo-image-picker";
import * as VideoThumbnails from "expo-video-thumbnails";
import * as FileSystem from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { VideoView, useVideoPlayer, type VideoPlayer } from "expo-video";
import { Clock, Globe, X } from "lucide-react-native";
import { SHOW_LIFETIMES, type ShowAudience, type ShowLifetime } from "@hypefy/core/show-audience";
import { MAX_SHOW_SECS } from "@hypefy/core/shot-trim";
import { acceptCaptionEdit, TAG_LIMIT_MESSAGE } from "@hypefy/core/caption-tags";
import { UPLOAD_MAX_EDGE, UPLOAD_QUALITY, fitWithin } from "@hypefy/core/upload-size";
import { tolerate } from "@hypefy/core/query";
import type { Session } from "@supabase/supabase-js";
import { supabase, supabaseAnonKey } from "@/supabase";
import { hashOf, type Render } from "@/create/photo-prep";
import { preparePoster, type GrabFrame, type UploadVideo } from "@/create/shot";
import { publishPhoneShow, showFailureMessage, showProblem, type PickedShow, type ShowMedia } from "@/create/show";
import { HypeIcon } from "@/glyphs";
import { base, palette, type, family, radius } from "@/theme";

/**
 * A Show from the phone's gallery: a photo or a clip, a caption, how long
 * it stays up, and one of the web's two share buttons, Your Show or Hype
 * buddies. The web's ShotPreview in Show mode, in the same words.
 *
 * What the web has that this does not yet is listed in create/show.ts.
 */

const render: Render = async (uri, size, format, quality) => {
  const context = ImageManipulator.manipulate(uri);
  context.resize(size);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({
    format: format === "png" ? SaveFormat.PNG : SaveFormat.JPEG,
    compress: quality,
  });
  const res = await fetch(saved.uri);
  return res.arrayBuffer();
};

const grab: GrabFrame = async (uri, secs) => {
  const frame = await VideoThumbnails.getThumbnailAsync(uri, { time: Math.round(secs * 1000), quality: 1 });
  return { uri: frame.uri, width: frame.width, height: frame.height };
};

/** Streamed from disk to the signed URL, with supabase-js's headers (as create-shot). */
const uploadVideo: UploadVideo = async (signedUrl, uri, contentType) => {
  try {
    // Without a session the signed URL still works; the header is a courtesy.
    const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
    const res = await FileSystem.uploadAsync(signedUrl, uri, {
      httpMethod: "PUT",
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        "content-type": contentType,
        "x-upsert": "false",
        "cache-control": "max-age=3600",
        apikey: supabaseAnonKey,
        ...(session ? { authorization: `Bearer ${session.access_token}` } : {}),
      },
    });
    return res.status >= 200 && res.status < 300 ? { ok: true } : { ok: false, error: `Upload failed (${res.status}).` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Upload failed." };
  }
};

/** Moves the player; see create-shot.tsx for why this is a function. */
function seek(player: VideoPlayer, secs: number): void {
  player.currentTime = secs;
}

type Picked = PickedShow & { width: number; height: number; duration: number };

export default function CreateShow() {
  const insets = useSafeAreaInsets();
  /*
   * What the create screen handed over (a photo just taken, or a pick),
   * read once, as the screen's starting state. Nothing handed over opens
   * the gallery instead, as before the create screen existed.
   */
  const params = useLocalSearchParams<Record<keyof HandoffParams, string>>();
  const [handed] = useState(() => fromParams(params));
  const handedProblem = handed ? showProblem(handed) : null;
  const [picked, setPicked] = useState<Picked | null>(() => (handed && !handedProblem ? handed : null));
  const [caption, setCaption] = useState("");
  const [lifetime, setLifetime] = useState<ShowLifetime>(24);
  const [busy, setBusy] = useState<ShowAudience | null>(null);
  const [error, setError] = useState<string | null>(handedProblem);

  /** A photo or clip for the Show, from the gallery or handed over by the create screen. */
  const accept = useCallback((next: Picked) => {
    const problem = showProblem(next);
    if (problem) {
      setError(problem);
      setPicked(null);
      return;
    }
    setError(null);
    setPicked(next);
  }, []);

  const pick = useCallback(async () => {
    setError(null);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      allowsMultipleSelection: false,
      quality: 1,
    });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) {
      router.back();
      return;
    }
    accept(fromAsset(asset));
  }, [accept]);

  const onCaption = useCallback((next: string) => {
    setCaption((prev) => {
      const { text, refused } = acceptCaptionEdit(prev, next);
      setError(refused ? TAG_LIMIT_MESSAGE : null);
      return text;
    });
  }, []);

  // The gallery opens on arrival when nothing was handed over. From a
  // timer, so the picker is a callback and not part of the effect's own
  // render; the cleanup means Strict Mode's second run opens it once.
  useEffect(() => {
    if (handed) return;
    const timer = setTimeout(() => void pick(), 0);
    return () => clearTimeout(timer);
  }, [handed, pick]);

  const publish = useCallback(
    async (room: ShowAudience) => {
      if (!picked || busy) return;
      setBusy(room);
      setError(null);
      try {
        const { data, error: authError } = await supabase.auth.getUser();
        if (authError || !data.user) {
          router.replace("/");
          return;
        }
        let media: ShowMedia;
        if (picked.isVideo) {
          const video = { uri: picked.uri, mime: picked.mime, size: picked.size, duration: picked.duration };
          media = { kind: "video", video, poster: await preparePoster(video, null, grab, render) };
        } else {
          const size = fitWithin(picked.width, picked.height, UPLOAD_MAX_EDGE);
          media = {
            kind: "photo",
            bytes: await render(picked.uri, size, "jpeg", UPLOAD_QUALITY),
            hash: await hashOf(picked.uri, render),
          };
        }
        const result = await publishPhoneShow(supabase as never, {
          userId: data.user.id,
          media,
          caption,
          audience: room,
          lifetimeHours: lifetime,
          upload: uploadVideo,
        });
        if (!result.ok) {
          // The picture and the caption stay, so trying again is one tap.
          setError(showFailureMessage(result.reason));
          setBusy(null);
          return;
        }
        router.replace("/home");
      } catch {
        setError(showFailureMessage("upload"));
        setBusy(null);
      }
    },
    [picked, busy, caption, lifetime],
  );

  if (!picked) {
    return (
      <View style={[base.screen, base.centre, { paddingTop: insets.top }]}>
        {error ? (
          <>
            <Text style={[base.body, styles.gap]}>{error}</Text>
            <Pressable accessibilityRole="button" style={styles.retry} onPress={() => void pick()}>
              <Text style={styles.retryText}>Choose another</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => router.back()}>
              <Text style={styles.secondaryText}>Go back</Text>
            </Pressable>
          </>
        ) : (
          <ActivityIndicator color={palette.accent} />
        )}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.full} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {picked.isVideo ? (
        <ShowClip uri={picked.uri} />
      ) : (
        <Image source={{ uri: picked.uri }} style={styles.full} resizeMode="cover" accessibilityLabel="Your Show" />
      )}

      <View style={[styles.topRow, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose another"
          hitSlop={10}
          disabled={!!busy}
          onPress={() => void pick()}
          style={styles.round}
        >
          <X size={22} color={palette.foreground} />
        </Pressable>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
        {error && <Text style={styles.error}>{error}</Text>}
        <TextInput
          value={caption}
          onChangeText={onCaption}
          placeholder="Say something… use #hashtags"
          placeholderTextColor="rgba(255,255,255,0.45)"
          multiline
          editable={!busy}
          style={styles.caption}
          accessibilityLabel="Caption"
        />

        {/* How long it stays up; expires_at is computed from this by a trigger. */}
        <View style={styles.lifetimes}>
          <Clock size={13} color="rgba(255,255,255,0.4)" />
          {SHOW_LIFETIMES.map((h) => (
            <Pressable
              key={h}
              accessibilityRole="button"
              accessibilityState={{ selected: lifetime === h }}
              accessibilityLabel={`Stays up ${h} hours`}
              disabled={!!busy}
              onPress={() => setLifetime(h)}
              style={[styles.lifetime, lifetime === h ? styles.lifetimeOn : styles.lifetimeOff]}
            >
              <Text style={[styles.lifetimeText, lifetime === h && styles.lifetimeTextOn]}>{h}h</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.share}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Your Show"
            disabled={!!busy}
            onPress={() => void publish("everyone")}
            style={[styles.shareButton, styles.shareWhite, !!busy && styles.dim]}
          >
            <Globe size={15} color="#000" />
            <Text style={styles.shareTextDark}>{busy === "everyone" ? "Posting…" : "Your Show"}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hype buddies"
            disabled={!!busy}
            onPress={() => void publish("hypers")}
            style={[styles.shareButton, styles.shareLime, !!busy && styles.dim]}
          >
            <HypeIcon size={15} color="#000" fill="#000" />
            <Text style={styles.shareTextDark}>{busy === "hypers" ? "Posting…" : "Hype buddies"}</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

/** The clip as the viewer will play it: from the start, at most 30 seconds, on a loop. */
function ShowClip({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = false;
    p.play();
  });
  useEffect(() => {
    const timer = setInterval(() => {
      if (player.currentTime >= MAX_SHOW_SECS) seek(player, 0);
    }, 250);
    return () => clearInterval(timer);
  }, [player]);
  return <VideoView player={player} style={styles.full} contentFit="cover" nativeControls={false} />;
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: "#000" },
  topRow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    paddingHorizontal: 16,
  },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  bottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 24,
    backgroundColor: "rgba(0,0,0,0.35)",
    gap: 10,
  },
  caption: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: palette.foreground,
    fontSize: type.sm,
    fontFamily: family.normal,
    maxHeight: 120,
  },
  lifetimes: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4 },
  lifetime: { height: 28, paddingHorizontal: 10, borderRadius: radius.pill, justifyContent: "center" },
  lifetimeOn: { backgroundColor: "#fff" },
  lifetimeOff: { borderWidth: 1, borderColor: "rgba(255,255,255,0.25)" },
  lifetimeText: { fontSize: 11, fontFamily: family.bold, color: "rgba(255,255,255,0.7)" },
  lifetimeTextOn: { color: "#000" },
  share: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  shareButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
  },
  shareWhite: { backgroundColor: "#fff" },
  shareLime: { backgroundColor: palette.accent },
  shareTextDark: { color: "#000", fontSize: type.sm, fontFamily: family.bold },
  dim: { opacity: 0.6 },
  error: { color: palette.danger, fontSize: type.sm, fontFamily: family.normal, textAlign: "center" },
  retry: {
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
  },
  retryText: { color: palette.accentInk, fontSize: type.base, fontFamily: family.semibold },
  secondary: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 20 },
  secondaryText: { color: palette.muted, fontSize: type.base, fontFamily: family.medium },
  gap: { marginTop: 10, marginBottom: 6, textAlign: "center", paddingHorizontal: 24 },
});
