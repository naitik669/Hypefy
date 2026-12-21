import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { Image } from "expo-image";
import * as VideoThumbnails from "expo-video-thumbnails";
import { showStill, type ShowStillSource } from "@hypefy/core/show-still";

/**
 * A Show's picture in a grid: its poster or photo (core showStill). An old
 * video Show with no poster gets a still taken from the clip; the web plays
 * a muted video element there, which a phone grid can't afford one of per
 * tile (a forced difference).
 */
export function ShowStill({ show }: { show: ShowStillSource & { caption?: string | null } }) {
  const still = showStill(show);
  const clip = still ? null : (show.media_url ?? null);
  const [taken, setTaken] = useState<{ for: string; uri: string | null } | null>(null);
  useEffect(() => {
    if (!clip) return;
    let dropped = false;
    VideoThumbnails.getThumbnailAsync(clip, { time: 100 })
      .then((t) => !dropped && setTaken({ for: clip, uri: t.uri }))
      .catch(() => !dropped && setTaken({ for: clip, uri: null }));
    return () => {
      dropped = true;
    };
  }, [clip]);
  const uri = still ?? (taken?.for === clip ? taken.uri : null);
  if (!uri) return null;
  return <Image source={{ uri }} alt={show.caption ?? "Show"} contentFit="cover" style={StyleSheet.absoluteFill} />;
}
