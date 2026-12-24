import { useEffect, useMemo, useState } from "react";
import { FlatList, Linking, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import * as VideoThumbnails from "expo-video-thumbnails";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EyeOff, FileText, Images, LayoutGrid, Link2, Paperclip, Pause, Play, X, type LucideIcon } from "lucide-react-native";
import { byMonth, bySender, fileSize, type SenderFilter, type Shared, type SharedMedia, type SharedOther, type SharedPost, type SharedTab } from "@hypefy/core/chat-shared";
import { Avatar } from "@/avatar";
import { EmptyNote } from "@/settings/controls";
import { family, palette } from "@/theme";
import { useLoadable } from "./MessageMedia";
import {
  SHARED_EMPTY,
  SHARED_EMPTY_FILTERED,
  SHARED_TAB_LABELS,
  albumOf,
  sentAt,
  sharedPostRoute,
  shortDate,
  theirsLabel,
  voiceLength,
  whoSent,
  type SharedPerson,
} from "./shared";

/**
 * The web's SharedPanel (src/components/messages/ConversationMedia.tsx):
 * one tab of what was shared in a chat, with the who-sent-it chips, the
 * months, and the viewer.
 *
 * Forced differences, each because a phone has no browser underneath:
 *  - a video tile shows a still taken from the clip (expo-video-thumbnails)
 *    where the web paints the video element's first frame;
 *  - a file or link opens in the system's handler (Linking), where the web
 *    opens a new tab;
 *  - a voice note plays with a play button and its length; the web's
 *    VoiceMessage waveform is not drawn.
 */

export const SHARED_TAB_ICONS: { id: SharedTab; Icon: LucideIcon }[] = [
  { id: "media", Icon: Images },
  { id: "posts", Icon: LayoutGrid },
  { id: "more", Icon: Paperclip },
];

export function SharedPanel({
  shared,
  me,
  people,
  isGroup,
  tab,
}: {
  shared: Shared;
  me: string;
  people: Record<string, SharedPerson>;
  isGroup: boolean;
  tab: SharedTab;
}) {
  const [from, setFrom] = useState<SenderFilter>("all");
  const [open, setOpen] = useState<SharedMedia | null>(null);
  const items = useMemo(() => bySender<{ senderId: string; at: string }>(shared[tab], from, me), [shared, tab, from, me]);
  const who = (id: string) => whoSent(id, me, people);
  const chips: [SenderFilter, string][] = [
    ["all", "All"],
    ["mine", "You"],
    ["theirs", theirsLabel(people, me, isGroup)],
  ];
  const Icon = SHARED_TAB_ICONS.find((t) => t.id === tab)!.Icon;

  return (
    <View>
      <View style={styles.chips}>
        {chips.map(([id, label]) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityState={{ selected: from === id }}
            onPress={() => setFrom(id)}
            style={[styles.chip, from === id && styles.chipOn]}
          >
            <Text style={[styles.chipText, from === id && styles.chipTextOn]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>

      {items.length === 0 ? (
        <View style={styles.emptyBox}>
          <EmptyNote
            icon={Icon}
            title={from === "all" ? SHARED_EMPTY[tab].title : SHARED_EMPTY_FILTERED.title}
            text={from === "all" ? SHARED_EMPTY[tab].text : SHARED_EMPTY_FILTERED.text}
          />
        </View>
      ) : tab === "media" ? (
        byMonth(items as SharedMedia[]).map((group) => (
          <View key={group.label}>
            <Text style={styles.month}>{group.label}</Text>
            <View style={styles.mediaGrid}>
              {group.items.map((i) => (
                <MediaTile key={i.id} item={i} label={`${i.kind === "video" ? "Video" : "Photo"} from ${who(i.senderId)}, ${shortDate(i.at)}`} onOpen={() => setOpen(i)} />
              ))}
            </View>
          </View>
        ))
      ) : tab === "posts" ? (
        byMonth(items as SharedPost[]).map((group) => (
          <View key={group.label}>
            <Text style={styles.month}>{group.label}</Text>
            <View style={styles.postGrid}>
              {group.items.map((p) => (
                <PostTile key={p.id} post={p} />
              ))}
            </View>
          </View>
        ))
      ) : (
        byMonth(items as SharedOther[]).map((group) => (
          <View key={group.label}>
            <Text style={styles.month}>{group.label}</Text>
            {group.items.map((o, n) => (
              <View key={o.id} style={n > 0 && styles.divider}>
                <OtherRow item={o} who={who(o.senderId)} />
              </View>
            ))}
          </View>
        ))
      )}

      {open && (
        <SharedViewer
          {...albumOf(shared.media, open)}
          sender={{ name: who(open.senderId), hue: people[open.senderId]?.hue, avatarUrl: people[open.senderId]?.avatarUrl ?? null }}
          when={sentAt(open.at)}
          onClose={() => setOpen(null)}
        />
      )}
    </View>
  );
}

/** A still from a clip, taken once the signed link is in hand. */
export function useStill(src: string | null): string | null {
  const [still, setStill] = useState<{ for: string; uri: string | null } | null>(null);
  useEffect(() => {
    if (!src) return;
    let dropped = false;
    VideoThumbnails.getThumbnailAsync(src, { time: 100 })
      .then((t) => !dropped && setStill({ for: src, uri: t.uri }))
      .catch(() => !dropped && setStill({ for: src, uri: null }));
    return () => {
      dropped = true;
    };
  }, [src]);
  return still?.for === src ? still.uri : null;
}

function MediaTile({ item, label, onOpen }: { item: SharedMedia; label: string; onOpen: () => void }) {
  const src = useLoadable(item.url);
  const still = useStill(item.kind === "video" ? src : null);
  const shown = item.kind === "video" ? still : src;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onOpen} style={styles.mediaTile}>
      {shown && <Image source={{ uri: shown }} alt="" contentFit="cover" style={StyleSheet.absoluteFill} />}
      {item.kind === "video" && (
        <View style={styles.playMid} pointerEvents="none">
          <Play size={22} color="#fff" fill="#fff" />
        </View>
      )}
    </Pressable>
  );
}

/** A post or Shot that was shared: its picture and who made it. Gone ones say so and go nowhere. */
function PostTile({ post }: { post: SharedPost }) {
  const route = sharedPostRoute(post);
  const still = useStill(!post.thumb && post.video ? post.video : null);
  if (!route) {
    return (
      <View style={[styles.postTile, styles.postGone]}>
        <EyeOff size={16} color={palette.faint} />
        <Text style={styles.goneText}>No longer available</Text>
      </View>
    );
  }
  const picture = post.thumb ?? still;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${post.kind === "shot" ? "Shot" : "Post"}${post.username ? ` by @${post.username}` : ""}`}
      onPress={() => router.push(route)}
      style={styles.postTile}
    >
      {picture ? (
        <Image source={{ uri: picture }} alt="" contentFit="cover" style={StyleSheet.absoluteFill} />
      ) : (
        <View style={styles.postBlank}>
          <FileText size={20} color={palette.faint} />
        </View>
      )}
      {post.kind === "shot" && (
        <View style={styles.playCorner} pointerEvents="none">
          <Play size={14} color="#fff" fill="#fff" />
        </View>
      )}
      {post.username && (
        <View style={styles.byline} pointerEvents="none">
          <Text style={styles.bylineText} numberOfLines={1}>
            @{post.username}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

function OtherRow({ item, who }: { item: SharedOther; who: string }) {
  const meta = `${who} · ${shortDate(item.at)}`;
  if (item.kind === "voice") return <VoiceRow url={item.url} duration={item.duration} meta={meta} />;
  return <FileOrLink item={item} meta={meta} />;
}

function FileOrLink({ item, meta }: { item: Exclude<SharedOther, { kind: "voice" }>; meta: string }) {
  // A file sits in the private bucket: it opens by its signed link.
  const signed = useLoadable(item.url);
  const target = item.kind === "file" ? signed : item.url;
  return (
    <Pressable
      accessibilityRole="link"
      disabled={!target}
      onPress={() => target && void Linking.openURL(target)}
      style={({ pressed }) => [styles.other, pressed && styles.otherPressed]}
    >
      <View style={styles.otherIcon}>
        {item.kind === "file" ? <FileText size={18} color={palette.muted} /> : <Link2 size={18} color={palette.muted} />}
      </View>
      <View style={styles.otherText}>
        <Text style={styles.otherTitle} numberOfLines={1}>
          {item.kind === "file" ? item.name : item.host}
        </Text>
        <Text style={styles.otherSub} numberOfLines={1}>
          {item.kind === "file" ? [fileSize(item.size), meta].filter(Boolean).join(" · ") : item.url}
        </Text>
        {item.kind === "link" && <Text style={styles.otherMeta}>{meta}</Text>}
      </View>
    </Pressable>
  );
}

function VoiceRow({ url, duration, meta }: { url: string; duration?: number; meta: string }) {
  const src = useLoadable(url);
  const player = useAudioPlayer(src ? { uri: src } : null);
  const status = useAudioPlayerStatus(player);
  const playing = status.playing;
  const toggle = () => {
    if (playing) player.pause();
    else {
      if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) void player.seekTo(0);
      player.play();
    }
  };
  return (
    <View style={styles.voice}>
      <View style={styles.voiceLine}>
        <Pressable accessibilityRole="button" accessibilityLabel={playing ? "Pause voice note" : "Play voice note"} disabled={!src} onPress={toggle} style={styles.voiceButton}>
          {playing ? <Pause size={16} color={palette.accentInk} fill={palette.accentInk} /> : <Play size={16} color={palette.accentInk} fill={palette.accentInk} />}
        </Pressable>
        <Text style={styles.voiceLength}>{voiceLength(playing ? status.currentTime : (duration ?? status.duration))}</Text>
      </View>
      <Text style={styles.otherSub}>{meta}</Text>
    </View>
  );
}

/** The web's AlbumViewer, cut to what the Shared screen asks of it: swipe, sender, time, close. */
export function SharedViewer({
  items,
  start,
  sender,
  when,
  onClose,
}: {
  items: SharedMedia[];
  start: number;
  sender: { name: string; hue?: number; avatarUrl: string | null };
  when: string;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.viewer}>
        <FlatList
          data={items}
          horizontal
          pagingEnabled
          initialScrollIndex={start}
          getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
          keyExtractor={(m) => m.id}
          showsHorizontalScrollIndicator={false}
          renderItem={({ item }) => <ViewerPage item={item} width={width} height={height} />}
        />
        <View style={[styles.viewerTop, { paddingTop: insets.top + 8 }]}>
          <Avatar name={sender.name} hue={sender.hue ?? 280} src={sender.avatarUrl} size={32} />
          <View style={styles.viewerWho}>
            <Text style={styles.viewerName} numberOfLines={1}>
              {sender.name}
            </Text>
            <Text style={styles.viewerWhen}>{when}</Text>
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}>
            <X size={26} color="#fff" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function ViewerPage({ item, width, height }: { item: SharedMedia; width: number; height: number }) {
  const src = useLoadable(item.url);
  return (
    <View style={{ width, height }}>
      {src && item.kind === "video" ? (
        <ViewerVideo src={src} />
      ) : src ? (
        <Image source={{ uri: src }} alt="Photo" contentFit="contain" style={StyleSheet.absoluteFill} />
      ) : null}
    </View>
  );
}

export function ViewerVideo({ src }: { src: string }) {
  const player = useVideoPlayer(src, (p) => {
    p.loop = false;
  });
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />;
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", gap: 6, paddingHorizontal: 16, paddingTop: 10 },
  chip: { maxWidth: 144, borderRadius: 999, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 4 },
  chipOn: { backgroundColor: "rgba(255,255,255,0.15)" },
  chipText: { color: palette.muted, fontSize: 11, fontFamily: family.semibold },
  chipTextOn: { color: palette.foreground },
  emptyBox: { paddingTop: 40 },
  month: { paddingHorizontal: 16, paddingBottom: 6, paddingTop: 16, color: palette.faint, fontSize: 11, fontFamily: family.bold, letterSpacing: 0.3 },
  mediaGrid: { flexDirection: "row", flexWrap: "wrap", gap: 2, paddingHorizontal: 2 },
  mediaTile: { width: "32.9%", aspectRatio: 1, overflow: "hidden", backgroundColor: palette.surface },
  playMid: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  postGrid: { flexDirection: "row", flexWrap: "wrap", gap: 4, paddingHorizontal: 12 },
  postTile: { width: "32.3%", aspectRatio: 9 / 14, overflow: "hidden", borderRadius: 12, backgroundColor: palette.surface },
  postGone: { alignItems: "center", justifyContent: "center", gap: 6, borderWidth: 1, borderStyle: "dashed", borderColor: palette.border, paddingHorizontal: 8 },
  goneText: { color: palette.faint, fontSize: 10, fontFamily: family.semibold, textAlign: "center" },
  postBlank: { flex: 1, alignItems: "center", justifyContent: "center" },
  playCorner: { position: "absolute", right: 6, top: 6 },
  byline: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)", paddingHorizontal: 6, paddingBottom: 4, paddingTop: 6 },
  bylineText: { color: "#fff", fontSize: 10, fontFamily: family.semibold },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
  other: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  otherPressed: { backgroundColor: "rgba(255,255,255,0.04)" },
  otherIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  otherText: { flex: 1, minWidth: 0 },
  otherTitle: { color: palette.foreground, fontSize: 14, fontFamily: family.semibold },
  otherSub: { color: palette.muted, fontSize: 12, fontFamily: family.normal },
  otherMeta: { color: palette.faint, fontSize: 12, fontFamily: family.normal },
  voice: { paddingHorizontal: 16, paddingVertical: 12 },
  voiceLine: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 4 },
  voiceButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  voiceLength: { color: palette.foreground, fontSize: 13, fontFamily: family.semibold },
  viewer: { flex: 1, backgroundColor: "#000" },
  viewerTop: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: "rgba(0,0,0,0.4)" },
  viewerWho: { flex: 1, minWidth: 0 },
  viewerName: { color: "#fff", fontSize: 14, fontFamily: family.semibold },
  viewerWhen: { color: "rgba(255,255,255,0.7)", fontSize: 12, fontFamily: family.normal },
});
