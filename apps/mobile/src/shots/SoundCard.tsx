import { useEffect, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import {
  Ban,
  Bookmark,
  ChevronLeft,
  EyeOff,
  Flag,
  Link2,
  MoreHorizontal,
  Music,
  Send,
  UserMinus,
  X,
  type LucideIcon,
} from "lucide-react-native";
import type { Track } from "@hypefy/core/track";
import { SoundDisc } from "@/music/SoundDisc";
import { palette, family } from "@/theme";

/**
 * A Shot's sound and its menu, in one card: the web's ShotSoundMenu, which
 * the disc at the foot of the reel's rail opens.
 *
 * Anchored to the rail's own corner (bottom 24, right 12, where the disc
 * sits), with the close button pinned to its bottom-right at the disc's
 * 44px, so the cross lands where the disc was and a second press in the
 * same place closes it. Two pages: the sound and the one-tap actions, then
 * the ⋯ page with everything named and grouped — for someone else's Shot,
 * "This Shot" and the person; for your own, Share.
 *
 * Not on the phone yet, a gap: the owner's "Your Shot" group (Edit
 * caption, Add to Showcase, the Comments switch, Archive) and Delete Shot.
 * Your own Shot's card offers what the phone can do, Share, and nothing
 * drawn dead.
 *
 * Forced by the platform: it grows in (scale and fade from the disc's
 * corner) and goes at once, without the web's 160ms shrink back into the
 * disc — React Native unmounts it the moment it is closed.
 */

const DISC = 44;

export type SoundCardActions = {
  onOpenSound: () => void;
  onToggleSave?: () => void;
  onCopyLink: () => void;
  onNotInterested: () => void;
  onMute: () => void;
  onReport: () => void;
  onSend: () => void;
  onReportAccount: () => void;
  onBlock: () => void;
};

export function SoundCard({
  track,
  onClose,
  isOwner,
  who,
  face,
  saved,
  actions,
}: {
  track: Track;
  onClose: () => void;
  isOwner: boolean;
  /** The author, as Mute and the second page's heading name them. */
  who: string;
  /** A small face beside that heading. */
  face: React.ReactNode;
  /** Whether the sound is in your Library; undefined draws no bookmark (core soundSaveState). */
  saved?: boolean;
  actions: SoundCardActions;
}) {
  const { width } = useWindowDimensions();
  const [page, setPage] = useState<"main" | "more">("main");
  const [grow] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(grow, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [grow]);

  /** Done, and the card goes away: every one of these leaves this screen. */
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };

  return (
    <>
      {/* A tap anywhere else closes it, over the rail too: a stray tap must not hype a Shot. */}
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.veil} />
      <Animated.View
        accessibilityRole="menu"
        accessibilityLabel={page === "more" ? "More options" : "Sound and more"}
        style={[
          styles.card,
          { width: Math.min(304, width - 24) },
          {
            opacity: grow,
            transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
          },
        ]}
      >
        {page === "main" ? (
          <View style={styles.main}>
            <View style={styles.soundRow}>
              <SoundDisc track={track} size={84} spinning notched={false} onPress={run(actions.onOpenSound)} />
              <View style={styles.soundWords}>
                <View>
                  <Text numberOfLines={1} style={styles.title}>
                    {track.title}
                  </Text>
                  {track.artist ? (
                    <Text numberOfLines={1} style={styles.artist}>
                      {track.artist}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.soundButtons}>
                  <Pressable accessibilityRole="menuitem" onPress={run(actions.onOpenSound)} style={({ pressed }) => [styles.openSound, pressed && styles.pressed]}>
                    <Music size={14} strokeWidth={2.4} color="#ffffff" />
                    <Text style={styles.openSoundText}>Open sound</Text>
                  </Pressable>
                  {saved !== undefined && actions.onToggleSave && (
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: saved }}
                      accessibilityLabel={saved ? "Sound is in your Library. Remove it" : "Save sound to your Library"}
                      onPress={actions.onToggleSave}
                      style={({ pressed }) => [styles.saveSound, pressed && styles.pressedHard]}
                    >
                      <Bookmark size={16} strokeWidth={2.2} color="#ffffff" fill={saved ? "#ffffff" : "none"} />
                    </Pressable>
                  )}
                </View>
              </View>
            </View>

            {/* Clear of the cross; Not interested first, the one people reach for most. */}
            <View style={styles.actionRow}>
              {!isOwner && <MenuIcon icon={EyeOff} label="Not interested" short="Not for me" onPress={run(actions.onNotInterested)} />}
              <MenuIcon icon={Link2} label="Copy link" short="Link" onPress={run(actions.onCopyLink)} />
              {!isOwner && (
                <>
                  <MenuIcon icon={UserMinus} label={`Mute ${who}`} short="Mute" onPress={run(actions.onMute)} />
                  <MenuIcon icon={Flag} label="Report Shot" short="Report" danger onPress={run(actions.onReport)} />
                </>
              )}
              <MenuIcon icon={MoreHorizontal} label="More options" short="More" onPress={() => setPage("more")} />
            </View>
          </View>
        ) : (
          <>
            <ScrollView style={styles.moreScroll} contentContainerStyle={styles.more}>
              {isOwner ? (
                <MoreGroup title="Share">
                  <MoreRow icon={Send} label="Send in a chat" onPress={run(actions.onSend)} />
                  <MoreRow icon={Link2} label="Copy link" onPress={run(actions.onCopyLink)} />
                </MoreGroup>
              ) : (
                <>
                  <MoreGroup title="This Shot">
                    <MoreRow icon={EyeOff} label="Not interested" onPress={run(actions.onNotInterested)} />
                    <MoreRow icon={Send} label="Send in a chat" onPress={run(actions.onSend)} />
                    <MoreRow icon={Link2} label="Copy link" onPress={run(actions.onCopyLink)} />
                    <MoreRow icon={Flag} label="Report Shot" danger onPress={run(actions.onReport)} />
                  </MoreGroup>
                  <MoreGroup title={who} face={face}>
                    <MoreRow icon={UserMinus} label="Mute" hint="They won't know" onPress={run(actions.onMute)} />
                    <MoreRow icon={Flag} label="Report account" onPress={run(actions.onReportAccount)} />
                    <MoreRow icon={Ban} label="Block" danger onPress={run(actions.onBlock)} />
                  </MoreGroup>
                </>
              )}
            </ScrollView>
            {/* Back sits on the cross's row, where the thumb already is. */}
            <View style={styles.backRow}>
              <Pressable accessibilityRole="button" onPress={() => setPage("main")} style={styles.back}>
                <ChevronLeft size={20} strokeWidth={2.4} color="rgba(255,255,255,0.85)" />
                <Text style={styles.backText}>Back</Text>
              </Pressable>
            </View>
          </>
        )}

        {/* Exactly where the disc was. */}
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={({ pressed }) => [styles.close, pressed && styles.pressedHard]}>
          <X size={20} strokeWidth={2.4} color="#ffffff" />
        </Pressable>
      </Animated.View>
    </>
  );
}

/** One action: the icon, and a word under it (Mute and Report sit side by side). */
function MenuIcon({ icon: Icon, label, short, danger, onPress }: { icon: LucideIcon; label: string; short?: string; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="menuitem" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.menuIcon, pressed && styles.pressedHard]}>
      <Icon size={19} color={danger ? palette.danger : "#ffffff"} />
      <Text numberOfLines={1} style={styles.menuIconText}>
        {short ?? label}
      </Text>
    </Pressable>
  );
}

/** A titled group on the second page: rows in one grey squircle with hairlines between. */
function MoreGroup({ title, face, children }: { title?: string; face?: React.ReactNode; children: React.ReactNode }) {
  const rows = Array.isArray(children) ? children : [children];
  return (
    <View style={styles.group}>
      {title ? (
        <View style={styles.groupHead}>
          {face}
          <Text numberOfLines={1} style={styles.groupTitle}>
            {title}
          </Text>
        </View>
      ) : null}
      <View style={styles.groupBox}>
        {rows.map((row, i) => (
          <View key={i} style={i > 0 ? styles.hairline : undefined}>
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

/** One named action on the second page. */
function MoreRow({ icon: Icon, label, hint, danger, onPress }: { icon: LucideIcon; label: string; hint?: string; danger?: boolean; onPress: () => void }) {
  const ink = danger ? palette.danger : "#ffffff";
  return (
    <Pressable accessibilityRole="menuitem" onPress={onPress} style={({ pressed }) => [styles.moreRow, pressed && styles.moreRowPressed]}>
      <Icon size={19} color={ink} />
      <Text numberOfLines={1} style={[styles.moreLabel, { color: ink }]}>
        {label}
      </Text>
      {hint ? <Text style={styles.moreHint}>{hint}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // absolute inset-0 z-40 bg-black/40
  veil: { ...StyleSheet.absoluteFill, zIndex: 40, backgroundColor: "rgba(0,0,0,0.4)" },
  // absolute bottom-6 right-3 z-50 max-h-[calc(100%-5rem)] rounded-[1.75rem] border border-white/15 bg-black/85 p-4 pb-0
  card: {
    position: "absolute",
    bottom: 24,
    right: 12,
    zIndex: 50,
    maxHeight: "85%",
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    backgroundColor: "rgba(0,0,0,0.85)",
    padding: 16,
    paddingBottom: 0,
    transformOrigin: "right bottom",
  },
  main: { gap: 16, paddingBottom: 0 },
  soundRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  soundWords: { flex: 1, minWidth: 0, gap: 8 },
  title: { color: "#ffffff", fontFamily: family.extrabold, fontSize: 15 },
  artist: { color: "rgba(255,255,255,0.6)", fontFamily: family.normal, fontSize: 12 },
  soundButtons: { flexDirection: "row", alignItems: "center", gap: 8 },
  // h-[34px] gap-1.5 rounded-[11px] bg-white/12 pl-3 pr-3.5 text-[13px] font-extrabold
  openSound: { height: 34, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 11, backgroundColor: "rgba(255,255,255,0.12)", paddingLeft: 12, paddingRight: 14 },
  openSoundText: { color: "#ffffff", fontFamily: family.extrabold, fontSize: 13 },
  saveSound: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "rgba(255,255,255,0.12)" },
  pressed: { transform: [{ scale: 0.95 }] },
  pressedHard: { transform: [{ scale: 0.9 }] },
  // flex items-center gap-1 pr-11 (clear of the cross)
  actionRow: { flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 44, height: DISC },
  // h-11 w-[42px] gap-1 rounded-2xl; the word text-[10px] semibold white/70
  menuIcon: { height: 44, width: 42, alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 16 },
  menuIconText: { color: "rgba(255,255,255,0.7)", fontFamily: family.semibold, fontSize: 10, lineHeight: 10 },
  moreScroll: { marginHorizontal: -4, flexGrow: 0 },
  more: { gap: 10, paddingHorizontal: 4, paddingBottom: 4 },
  group: { gap: 6 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 6 },
  groupTitle: { flexShrink: 1, color: "rgba(255,255,255,0.55)", fontFamily: family.bold, fontSize: 12 },
  groupBox: { overflow: "hidden", borderRadius: 16, backgroundColor: "rgba(255,255,255,0.07)" },
  hairline: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,0.08)" },
  // h-[46px] gap-3 px-3.5 text-sm font-semibold
  moreRow: { height: 46, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14 },
  moreRowPressed: { backgroundColor: "rgba(255,255,255,0.05)" },
  moreLabel: { flex: 1, minWidth: 0, fontFamily: family.semibold, fontSize: 14 },
  moreHint: { color: "rgba(255,255,255,0.5)", fontFamily: family.medium, fontSize: 12 },
  backRow: { height: 44, flexDirection: "row", alignItems: "center", paddingRight: 44 },
  back: { height: 44, flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 8 },
  backText: { color: "rgba(255,255,255,0.85)", fontFamily: family.bold, fontSize: 13 },
  close: { position: "absolute", bottom: 0, right: 0, width: DISC, height: DISC, borderRadius: DISC / 2, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.10)" },
});
