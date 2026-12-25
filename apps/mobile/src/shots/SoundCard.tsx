import { useEffect, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import {
  Archive,
  Ban,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  EyeOff,
  Flag,
  Link2,
  MessageCircle,
  MessageCircleOff,
  MoreHorizontal,
  Music,
  Pencil,
  Send,
  Trash2,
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
 * "This Shot" and the person; for your own, Share, "Your Shot" (Edit
 * caption, Showcase, the Comments switch, Archive) and Delete Shot.
 *
 * Your own Shot's Showcase and Comments rows wait, disabled, until the card
 * has read where they stand (the web starts the switch at "on" and reads
 * it as the page opens; a flip before that read would flip the wrong way).
 *
 * It grows out of the disc and shrinks back into it, about the middle of the
 * cross, at the web's sizes and speeds (globals.css sound-card-in and -out).
 *
 * Forced by the platform: the ground is the web's bg-black/85 without its
 * backdrop blur, which Android cannot draw over a playing video.
 */

const DISC = 44;
/** sound-card-in: 0.26s with an overshoot; sound-card-out: 0.16s, none. */
const IN = { ms: 260, easing: Easing.bezier(0.34, 1.46, 0.64, 1) };
const OUT = { ms: 160, easing: Easing.bezier(0.4, 0, 1, 1) };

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
  /** Your own Shot's: the card closes first for these two, as the web's closeThen. */
  onEditCaption?: () => void;
  onDelete?: () => void;
  /** These the reel closes the card for, or not (Comments is a switch, and stays). */
  onToggleShowcase?: () => void;
  onToggleComments?: () => void;
  onArchive?: () => void;
};

/** Your own Shot's rows: where they stand (undefined until read) and which is working. */
export type OwnerRows = {
  inShowcase?: boolean;
  commentsOff?: boolean;
  busy: "showcase" | "archive" | "comments" | null;
};

export function SoundCard({
  track,
  open,
  reelHeight,
  onClose,
  isOwner,
  who,
  face,
  saved,
  owner,
  actions,
}: {
  track: Track;
  /** It stays drawn for the shrink after this goes false, and takes no taps then. */
  open: boolean;
  /** The Shot's height: the card stops 80px short of it. */
  reelHeight: number;
  onClose: () => void;
  isOwner: boolean;
  /** The author, as Mute and the second page's heading name them. */
  who: string;
  /** A small face beside that heading. */
  face: React.ReactNode;
  /** Whether the sound is in your Library; undefined draws no bookmark (core soundSaveState). */
  saved?: boolean;
  owner?: OwnerRows;
  actions: SoundCardActions;
}) {
  const busy = owner?.busy ?? null;
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(304, width - 24);
  const [page, setPage] = useState<"main" | "more">("main");
  const [grow] = useState(() => new Animated.Value(0));
  const [drawn, setDrawn] = useState(open);
  const [wasOpen, setWasOpen] = useState(open);
  const [height, setHeight] = useState(0);
  // Every opening starts on the first page.
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setDrawn(true);
      setPage("main");
    }
  }
  // It cannot grow about the cross until its height is known.
  const measured = height > 0;
  useEffect(() => {
    if (!drawn || !measured) return;
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((still) => {
      if (!live) return;
      const to = open ? 1 : 0;
      const { ms, easing } = open ? IN : OUT;
      Animated.timing(grow, { toValue: to, duration: still ? 0 : ms, easing, useNativeDriver: true }).start(({ finished }) => {
        if (finished && live && !open) setDrawn(false);
      });
    });
    return () => {
      live = false;
    };
  }, [open, drawn, measured, grow]);

  if (!drawn) return null;

  /** Done, and the card goes away: every one of these leaves this screen. */
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };

  return (
    <>
      {/* A tap anywhere else closes it, over the rail too: a stray tap must not hype a Shot. */}
      <Animated.View pointerEvents={open ? "auto" : "none"} style={[styles.veil, { opacity: grow.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" }) }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <Animated.View
        pointerEvents={open ? "auto" : "none"}
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        accessibilityRole="menu"
        accessibilityLabel={page === "more" ? "More options" : "Sound and more"}
        style={[
          styles.card,
          { width: cardWidth, maxHeight: reelHeight - 80 },
          {
            opacity: grow.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }),
            // The middle of the cross, which is the middle of where the disc sits.
            transformOrigin: [cardWidth - DISC / 2, height - DISC / 2, 0],
            transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0.16, 1] }) }],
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
                <>
                  <MoreGroup title="Share">
                    <MoreRow icon={Send} label="Send in a chat" onPress={run(actions.onSend)} />
                    <MoreRow icon={Link2} label="Copy link" onPress={run(actions.onCopyLink)} />
                  </MoreGroup>
                  {owner && actions.onEditCaption && actions.onToggleShowcase && actions.onToggleComments && actions.onArchive && actions.onDelete && (
                    <>
                      <MoreGroup title="Your Shot">
                        <MoreRow icon={Pencil} label="Edit caption" onPress={run(actions.onEditCaption)} />
                        <MoreRow
                          icon={owner.inShowcase ? BookmarkCheck : Bookmark}
                          label={owner.inShowcase ? "Remove from Showcase" : "Add to Showcase"}
                          hint="Profile highlights"
                          busy={busy === "showcase"}
                          disabled={busy !== null || owner.inShowcase === undefined}
                          onPress={actions.onToggleShowcase}
                        />
                        <MoreSwitch
                          icon={owner.commentsOff ? MessageCircleOff : MessageCircle}
                          label="Comments"
                          checked={owner.commentsOff === false}
                          disabled={busy !== null || owner.commentsOff === undefined}
                          onChange={actions.onToggleComments}
                        />
                        <MoreRow
                          icon={Archive}
                          label="Archive"
                          hint="Kept for you"
                          busy={busy === "archive"}
                          disabled={busy !== null}
                          onPress={actions.onArchive}
                        />
                      </MoreGroup>
                      <MoreGroup danger>
                        <MoreRow icon={Trash2} label="Delete Shot" hint="5 seconds to undo" danger disabled={busy !== null} onPress={run(actions.onDelete)} />
                      </MoreGroup>
                    </>
                  )}
                </>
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
function MoreGroup({ title, face, danger, children }: { title?: string; face?: React.ReactNode; danger?: boolean; children: React.ReactNode }) {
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
      <View style={[styles.groupBox, danger && styles.groupDanger]}>
        {rows.map((row, i) => (
          <View key={i} style={i > 0 ? styles.hairline : undefined}>
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

/** One named action on the second page; working, a spinner in place of the icon. */
function MoreRow({
  icon: Icon,
  label,
  hint,
  danger,
  busy,
  disabled,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const ink = danger ? palette.danger : "#ffffff";
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.moreRow, pressed && styles.moreRowPressed, disabled && styles.disabled]}
    >
      {busy ? <ActivityIndicator size="small" color={ink} style={styles.spinner} /> : <Icon size={19} color={ink} />}
      <Text numberOfLines={1} style={[styles.moreLabel, { color: ink }]}>
        {label}
      </Text>
      {hint ? <Text style={styles.moreHint}>{hint}</Text> : null}
    </Pressable>
  );
}

/**
 * An on/off setting on the second page, drawn as a switch (the web's
 * MoreSwitch): grey when on, not lime — h-6 w-10 track, h-5 w-5 knob.
 */
function MoreSwitch({
  icon: Icon,
  label,
  checked,
  disabled,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled: !!disabled }}
      disabled={disabled}
      onPress={onChange}
      style={[styles.moreRow, disabled && styles.disabled]}
    >
      <Icon size={19} color="#ffffff" />
      <Text numberOfLines={1} style={[styles.moreLabel, { color: "#ffffff" }]}>
        {label}
      </Text>
      <View style={[styles.track, { backgroundColor: checked ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.2)" }]}>
        <View style={[styles.knob, checked ? styles.knobOn : styles.knobOff]} />
      </View>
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
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    backgroundColor: "rgba(0,0,0,0.85)",
    padding: 16,
    paddingBottom: 0,
    // shadow-[0_16px_40px_rgba(0,0,0,0.6)]
    boxShadow: "0 16px 40px rgba(0, 0, 0, 0.6)",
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
  // bg-danger/12: a group holding only a destructive row.
  groupDanger: { backgroundColor: `${palette.danger}1f` },
  hairline: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,0.08)" },
  // h-[46px] gap-3 px-3.5 text-sm font-semibold
  moreRow: { height: 46, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14 },
  moreRowPressed: { backgroundColor: "rgba(255,255,255,0.05)" },
  moreLabel: { flex: 1, minWidth: 0, fontFamily: family.semibold, fontSize: 14 },
  disabled: { opacity: 0.5 },
  spinner: { width: 19, height: 19 },
  track: { height: 24, width: 40, borderRadius: 12 },
  knob: { position: "absolute", top: 2, height: 20, width: 20, borderRadius: 10, elevation: 2 },
  knobOn: { left: 18, backgroundColor: "#000000" },
  knobOff: { left: 2, backgroundColor: "#ffffff" },
  moreHint: { color: "rgba(255,255,255,0.5)", fontFamily: family.medium, fontSize: 12 },
  backRow: { height: 44, flexDirection: "row", alignItems: "center", paddingRight: 44 },
  back: { height: 44, flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 8 },
  backText: { color: "rgba(255,255,255,0.85)", fontFamily: family.bold, fontSize: 13 },
  close: { position: "absolute", bottom: 0, right: 0, width: DISC, height: DISC, borderRadius: DISC / 2, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.10)" },
});
