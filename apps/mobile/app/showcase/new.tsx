import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as VideoThumbnails from "expo-video-thumbnails";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import Svg, { Path } from "react-native-svg";
import { Upload } from "lucide-react-native";
import type { Session } from "@supabase/supabase-js";
import { tolerate } from "@hypefy/core/query";
import { UPLOAD_MAX_EDGE, UPLOAD_QUALITY, fitWithin } from "@hypefy/core/upload-size";
import { PHOSPHOR_PATHS, PHOSPHOR_VIEW_BOX } from "@/phosphor-paths";
import { supabase, supabaseAnonKey } from "@/supabase";
import { SettingsHeader } from "@/settings/Header";
import { hashOf, type Render } from "@/create/photo-prep";
import type { UploadVideo } from "@/create/shot";
import {
  NAME_MAX,
  createBoard,
  loadMakeable,
  orderOf,
  togglePick,
  uploadId,
  uploadProblem,
  type Pick,
  type Tile,
  type UploadFile,
} from "@/showcase/make";
import { family, palette } from "@/theme";

/**
 * New Showcase: the web's /showcase/new (ShowcaseEditor). Name (40
 * characters), "Add anything" or "N chosen" with an Upload pill, then
 * everything of yours three across: uploads first, then Shots, then Shows.
 * A tap adds it to the end of the board and puts its place on it as a lime
 * number; a second tap takes it out. Create Showcase sits in a bar at the
 * foot and opens the board when it's made. src/showcase/make.ts does the
 * work and says what differs from the web.
 *
 * Forced by the platform: the web's toasts are a strip above the Create bar
 * (the phone has no toast), and a clip with no still draws the Showcase
 * glyph (ShowcaseRail says why).
 */

function Television({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox={PHOSPHOR_VIEW_BOX}>
      {PHOSPHOR_PATHS.Television.fill.map((d) => (
        <Path key={d} d={d} fill={palette.faint} />
      ))}
    </Svg>
  );
}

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

async function preparePhoto(file: UploadFile): Promise<{ bytes: ArrayBuffer; hash: string | null }> {
  const size = fitWithin(file.width, file.height, UPLOAD_MAX_EDGE);
  return { bytes: await render(file.uri, size, "jpeg", UPLOAD_QUALITY), hash: await hashOf(file.uri, render) };
}

/** Streamed from disk to the signed URL, with supabase-js's headers (as create-show). */
const uploadVideo: UploadVideo = async (signedUrl, uri, contentType) => {
  try {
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

/** A still for a chosen clip, or null for the glyph. */
async function stillOf(uri: string): Promise<string | null> {
  try {
    return (await VideoThumbnails.getThumbnailAsync(uri, { time: 100, quality: 0.6 })).uri;
  } catch {
    return null;
  }
}

function TileView({
  thumb,
  order,
  size,
  onPress,
}: {
  thumb: string | null;
  order: number;
  size: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: order > 0 }}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, { width: size, height: size }, pressed && styles.tilePressed]}
    >
      {thumb ? (
        <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.centre]}>
          <Television size={22} />
        </View>
      )}
      {/* ring-2 ring-accent: drawn inside, as Tailwind's ring sits on the edge. */}
      {order > 0 && <View pointerEvents="none" style={styles.ring} />}
      {/* The NUMBER, not a tick: the order things play in is the point of a board. */}
      {order > 0 && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{order}</Text>
        </View>
      )}
    </Pressable>
  );
}

export default function NewShowcase() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [userId, setUserId] = useState<string | null>(null);
  const [tiles, setTiles] = useState<Tile[] | null>(null);
  const [title, setTitle] = useState("");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let dropped = false;
    void (async () => {
      const me = (await supabase.auth.getUser()).data.user;
      if (!me) {
        router.replace("/");
        return;
      }
      const found = await loadMakeable(supabase as never, me.id);
      if (dropped) return;
      setUserId(me.id);
      setTiles(found);
    })();
    return () => {
      dropped = true;
    };
  }, []);

  const toggle = useCallback((next: Pick) => {
    void Haptics.selectionAsync().catch(() => {});
    setPicks((prev) => togglePick(prev, next));
  }, []);

  const addFiles = useCallback(async () => {
    setNote(null);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      allowsMultipleSelection: true,
      quality: 1,
    });
    if (result.canceled) return;
    const next: Pick[] = [];
    let refused: string | null = null;
    for (const a of result.assets) {
      const file: UploadFile = {
        uri: a.uri,
        name: a.fileName ?? "That file",
        mime: a.mimeType ?? null,
        size: a.fileSize ?? 0,
        width: a.width,
        height: a.height,
        isVideo: a.type === "video",
      };
      const problem = uploadProblem(file);
      if (problem) {
        refused = problem;
        continue;
      }
      next.push({
        kind: "upload",
        id: uploadId(file),
        thumb: file.isVideo ? await stillOf(file.uri) : file.uri,
        isVideo: file.isVideo,
        file,
      });
    }
    if (refused) setNote(refused);
    if (next.length > 0) {
      // A file picked twice goes in once, as the same tap would take it out.
      setPicks((prev) => [...prev, ...next.filter((n) => !prev.some((p) => p.kind === "upload" && p.id === n.id))]);
    }
  }, []);

  const create = useCallback(async () => {
    if (!userId || busy) return;
    setBusy(true);
    setNote(null);
    const result = await createBoard(supabase as never, {
      userId,
      title,
      picks,
      preparePhoto,
      upload: uploadVideo,
    });
    setBusy(false);
    if (!result.ok) {
      setNote(result.message);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    router.replace(`/showcase/${result.id}`);
  }, [userId, busy, title, picks]);

  // grid-cols-3 gap-2 inside px-4.
  const size = Math.floor((width - 32 - 16) / 3);
  const uploads = picks.filter((p) => p.kind === "upload");
  const disabled = busy || !title.trim() || picks.length === 0;

  return (
    <View style={styles.screen}>
      <SettingsHeader title="New Showcase" />
      {tiles === null ? (
        <View style={[styles.centre, styles.flex]}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.body, { paddingBottom: 96 + insets.bottom }]}
        >
          <View>
            <Text style={styles.label}>Name</Text>
            <TextInput
              value={title}
              onChangeText={(t) => setTitle(t.slice(0, NAME_MAX))}
              maxLength={NAME_MAX}
              placeholder="Trips, Late nights, 2026…"
              placeholderTextColor={palette.faint}
              style={styles.input}
            />
          </View>

          <View>
            <View style={styles.rowHead}>
              <Text style={styles.count}>{picks.length > 0 ? `${picks.length} CHOSEN` : "ADD ANYTHING"}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void addFiles()}
                style={({ pressed }) => [styles.uploadPill, pressed && styles.uploadPressed]}
              >
                <Upload size={13} color={palette.foreground} />
                <Text style={styles.uploadText}>Upload</Text>
              </Pressable>
            </View>

            {tiles.length === 0 && picks.length === 0 ? (
              <View style={styles.empty}>
                <Television size={26} />
                <Text style={styles.emptyTitle}>Nothing to add yet</Text>
                <Text style={styles.emptyBody}>
                  Post a Shot or a Show, or upload something straight into this board.
                </Text>
              </View>
            ) : (
              <View style={styles.grid}>
                {/* Uploads first: the things you just chose. */}
                {uploads.map((p) => (
                  <TileView key={`upload-${p.id}`} thumb={p.thumb} size={size} order={orderOf(picks, p.kind, p.id)} onPress={() => toggle(p)} />
                ))}
                {tiles.map((t) => (
                  <TileView
                    key={`${t.kind}-${t.id}`}
                    thumb={t.thumb}
                    size={size}
                    order={orderOf(picks, t.kind, t.id)}
                    onPress={() => toggle({ kind: t.kind, id: t.id, thumb: t.thumb, isVideo: t.isVideo })}
                  />
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      )}

      <View style={[styles.foot, { paddingBottom: 12 + insets.bottom }]}>
        {note && <Text style={styles.note}>{note}</Text>}
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => void create()}
          style={[styles.create, disabled && styles.createOff]}
        >
          {busy && <ActivityIndicator size="small" color={palette.accentInk} />}
          <Text style={styles.createText}>{busy ? "Creating…" : "Create Showcase"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  flex: { flex: 1 },
  centre: { alignItems: "center", justifyContent: "center" },
  // px-4 pt-4 gap-5
  body: { paddingHorizontal: 16, paddingTop: 16, gap: 20 },
  label: { color: palette.muted, fontSize: 12, fontFamily: family.semibold },
  input: {
    marginTop: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: palette.foreground,
    fontSize: 14,
    fontFamily: family.normal,
  },
  rowHead: { marginBottom: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  count: { color: palette.faint, fontSize: 12, fontFamily: family.bold, letterSpacing: 1.2 },
  uploadPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  uploadPressed: { backgroundColor: palette.elevated },
  uploadText: { color: palette.foreground, fontSize: 12, fontFamily: family.bold },
  empty: {
    alignItems: "center",
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    paddingHorizontal: 16,
    paddingVertical: 40,
  },
  emptyTitle: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  emptyBody: { color: palette.muted, fontSize: 12, fontFamily: family.normal, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface },
  tilePressed: { transform: [{ scale: 0.95 }] },
  ring: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 12, borderWidth: 2, borderColor: palette.accent },
  badge: {
    position: "absolute",
    right: 6,
    top: 6,
    height: 20,
    minWidth: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: palette.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: palette.accentInk, fontSize: 11, fontFamily: family.black },
  foot: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    backgroundColor: "rgba(10,10,10,0.95)",
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
  },
  note: { color: palette.foreground, fontSize: 13, fontFamily: family.semibold, textAlign: "center" },
  create: {
    height: 48,
    borderRadius: 16,
    backgroundColor: palette.accent,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  createOff: { opacity: 0.4 },
  createText: { color: palette.accentInk, fontSize: 14, fontFamily: family.bold },
});
