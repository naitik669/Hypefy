import { useSyncExternalStore } from "react";
import { createAudioPlayer } from "expo-audio";
import { makePreview, type AudioLike } from "@/music/player";

/**
 * The app's one song player (player.ts has the rules), on expo-audio.
 *
 * Made on first use, never at import: a screen that only imports this and
 * plays nothing creates no native player. Progress is reported four times a
 * second, which is often enough to go round a Show's part within a quarter
 * of a second of its end — the web's `timeupdate` fires about as often.
 */
export const preview = makePreview(() => {
  const player = createAudioPlayer(null, { updateInterval: 250 });
  player.addListener("playbackStatusUpdate", (status) => {
    preview.onTick({ currentTime: status.currentTime, didJustFinish: status.didJustFinish });
  });
  return player as unknown as AudioLike;
});

/** Which song is playing now (web usePlayingTrackId). */
export function usePlayingTrackId(): string | null {
  return useSyncExternalStore(preview.subscribe, preview.playingId, preview.playingId);
}
