import { useRef, useState } from "react";
import {
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import Svg, { Circle } from "react-native-svg";
import * as ImagePicker from "expo-image-picker";
import { uuid } from "expo";
import { ArrowLeft, Droplet, ImagePlus, Music, PenLine, Send, Smile, Trash2, Type, Undo2, X } from "lucide-react-native";
import {
  COVER_H,
  COVER_W,
  FONTS,
  MAX_LETTER_BODY,
  MAX_LETTER_ITEMS,
  PAPERS,
  SEAL_HOLD_MS,
  SHEET_H,
  SHEET_W,
  STICKERS,
  openingLine,
  paperOf,
  WAXES,
  type FontKey,
  type LetterItem,
  type LetterStamp,
  type PaperKey,
  type StampKey,
  type StickerKey,
  type WaxKey,
} from "@hypefy/core/dm-letter";
import type { Track } from "@hypefy/core/track";
import { uploadChatPhoto } from "@/messages/send-photo";
import { renderWithManipulator } from "@/create/render";
import { TrackPicker } from "@/music/TrackPicker";
import { supabase } from "@/supabase";
import { family, palette } from "@/theme";
import { useLetterFonts } from "@/letters/fonts";
import { LETTER_FAMILY } from "@/letters/fonts";
import { LetterCover, LetterDisc, LetterPhoto, LetterSheet, LetterSticker, LetterStampArt, WaxSeal } from "@/letters/LetterArt";

/**
 * Writing a letter on the phone: the website's
 * src/components/letters/LetterComposer.tsx, step for step — pick the
 * paper, write on it, then dress the envelope and hold the seal. Nothing
 * is sent until the wax has set.
 *
 * Forced by the platform, and so different here:
 *  - **Dragging and drawing use PanResponder**, not pointer events, which
 *    React Native has no equivalent of. The sheet's own 390 x 690 is the
 *    coordinate space either way, so an item lands where it does on the
 *    website.
 *  - **The photo goes up through uploadChatPhoto** (expo-image-manipulator
 *    redraws it), not the browser's shrinkForUpload. Same private
 *    chat-media bucket, same shape of name.
 *  - **The letter cannot be saved as a picture from the phone.** That needs
 *    a native screenshot module (react-native-view-shot or
 *    expo-media-library), neither of which is in the installed build, so
 *    adding one would orphan the runtime that OTA updates target. Reading
 *    and writing work; saving is the website's for now.
 */

type Step = "paper" | "write" | "seal";
type Tool = "font" | "ink" | "photo" | "sticker" | "draw" | "song";

/** The website's INKS, the same five. */
const INKS = [
  ["Red", "#c23a2e"],
  ["Blue", "#2e5fa3"],
  ["Green", "#3f7a45"],
  ["Pink", "#d64c7f"],
  ["Gold", "#b98516"],
] as const;

const STAMPS: StampKey[] = ["heart", "star", "moon", "leaf"];
/** Where the bin sits on the paper, and how near counts as over it (the web's BIN). */
const BIN = { x: 195, y: 634, r: 56 };

export function LetterComposer({
  senderId,
  toName,
  fromName,
  bottomInset = 0,
  onCancel,
  onSend,
}: {
  senderId: string;
  toName?: string | null;
  fromName?: string | null;
  bottomInset?: number;
  onCancel: () => void;
  onSend: (letter: {
    body: string;
    paper: PaperKey;
    envelope: PaperKey;
    wax: WaxKey;
    font: FontKey;
    ink: string | null;
    items: LetterItem[];
    stamp: LetterStamp;
    allowSave: boolean;
  }) => Promise<boolean>;
}) {
  useLetterFonts();
  const { width: screenW } = useWindowDimensions();
  const sheetWidth = Math.min(352, screenW - 36);
  const k = sheetWidth / SHEET_W;
  const sealId = "compose";

  const [step, setStep] = useState<Step>("paper");
  const [paper, setPaper] = useState<PaperKey>("plain");
  const [envelope, setEnvelope] = useState<PaperKey | null>(null);
  const [wax, setWax] = useState<WaxKey | null>(null);
  const [font, setFont] = useState<FontKey>("hand");
  const [ink, setInk] = useState<string | null>(null);
  const [body, setBody] = useState<string | null>(null);
  const [items, setItems] = useState<LetterItem[]>([]);
  const [stamp, setStamp] = useState<LetterStamp>({ kind: "heart", x: 14, y: 128 });
  const [allowSave, setAllowSave] = useState(true);
  const [tool, setTool] = useState<Tool>("font");
  const [held, setHeld] = useState<number | null>(null);
  const [overBin, setOverBin] = useState(false);
  const [press, setPress] = useState<0 | 1 | 2>(0);
  const [sending, setSending] = useState(false);
  const [songOpen, setSongOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const p = paperOf(paper);
  const env = envelope ?? paper;
  const seal = wax ?? paperOf(env).wax;
  const words = body ?? openingLine(paper, toName);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const addSticker = (s: StickerKey) =>
    setItems((cur) =>
      cur.length >= MAX_LETTER_ITEMS
        ? cur
        : cur.concat([{ k: "sticker", s, x: 150 + ((cur.length * 37) % 120), y: 300 + ((cur.length * 29) % 110), r: [9, -8, 5][cur.length % 3] ?? 0 }]),
    );

  const addSong = (t: Track) => {
    setSongOpen(false);
    setItems((cur) => [
      ...cur.filter((i) => i.k !== "song"),
      { k: "song", x: 18, y: 560, title: t.title, artist: t.artist, ...(t.preview ? { src: t.preview } : {}), ...(t.artwork ? { art: t.artwork } : {}) },
    ]);
  };

  /** A photo on the paper, into the same private chat-media bucket as a photo sent in this chat. */
  const addPhoto = async () => {
    if (items.length >= MAX_LETTER_ITEMS || uploading) return;
    const chosen = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (chosen.canceled) return;
    const a = chosen.assets[0];
    if (!a) return;
    setUploading(true);
    setError(null);
    const up = await uploadChatPhoto({
      bucket: supabase.storage.from("chat-media") as never,
      render: renderWithManipulator,
      newId: () => uuid.v4(),
      userId: senderId,
      photo: { uri: a.uri, width: a.width, height: a.height },
    });
    setUploading(false);
    if (!up) {
      setError("That photo did not go up. Try again.");
      return;
    }
    setItems((cur) => cur.concat([{ k: "photo", src: up.url, x: 132, y: 330, r: -3 }]));
  };

  /** Drag one item around the paper, and over the bin to lose it. */
  const dragFor = (i: number) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        setHeld(i);
        setOverBin(false);
      },
      onPanResponderMove: (_e, g) => {
        setItems((cur) =>
          cur.map((it, n) => {
            if (n !== i || it.k === "ink") return it;
            const x = it.x + g.dx / k;
            const y = it.y + g.dy / k;
            setOverBin(Math.hypot(x - BIN.x, y - BIN.y) < BIN.r);
            return { ...it, x, y };
          }),
        );
        // dx and dy are from the start of the gesture, so each move is relative to the last.
        g.dx = 0;
        g.dy = 0;
      },
      onPanResponderRelease: () => {
        // Where it was let go decides, so nothing has to be remembered
        // between the moves.
        setItems((cur) => {
          const it = cur[i];
          const over = it && it.k !== "ink" && Math.hypot(it.x - BIN.x, it.y - BIN.y) < BIN.r;
          return over ? cur.filter((_, n) => n !== i) : cur;
        });
        setHeld(null);
        setOverBin(false);
      },
      onPanResponderTerminate: () => {
        setHeld(null);
        setOverBin(false);
      },
    });

  /**
   * Drawing and signing with a finger, straight onto the paper. Made on
   * each draw so that it holds the ink you picked and the paper's scale;
   * the items themselves are changed through setItems, never read here.
   */
  const pen = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      const x = e.nativeEvent.locationX / k;
      const y = e.nativeEvent.locationY / k;
      setItems((cur) => cur.concat([{ k: "ink", d: `M${x.toFixed(0)} ${y.toFixed(0)}l.1 0`, c: ink ?? p.accent }]));
    },
    onPanResponderMove: (e) => {
      const x = e.nativeEvent.locationX / k;
      const y = e.nativeEvent.locationY / k;
      setItems((cur) => {
        const last = cur[cur.length - 1];
        if (!last || last.k !== "ink") return cur;
        return cur.slice(0, -1).concat([{ ...last, d: `${last.d}L${x.toFixed(0)} ${y.toFixed(0)}` }]);
      });
    },
  });

  const undoInk = () =>
    setItems((cur) => {
      const i = [...cur].reverse().findIndex((x) => x.k === "ink");
      return i < 0 ? cur : cur.filter((_, n) => n !== cur.length - 1 - i);
    });

  const holdSeal = () => {
    if (press === 2) return;
    setPress(1);
    holdTimer.current = setTimeout(() => setPress(2), SEAL_HOLD_MS);
  };
  const letGo = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    setPress((cur) => (cur === 1 ? 0 : cur));
  };

  const send = async () => {
    if (press !== 2 || sending) return;
    setSending(true);
    setError(null);
    const ok = await onSend({
      body: words.slice(0, MAX_LETTER_BODY),
      paper,
      envelope: env,
      wax: seal,
      font,
      ink,
      items,
      stamp,
      allowSave,
    });
    setSending(false);
    if (!ok) setError("That letter did not go. Try again.");
  };

  if (step === "paper") {
    return (
      <View style={styles.screen}>
        <View style={styles.headRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onCancel} style={styles.icon}>
            <X size={20} color="#fff" />
          </Pressable>
          <Text accessibilityRole="header" style={styles.headTitle}>Pick a paper</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.papers}>
          {PAPERS.map((q) => (
            <Pressable
              key={q.key}
              accessibilityRole="button"
              accessibilityLabel={`${q.name} paper`}
              onPress={() => {
                setPaper(q.key);
                setStep("write");
              }}
              style={styles.paperPick}
            >
              <LetterSheet paper={q.key} font="hand" body={openingLine(q.key, toName)} to={toName} from={fromName} width={238} rounded={12} />
              <Text style={styles.paperName}>{q.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Text style={styles.note}>
          {toName ? `For @${toName}. They see the envelope until they break the seal.` : "They see the envelope until they break the seal."}
        </Text>
      </View>
    );
  }

  if (step === "write") {
    const f = FONTS.find((x) => x.key === font);
    const song = items.find((i) => i.k === "song");
    return (
      <View style={styles.screen}>
        <View style={styles.writeHead}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to the papers" onPress={() => setStep("paper")} style={styles.icon}>
            <ArrowLeft size={20} color="#fff" />
          </Pressable>
          <Text style={styles.who}>{toName ? `@${toName}` : "Your letter"}</Text>
          <Pressable accessibilityRole="button" onPress={() => setStep("seal")} style={styles.sealBtn}>
            <Text style={styles.sealBtnLabel}>Seal</Text>
          </Pressable>
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <View style={styles.stage}>
          <View style={{ width: sheetWidth, height: Math.round(SHEET_H * k) }}>
            <LetterSheet paper={paper} font={font} ink={ink} body="" to={toName} from={fromName} width={sheetWidth} />
            <TextInput
              accessibilityLabel="Your letter"
              value={words}
              onChangeText={setBody}
              maxLength={MAX_LETTER_BODY}
              multiline
              style={{
                position: "absolute",
                left: 44 * k,
                top: p.bodyY * k,
                width: 302 * k,
                height: (p.fromY - 8 - p.bodyY) * k,
                padding: 0,
                fontFamily: LETTER_FAMILY[font],
                fontSize: (f?.size ?? 27) * k,
                lineHeight: 36 * k,
                color: ink ?? p.ink,
              }}
            />
            {items.map((it, i) =>
              it.k === "sticker" ? (
                <View
                  key={i}
                  accessibilityLabel={`Move the ${it.s} sticker`}
                  {...dragFor(i).panHandlers}
                  style={{
                    position: "absolute",
                    left: it.x * k,
                    top: it.y * k,
                    transform: [{ rotate: `${it.r}deg` }, { scale: held === i ? (overBin ? 0.45 : 1.08) : 1 }],
                    opacity: held === i && overBin ? 0.75 : 1,
                  }}
                >
                  <LetterSticker s={it.s} size={58 * k} />
                </View>
              ) : it.k === "photo" || it.k === "song" ? (
                <View
                  key={i}
                  accessibilityLabel={it.k === "photo" ? "Move the photo" : "Move the song"}
                  {...dragFor(i).panHandlers}
                  style={{
                    position: "absolute",
                    left: it.x * k,
                    top: it.y * k,
                    transformOrigin: "0% 0%",
                    transform: [
                      { scale: k },
                      { rotate: `${it.k === "photo" ? it.r : 0}deg` },
                      { scale: held === i ? (overBin ? 0.45 : 1.06) : 1 },
                    ],
                    opacity: held === i && overBin ? 0.75 : 1,
                  }}
                >
                  {it.k === "photo" ? <LetterPhoto src={it.src} /> : <LetterDisc title={it.title} artist={it.artist} art={it.art} />}
                </View>
              ) : null,
            )}
            {tool === "draw" ? <View {...pen.panHandlers} style={StyleSheet.absoluteFill} /> : null}
            {held !== null ? (
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: (BIN.x - 34) * k,
                  top: (BIN.y - 34) * k,
                  width: 68 * k,
                  height: 68 * k,
                  borderRadius: 34 * k,
                  backgroundColor: overBin ? "#d92d2a" : "rgba(20,20,20,0.86)",
                  alignItems: "center",
                  justifyContent: "center",
                  transform: [{ scale: overBin ? 1.18 : 1 }],
                }}
              >
                <Trash2 size={26} color="#fff" />
              </View>
            ) : null}
          </View>
        </View>
        <View style={styles.chips}>
          {tool === "font"
            ? FONTS.map((x) => (
                <Pressable
                  key={x.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: font === x.key }}
                  onPress={() => setFont(x.key)}
                  style={[styles.chip, { flex: 1 }, font === x.key && styles.chipOn]}
                >
                  <Text style={[styles.chipLabel, { fontFamily: LETTER_FAMILY[x.key] }, font === x.key && styles.chipLabelOn]}>{x.name}</Text>
                </Pressable>
              ))
            : null}
          {tool === "ink"
            ? ([["Paper ink", p.ink] as const, ...INKS] as readonly (readonly [string, string])[]).map(([name, c]) => (
                <Pressable key={c} accessibilityRole="button" accessibilityLabel={`${name} ink`} onPress={() => setInk(c)} style={styles.inkBtn}>
                  <View style={[styles.inkDot, { backgroundColor: c }, (ink ?? p.ink) === c && styles.inkDotOn]} />
                </Pressable>
              ))
            : null}
          {tool === "sticker"
            ? STICKERS.map((s) => (
                <Pressable key={s} accessibilityRole="button" accessibilityLabel={`Add a ${s} sticker`} onPress={() => addSticker(s)} style={[styles.chip, styles.stickerChip]}>
                  <LetterSticker s={s} size={34} />
                </Pressable>
              ))
            : null}
          {tool === "photo" ? (
            <>
              <Pressable accessibilityRole="button" disabled={uploading} onPress={() => void addPhoto()} style={[styles.chip, styles.rowChip]}>
                <ImagePlus size={17} color="#fff" />
                <Text style={styles.chipLabel}>{uploading ? "Adding" : "Add a photo"}</Text>
              </Pressable>
              <Text style={styles.hint}>Drag it where you want it</Text>
            </>
          ) : null}
          {tool === "song" ? (
            <>
              <Pressable accessibilityRole="button" onPress={() => setSongOpen(true)} style={[styles.chip, styles.rowChip]}>
                <Music size={17} color="#fff" />
                <Text style={styles.chipLabel}>{song ? "Change the song" : "Add a song"}</Text>
              </Pressable>
              <Text numberOfLines={1} style={styles.hint}>
                {song && song.k === "song" ? `${song.title} · ${song.artist}` : "It starts when they open the letter"}
              </Text>
            </>
          ) : null}
          {tool === "draw" ? (
            <>
              <Text style={styles.hint}>Draw or sign with your finger</Text>
              <Pressable accessibilityRole="button" onPress={undoInk} style={[styles.chip, styles.rowChip]}>
                <Undo2 size={16} color="#fff" />
                <Text style={styles.chipLabel}>Undo</Text>
              </Pressable>
            </>
          ) : null}
        </View>
        <View style={[styles.tools, { paddingBottom: 14 + bottomInset }]}>
          {(
            [
              ["font", Type, "Font"],
              ["ink", Droplet, "Ink"],
              ["photo", ImagePlus, "Photo"],
              ["sticker", Smile, "Sticker"],
              ["draw", PenLine, "Draw"],
              ["song", Music, "Song"],
            ] as [Tool, typeof Type, string][]
          ).map(([key, Icon, label]) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: tool === key }}
              onPress={() => setTool(key)}
              style={[styles.tool, tool === key && styles.toolOn]}
            >
              <Icon size={20} color={tool === key ? "#fff" : "#a8a8a8"} />
              <Text style={[styles.toolLabel, tool === key && styles.toolLabelOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {songOpen ? <TrackPicker onClose={() => setSongOpen(false)} onSelect={addSong} bottomInset={bottomInset} /> : null}
      </View>
    );
  }

  const ring = 88;
  return (
    <View style={styles.screen}>
      <View style={styles.headRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to writing" onPress={() => setStep("write")} style={styles.icon}>
          <ArrowLeft size={20} color="#fff" />
        </Pressable>
      </View>
      <View style={styles.sealWords}>
        <Text style={styles.sealTitle}>{press === 2 ? "Sealed" : press === 1 ? "Keep holding" : "Dress it, then hold to seal"}</Text>
        <Text style={styles.sealNote}>
          {press === 2
            ? `Nobody reads it until ${toName ? `@${toName}` : "they"} break${toName ? "s" : ""} the seal.`
            : "Press and hold the envelope until the wax sets."}
        </Text>
      </View>
      <View style={styles.coverStage}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hold to seal the letter"
          onPressIn={holdSeal}
          onPressOut={letGo}
          style={{ transform: [{ scale: press === 1 ? 0.982 : press === 2 ? 1.01 : 1 }, { translateY: press === 1 ? 3 : 0 }] }}
        >
          <LetterCover envelope={env} wax={seal} stamp={stamp} to={toName} width={COVER_W} broken={false} sealId={sealId} />
          {press < 2 ? (
            <View style={{ position: "absolute", left: COVER_W / 2 - ring / 2, top: COVER_H * 0.46 - ring / 2, width: ring, height: ring, alignItems: "center", justifyContent: "center" }}>
              <Svg width={ring} height={ring} style={StyleSheet.absoluteFill}>
                <Circle cx={ring / 2} cy={ring / 2} r={ring / 2 - 1} stroke="rgba(255,255,255,0.55)" strokeWidth={2} strokeDasharray="6 7" fill="none" />
              </Svg>
              {press === 1 ? <WaxSeal wax={seal} size={74} id={`${sealId}-p`} /> : null}
            </View>
          ) : null}
        </Pressable>
      </View>
      <View style={styles.dressRow}>
        {WAXES.map((w) => (
          <Pressable key={w.key} accessibilityRole="button" accessibilityLabel={`${w.name} wax`} onPress={() => setWax(w.key)} style={[styles.dressCell, seal === w.key && styles.dressOn]}>
            <WaxSeal wax={w.key} size={38} id={`${sealId}-${w.key}`} />
          </Pressable>
        ))}
      </View>
      <View style={styles.dressRow}>
        {PAPERS.map((q) => (
          <Pressable key={q.key} accessibilityRole="button" accessibilityLabel={`${q.name} envelope`} onPress={() => setEnvelope(q.key)}>
            <View style={[styles.swatch, { backgroundColor: q.accent }, env === q.key && styles.swatchOn]} />
          </Pressable>
        ))}
      </View>
      <View style={styles.dressRow}>
        {STAMPS.map((s) => (
          <Pressable key={s} accessibilityRole="button" accessibilityLabel={`${s} stamp`} onPress={() => setStamp((cur) => ({ ...cur, kind: s }))} style={[styles.dressCell, stamp.kind === s && styles.dressOn]}>
            <LetterStampArt stamp={{ kind: s, x: 0, y: 0 }} width={34} frame="#555" />
          </Pressable>
        ))}
      </View>
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: allowSave }}
        onPress={() => setAllowSave((v) => !v)}
        style={styles.saveSwitch}
      >
        <Text style={styles.saveLabel}>{toName ? `@${toName} can save it as an image` : "They can save it as an image"}</Text>
        <View style={[styles.track, allowSave && styles.trackOn]}>
          <View style={[styles.knob, allowSave && styles.knobOn]} />
        </View>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        disabled={press !== 2 || sending}
        onPress={() => void send()}
        style={[styles.send, press === 2 && styles.sendOn, { marginBottom: 24 + bottomInset }]}
      >
        {sending ? (
          <Text style={[styles.sendLabel, press === 2 && styles.sendLabelOn]}>Sending</Text>
        ) : (
          <>
            <Send size={18} color={press === 2 ? "#0a0a0a" : "#8f8f8f"} />
            <Text style={[styles.sendLabel, press === 2 && styles.sendLabelOn]}>{toName ? `Send to @${toName}` : "Send"}</Text>
          </>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "#0a0a0a", zIndex: 80 },
  headRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 8 },
  headTitle: { fontFamily: family.extrabold, fontSize: 19, letterSpacing: -0.4, color: "#fff" },
  icon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  papers: { gap: 14, paddingHorizontal: 20, alignItems: "center" },
  paperPick: { alignItems: "center" },
  paperName: { marginTop: 12, fontFamily: family.extrabold, fontSize: 16, color: "#fff" },
  note: { marginHorizontal: 20, marginTop: 14, marginBottom: 24, fontFamily: family.medium, fontSize: 13.5, color: "#9a9a9a", textAlign: "center" },
  writeHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 6, paddingRight: 12, paddingVertical: 8 },
  who: { fontFamily: family.extrabold, fontSize: 15, color: "#fff" },
  sealBtn: { height: 40, paddingHorizontal: 18, borderRadius: 14, backgroundColor: "#f2f2f2", alignItems: "center", justifyContent: "center" },
  sealBtnLabel: { fontFamily: family.extrabold, fontSize: 14, color: "#0a0a0a" },
  error: { marginHorizontal: 16, marginBottom: 6, fontFamily: family.medium, fontSize: 13, color: "#ff9a93" },
  stage: { flex: 1, alignItems: "center", overflow: "hidden" },
  chips: { flexDirection: "row", gap: 8, alignItems: "center", paddingHorizontal: 14, height: 58 },
  chip: { height: 44, borderRadius: 15, paddingHorizontal: 14, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: "#f2f2f2" },
  chipLabel: { fontFamily: family.bold, fontSize: 14, color: "#e6e6e6" },
  chipLabelOn: { color: "#0a0a0a" },
  rowChip: { flexDirection: "row", gap: 8 },
  stickerChip: { width: 54, paddingHorizontal: 0 },
  inkBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  inkDot: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: "#555" },
  inkDotOn: { borderWidth: 3, borderColor: "#fff" },
  hint: { flex: 1, fontFamily: family.medium, fontSize: 13, color: "#9a9a9a" },
  tools: { flexDirection: "row", justifyContent: "space-around", paddingHorizontal: 8 },
  tool: { width: 58, height: 54, borderRadius: 16, alignItems: "center", justifyContent: "center", gap: 5 },
  toolOn: { backgroundColor: "#2a2a2a" },
  toolLabel: { fontFamily: family.bold, fontSize: 11.5, color: "#a8a8a8" },
  toolLabelOn: { color: "#fff" },
  sealWords: { paddingHorizontal: 32, alignItems: "center" },
  sealTitle: { fontFamily: family.extrabold, fontSize: 22, letterSpacing: -0.4, color: "#fff", textAlign: "center" },
  sealNote: { marginTop: 8, fontFamily: family.medium, fontSize: 14.5, lineHeight: 22, color: "#b4b4b4", textAlign: "center" },
  coverStage: { flex: 1, alignItems: "center", justifyContent: "center" },
  dressRow: { flexDirection: "row", gap: 10, justifyContent: "center", alignItems: "center", paddingHorizontal: 12, paddingVertical: 4, flexWrap: "wrap" },
  dressCell: { padding: 4, borderRadius: 16 },
  dressOn: { backgroundColor: "#2e2e2e" },
  swatch: { width: 38, height: 38, borderRadius: 13, borderWidth: 1, borderColor: "rgba(255,255,255,0.14)" },
  swatchOn: { borderWidth: 3, borderColor: "#fff" },
  saveSwitch: { marginHorizontal: 16, marginTop: 16, height: 54, borderRadius: 18, backgroundColor: "#171717", flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  saveLabel: { flex: 1, fontFamily: family.medium, fontSize: 14.5, color: "#fff" },
  track: { width: 46, height: 28, borderRadius: 14, backgroundColor: "#444" },
  trackOn: { backgroundColor: palette.accent },
  knob: { position: "absolute", top: 3, left: 3, width: 22, height: 22, borderRadius: 11, backgroundColor: "#fff" },
  knobOn: { left: 21 },
  send: { marginHorizontal: 16, marginTop: 12, height: 54, borderRadius: 18, backgroundColor: "#1e1e1e", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  sendOn: { backgroundColor: "#f2f2f2" },
  sendLabel: { fontFamily: family.extrabold, fontSize: 16, color: "#8f8f8f" },
  sendLabelOn: { color: "#0a0a0a" },
});
