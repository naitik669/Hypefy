import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { Pause, Play } from "lucide-react-native";
import { nextSpeed, speedLabel } from "@hypefy/core/voice-speed";
import { voiceClock } from "@hypefy/core/voice-peaks";
import { family, palette } from "@/theme";
import { useLoadable } from "@/messages/MessageMedia";
import { litBars, setVoiceSpeed, voiceShape, voiceSpeed, voiceTime, type Voice } from "@/messages/bubbles";

/**
 * A voice note in a thread: the web's VoiceMessage. As wide as the note is
 * long, the note's own loudness as bars (or the gentle fallback shape on
 * notes sent before they carried one), tap the bars to move, and the 1× /
 * 1.5× / 2× chip.
 *
 * Forced by the platform, and so different here:
 *  - **The speed lasts while the app is open**, not across restarts: the
 *    web keeps it in localStorage, and the phone has no store for it
 *    (bubbles.ts voiceSpeed).
 *  - **No keyboard scrubbing**: the web's arrow-key slider bindings have no
 *    phone counterpart. Tapping the bars seeks, as on the web.
 *  - **The hold** opens the message's menu from the bubble's edge (the
 *    wrapper in the thread), since the bars take taps.
 */
export function VoiceBubble({ voice, mine, onHold }: { voice: Voice; mine: boolean; onHold?: () => void }) {
  const src = useLoadable(voice.url);
  const player = useAudioPlayer(src ? { uri: src } : null);
  const status = useAudioPlayerStatus(player);
  const [speed, setSpeed] = useState(voiceSpeed);
  const [barsW, setBarsW] = useState(1);

  // Applied to whatever is loaded, so a change lands in the note being heard.
  useEffect(() => {
    player.setPlaybackRate(speed);
  }, [player, speed, status.isLoaded]);

  const duration = status.duration > 0 ? status.duration : (voice.duration ?? 0);
  const finished = status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05);
  const progress = status.duration > 0 && !finished ? Math.min(1, status.currentTime / status.duration) : 0;
  const { width, bars } = voiceShape(duration, voice.peaks);
  const lit = litBars(progress, bars.length);
  const shown = voiceTime(status.playing, progress, finished ? 0 : status.currentTime, duration);

  const toggle = () => {
    if (!status.isLoaded) return;
    if (status.playing) player.pause();
    else {
      if (finished) void player.seekTo(0);
      player.play();
    }
  };

  const ink = mine ? palette.accentInk : palette.accent;
  return (
    <Pressable
      onLongPress={onHold}
      disabled={!onHold}
      style={[styles.bubble, { width }, mine ? styles.mine : styles.theirs]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={status.playing ? "Pause voice note" : "Play voice note"}
        onPress={toggle}
        style={[styles.play, { backgroundColor: mine ? "rgba(10,10,10,0.15)" : "rgba(163,230,53,0.15)" }]}
      >
        {status.playing ? <Pause size={16} color={ink} /> : <Play size={16} color={ink} style={styles.playNudge} />}
      </Pressable>
      <View style={styles.line}>
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel="Voice note scrubber"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100), text: `${voiceClock(shown)} of ${voiceClock(duration)}` }}
          onLayout={(e) => setBarsW(Math.max(1, e.nativeEvent.layout.width))}
          onPress={(e) => {
            if (!(status.duration > 0)) return;
            const r = Math.max(0, Math.min(1, e.nativeEvent.locationX / barsW));
            void player.seekTo(r * status.duration);
          }}
          style={styles.bars}
        >
          {bars.map((h, i) => (
            <View
              key={i}
              style={[
                styles.bar,
                { height: `${Math.max(12, h)}%` },
                i < lit
                  ? { backgroundColor: mine ? "rgba(10,10,10,0.8)" : palette.accent }
                  : { backgroundColor: mine ? "rgba(10,10,10,0.25)" : "rgba(255,255,255,0.15)" },
              ]}
            />
          ))}
        </Pressable>
        <Text style={[styles.time, mine ? styles.timeMine : null]}>{voiceClock(shown)}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Playback speed ${speedLabel(speed)}. Tap to change.`}
          onPress={() => {
            const next = nextSpeed(speed);
            setSpeed(next);
            setVoiceSpeed(next);
          }}
          style={[styles.speed, mine ? styles.speedMine : styles.speedTheirs]}
        >
          <Text style={[styles.speedText, mine ? styles.speedTextMine : null]}>{speedLabel(speed)}</Text>
        </Pressable>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bubble: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  mine: { borderBottomRightRadius: 6, backgroundColor: palette.accent },
  theirs: { borderBottomLeftRadius: 6, backgroundColor: palette.surface },
  play: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  playNudge: { transform: [{ translateX: 1 }] },
  line: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  bars: { flex: 1, minWidth: 0, height: 28, flexDirection: "row", alignItems: "center", gap: 2 },
  bar: { flex: 1, minHeight: "12%", borderRadius: 999 },
  time: { fontSize: 11, fontFamily: family.bold, color: palette.muted, fontVariant: ["tabular-nums"] },
  timeMine: { color: "rgba(10,10,10,0.6)" },
  speed: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  speedMine: { backgroundColor: "rgba(10,10,10,0.15)" },
  speedTheirs: { backgroundColor: "rgba(255,255,255,0.1)" },
  speedText: { fontSize: 10, fontFamily: family.black, color: palette.muted, fontVariant: ["tabular-nums"] },
  speedTextMine: { color: "rgba(10,10,10,0.8)" },
});
