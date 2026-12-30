import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { Check, MoreHorizontal } from "lucide-react-native";
import { CONFIRM_MS, ROW_GAP, ROW_PAD, rowBox, rowLens } from "@hypefy/core/hold-row";
import type { Target } from "@hypefy/core/share-targets";
import { supabase } from "../supabase";
import { Avatar } from "../avatar";
import { Appear } from "../motion/Appear";
import type { Box } from "../nav/HoldButton";
import { sendShare, type ShareKind } from "./send";
import { centreOf, faceAt, forgetQuickTargets, OFF, quickTargets, rowHeight, SHARE_HOLD_MS, SHARE_SLOP, type RowAt } from "./quick";
import { family, palette } from "../theme";

/**
 * Hold Share, slide to a face and let go: the web's QuickShare over its
 * NavHoldMenu row. Spread `press` on a HoldButton and draw `overlay` in a
 * layer that covers the screen. A tap still opens the full sheet.
 *
 * Forced by the platform: no blur behind the card, which Android draws only
 * at a cost no other card in the app pays; the card is a touch more solid.
 */
export function useQuickShare({
  viewerId,
  kind,
  id,
  near,
  align = "end",
  imageCount = 0,
  slide = 0,
  onOpenSheet,
  onHold,
  say,
}: {
  viewerId: string | null;
  kind: ShareKind;
  id: string;
  /** On screen: have the faces ready before the first hold. */
  near: boolean;
  /** Which way the row runs out from the button (the web's align): "start" for one on the left of a row. */
  align?: "start" | "end";
  /** How many pictures a post has and which is on screen, so the chat shows that one. */
  imageCount?: number;
  slide?: number;
  onOpenSheet: () => void;
  /** The row is up, so the page under it must hold still. */
  onHold: (on: boolean) => void;
  say: (text: string, kind?: "success" | "error") => void;
}) {
  const { width } = useWindowDimensions();
  const [targets, setTargets] = useState<Target[]>([]);
  const [row, setRow] = useState<RowAt | null>(null);
  const [x, setX] = useState<number | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  const done = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const load = () => {
    if (viewerId) void quickTargets(supabase as never, viewerId).then(setTargets);
  };
  useEffect(() => {
    if (!near || !viewerId) return;
    let live = true;
    void quickTargets(supabase as never, viewerId).then((t) => live && setTargets(t));
    return () => {
      live = false;
    };
  }, [near, viewerId]);

  const count = targets.length + 1;
  const close = () => {
    setRow(null);
    setX(null);
    setAt(null);
    setSent(null);
    onHold(false);
  };

  async function send(t: Target) {
    if (done.current.has(t.key)) return;
    done.current.add(t.key);
    const went = await sendShare(supabase as never, { kind, id, picked: [t], note: "", imageCount, slide });
    if (went.sent === 0) {
      done.current.delete(t.key);
      say("Couldn't send", "error");
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    forgetQuickTargets();
    say(`Sent to ${t.name}`, "success");
  }

  const press = {
    ms: SHARE_HOLD_MS,
    slop: SHARE_SLOP,
    arm: load,
    tap: onOpenSheet,
    open: (button: Box) => {
      // Still showing the last one's check, or nobody to show: the press stays a tap.
      if (row || targets.length === 0) return false;
      const { left, width: wide, tile } = rowBox(button, count, width, align);
      setRow({ left, width: wide, tile, top: button.top - OFF - rowHeight(tile) });
      onHold(true);
      void Haptics.selectionAsync();
      return true;
    },
    slide: (px: number, py: number) => {
      if (!row) return;
      const face = faceAt(row, count, px, py);
      setX(face === null ? null : px);
      if (face !== at) {
        setAt(face);
        if (face !== null) void Haptics.selectionAsync();
      }
    },
    drop: () => {
      if (at === null) return close();
      const t = targets[at];
      if (!t) {
        close();
        onOpenSheet();
        return;
      }
      // Sent now, with the card kept up a beat and a check on the face.
      void send(t);
      setSent(at);
      timer.current = setTimeout(close, CONFIRM_MS);
    },
    cancel: close,
  };

  const name = at === null ? null : (targets[at]?.name ?? "More");
  const overlay = row && (
    <View pointerEvents="none" style={styles.layer} accessibilityLabel="Send to">
      {/* The page goes dark and the faces are the only lit thing on it: no
          card behind them (the web's NavHoldMenu `bare`). A card over a photo
          read as a panel that had opened on top of the post. */}
      <Appear as="veil" style={styles.dim} />
      <View style={[styles.names, { top: row.top - 36, left: at === null ? row.left + 8 : centreOf(row, at) - 100, alignItems: at === null ? "flex-start" : "center" }]}>
        <View style={styles.name}>
          <Text numberOfLines={1} style={[styles.nameText, name === null && styles.ask]}>
            {name === null ? "Slide to a friend" : sent !== null ? `Sent to ${name}` : name}
          </Text>
        </View>
      </View>
      <View style={[styles.row, { left: row.left, top: row.top, width: row.width }]}>
        {[...targets, null].map((t, i) => {
          const lens = x === null ? 0 : rowLens(x - centreOf(row, i));
          const on = i === at;
          return (
            <Appear key={t?.key ?? "more"} as="rise" delay={i * 30} style={{ width: row.tile, height: row.tile, zIndex: on ? 2 : 1 }}>
              <View style={{ flex: 1, transformOrigin: "50% 100%", transform: [{ translateY: -lens * 10 }, { scale: 1 + lens * 0.28 }] }}>
                <View style={[t ? styles.bareFace : styles.face, on && styles.faceOn]}>
                  {t ? (
                    <Avatar name={t.name} hue={t.avatar_hue ?? (t.kind === "group" ? 160 : 280)} src={t.avatar_url} size={row.tile - 8} radius={12} />
                  ) : (
                    <MoreHorizontal size={22} color={on ? palette.accent : palette.foreground} />
                  )}
                </View>
                {sent === i && (
                  <Appear as="pop" style={styles.check}>
                    <Check size={11} strokeWidth={3.5} color={palette.accentInk} />
                  </Appear>
                )}
              </View>
            </Appear>
          );
        })}
      </View>
    </View>
  );
  return { press, overlay };
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 60 },
  names: { position: "absolute", width: 200 },
  // rounded-full bg-elevated px-2.5 py-1 text-[12px] font-bold ring-1 ring-border
  name: { borderRadius: 999, backgroundColor: palette.elevated, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 10, paddingVertical: 4 },
  nameText: { color: palette.foreground, fontFamily: family.bold, fontSize: 12 },
  ask: { color: palette.muted, fontFamily: family.semibold },
  // bg-black/[0.72], the web's veil for a bare row.
  dim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0, 0, 0, 0.72)" },
  // No card: the same row of tiles, with nothing drawn behind them.
  row: { position: "absolute", flexDirection: "row", alignItems: "flex-end", gap: ROW_GAP, padding: ROW_PAD },
  face: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden", borderRadius: 16, borderWidth: 2, borderColor: "transparent", backgroundColor: palette.surface },
  /** A face needs no tile under it; More keeps one, or it is a floating glyph. */
  bareFace: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden", borderRadius: 16, borderWidth: 2, borderColor: "transparent", backgroundColor: "transparent" },
  faceOn: { borderColor: palette.accent, backgroundColor: "rgba(163, 230, 53, 0.15)" },
  check: { position: "absolute", right: -4, bottom: -4, width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: palette.accent, borderWidth: 2, borderColor: palette.elevated },
});
