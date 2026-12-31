import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { readOpenedLetter, type LetterCard, type OpenedLetter } from "@hypefy/core/dm-letter";
import { supabase } from "@/supabase";
import { LetterCover, LetterSheet } from "@/letters/LetterArt";
import { useLetterFonts } from "@/letters/fonts";
import { family, palette } from "@/theme";

const COVER = 230;
/** How far the paper climbs out of the envelope before you open it. */
const PEEK = 196;

/**
 * A letter in the thread: the web's LetterBubble.
 *
 * It arrives sealed. Tapping cracks the wax where it sits and fetches the
 * words — they are not in the message — and the paper climbs out far enough
 * to read. Tapping the paper opens it full screen.
 */
export function LetterBubble({
  card,
  messageId,
  mine,
  senderName,
  toName,
  onRead,
  onHold,
}: {
  card: LetterCard;
  messageId: string;
  mine: boolean;
  senderName?: string | null;
  toName?: string | null;
  onRead: (letter: OpenedLetter, card: LetterCard) => void;
  onHold?: () => void;
}) {
  useLetterFonts();
  const [stage, setStage] = useState<"sealed" | "out">("sealed");
  const [letter, setLetter] = useState<OpenedLetter | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const breakSeal = useCallback(async () => {
    if (busy || stage !== "sealed") return;
    setBusy(true);
    setFailed(false);
    const { data, error } = await supabase.rpc("open_letter", { p_message_id: messageId });
    const opened = error ? null : readOpenedLetter(data);
    setBusy(false);
    if (!opened) {
      setFailed(true);
      return;
    }
    setLetter(opened);
    setStage("out");
  }, [busy, messageId, stage]);

  return (
    <View style={{ width: COVER }}>
      <View style={{ width: COVER, height: 152 + PEEK }}>
        {/* The paper, behind the envelope, out of it once the seal is broken. */}
        <View style={{ position: "absolute", left: 18, top: 0, width: COVER - 36, height: PEEK + 40, overflow: "hidden" }}>
          {letter ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Read the letter"
              onPress={() => onRead(letter, card)}
              onLongPress={onHold}
              style={{ position: "absolute", left: 0, bottom: stage === "out" ? 0 : -(PEEK + 40) }}
            >
              <LetterSheet
                paper={letter.paper}
                font={letter.font}
                ink={letter.ink}
                body={letter.body}
                items={letter.items}
                to={toName}
                from={senderName}
                width={COVER - 36}
                rounded={6}
              />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            mine
              ? `Your letter to @${toName ?? "them"}, ${card.opened ? "opened" : "still sealed"}`
              : `Letter from @${senderName ?? "them"}. Tap to break the seal`
          }
          disabled={stage !== "sealed" || busy}
          onPress={() => void breakSeal()}
          onLongPress={onHold}
          style={{ position: "absolute", left: 0, bottom: 0 }}
        >
          <LetterCover
            envelope={card.envelope}
            wax={card.wax}
            stamp={card.stamp}
            to={toName}
            width={COVER}
            broken={stage !== "sealed"}
            sealId={`b${messageId.replace(/-/g, "")}`}
          />
        </Pressable>
      </View>
      <Text style={styles.line}>
        {failed
          ? "That letter could not be opened. Try again."
          : stage === "out"
            ? "Tap the letter to read it"
            : busy
              ? "Opening"
              : mine
                ? card.opened
                  ? `Opened by @${toName ?? "them"}`
                  : "Sealed. You can still take it back"
                : "Tap to break the seal"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { marginTop: 6, marginHorizontal: 2, fontFamily: family.medium, fontSize: 12, color: palette.faint },
});
