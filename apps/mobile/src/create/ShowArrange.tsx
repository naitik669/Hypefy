import { useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PanResponderInstance,
} from "react-native";
import * as Haptics from "expo-haptics";
import Svg, { Path } from "react-native-svg";
import { ChevronRight, Music, PenLine, Trash2, Undo2, X } from "lucide-react-native";
import type { Stroke } from "@hypefy/core/draw-brushes";
import type { Drawing } from "@hypefy/core/draw-svg";
import {
  MAX_LAYERS,
  MAX_LAYER_TEXT,
  nextLook,
  readLayers,
  typedValue,
  type LayerPayload,
  type ShowLayer,
} from "@hypefy/core/show-layers";
import { lookName } from "@hypefy/core/show-looks";
import { EMPTY_STICKER_STATE } from "@hypefy/core/show-stickers";
import type { Point } from "@hypefy/core/transform-gesture";
import { LayerStack, type LiveState } from "@/shows/LayerStack";
import { Plate } from "@/shows/plate";
import { WHEEL, discWedges, wedge } from "@/shows/layers";
import {
  HOLD_MS,
  addLayer,
  colourColumn,
  finishTagIn,
  freshId,
  gripDown,
  gripMove,
  gripUp,
  holdCounts,
  isTagType,
  opensAs,
  cardFor,
  placeEmbedIn,
  placeSongIn,
  restoreIn,
  restyleIn,
  clockIn,
  finishCardIn,
  isCardKey,
  writeCardIn,
  paintIn,
  photoTint,
  placeIn,
  swatchOf,
  typeTagIn,
  writeTextIn,
  type Grip,
  type TagType,
} from "@/create/arrange";
import { renderWithManipulator } from "@/create/render";
import { EmojiSheet, ShowTray, type TrayKey } from "@/create/ShowTray";
import { ShowCardEditor } from "@/create/ShowCardEditor";
import { EmbedEditor, EmbedSheet } from "@/create/ShowEmbeds";
import { ShowMusicEditor } from "@/create/ShowMusicEditor";
import { DrawLayer, DrawTools } from "@/create/ShowDraw";
import { TrackPicker } from "@/music/TrackPicker";
import { songPayload } from "@/music/tune";
import type { EmbedState } from "@/shows/embeds";
import { supabase } from "@/supabase";
import { CountdownWhen } from "@/create/CountdownWhen";
import { isCard } from "@hypefy/core/show-cards";
import { ShowTagWriter } from "@/create/ShowTagWriter";
import { useBack } from "@/nav/use-back";
import { palette, family } from "@/theme";

/**
 * Arranging a photo Show before it is captioned: the web's ShowEditor
 * (src/components/shows/ShowEditor.tsx), as CreateScreen's ShowArrange
 * opens it. The editor is the Show: every layer is drawn by the same
 * LayerStack the viewer uses, so what is arranged is what people get.
 *
 * A tap selects what is under it, and a tap on what is already selected
 * opens it to be written on. A drag moves it and the bin comes up; let go
 * over the bin and it is gone. Two fingers pinch it to size and twist it,
 * wherever the second one lands. A still finger held down pops its colours
 * up beside it. The rules are in arrange.ts; this is the drawing.
 *
 * Step one (17 Dec 2026): words, emoji, @mentions, #tags, places, the time
 * and links. Step two, the same day: polls, quizzes, questions, Hype
 * sliders, countdowns, Add yours and the Hype meter, placed from the tray
 * and written on in ShowCardEditor; a tap on a clock opens the countdown's
 * time picker, as the web's does. Not here yet: the Hype card and embeds
 * (the phone does not draw them), Music (the songs step) and Draw (the
 * drawing step).
 *
 * Forced by the platform:
 * - The frame's size is taken once, when it first lays out, and kept: on
 *   Android the window shrinks for the keyboard, and a frame that shrank
 *   with it would slide every layer up while words are typed.
 * - The colour wheel's conic gradient is cut into wedges, as the song
 *   disc is (react-native-svg has no conic gradient).
 * - Haptics are expo-haptics' selection and light impact, the web's
 *   haptics.select and haptics.tap on a phone.
 */

type Frame = { width: number; height: number };

/** Drawn, not answered: the stickers are being arranged, not used. */
/** Dimmed on the tray until we know whose card it would be (the web's HYPECARD_ONLY). */
const HYPECARD_ONLY: ReadonlySet<TrayKey> = new Set<TrayKey>(["hypecard"]);

const ARRANGING: LiveState = {
  showId: "",
  polls: {},
  answers: {},
  stickers: EMPTY_STICKER_STATE,
  isAuthor: false,
  hyped: false,
  onHype: () => {},
  preview: true,
};

type Box<T> = { current: T };
type PanActs = {
  down(at: Point): boolean;
  move(points: Point[]): void;
  up(last: Point): void;
  cancel(): void;
};

/** The gesture, made once; its callbacks read the box when a finger moves, never during render. */
function useArrangePan(acts: Box<PanActs>, origin: Box<Point>): PanResponderInstance {
  const [pan] = useState(() => makeArrangePan(acts, origin));
  return pan;
}

function makeArrangePan(acts: Box<PanActs>, origin: Box<Point>): PanResponderInstance {
  const pointsOf = (e: GestureResponderEvent): Point[] =>
    e.nativeEvent.touches.map((t) => ({ x: t.pageX - origin.current.x, y: t.pageY - origin.current.y }));
  const lastOf = (e: GestureResponderEvent): Point => {
    const t = e.nativeEvent.changedTouches[0] ?? e.nativeEvent;
    return { x: t.pageX - origin.current.x, y: t.pageY - origin.current.y };
  };
  return PanResponder.create({
    onStartShouldSetPanResponder: (e) => {
      // Where the frame is on the screen, from the finger itself: the frame
      // and the photo filling it are the only things a finger can land on
      // here (the layers and the bin take no touches), so the page point
      // less the point within them is the frame's corner.
      const { pageX, pageY, locationX, locationY } = e.nativeEvent;
      origin.current = { x: pageX - locationX, y: pageY - locationY };
      return acts.current.down(lastOf(e));
    },
    onMoveShouldSetPanResponder: () => false,
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (e) => acts.current.move(pointsOf(e)),
    onPanResponderRelease: (e) => acts.current.up(lastOf(e)),
    onPanResponderTerminate: () => acts.current.cancel(),
  });
}

export function ShowArrange({
  photoUri,
  initial,
  initialStrokes = [],
  busy = false,
  onCancel,
  onDone,
  topInset,
  bottomInset,
}: {
  photoUri: string;
  /** An Add yours carried from the Show being answered, in the place it was. */
  initial: ShowLayer[];
  /** What was drawn last time, coming back from the caption. */
  initialStrokes?: Stroke[];
  busy?: boolean;
  onCancel: () => void;
  /** The layers, and what was drawn with the frame it was drawn on (web ShowDrawing), or null. */
  onDone: (layers: ShowLayer[], drawing: Drawing | null) => void;
  topInset: number;
  bottomInset: number;
}) {
  const [layers, setLayers] = useState<ShowLayer[]>(initial);
  const [selected, setSelected] = useState<string | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [tagging, setTagging] = useState<string | null>(null);
  const [carding, setCarding] = useState<string | null>(null);
  const [clocking, setClocking] = useState<string | null>(null);
  /** The embed's styles open, with the layer as it was, for Cancel. */
  const [styling, setStyling] = useState<{ id: string; before: ShowLayer } | null>(null);
  const [embedding, setEmbedding] = useState(false);
  /** The song sheet is up (web picking === "music"). */
  const [songs, setSongs] = useState(false);
  /** A song whose styles and part are being chosen, and how it was (web tuning). */
  const [tuning, setTuning] = useState<{ id: string; before: ShowLayer } | null>(null);
  /** Drawing, and what has been drawn: painted into the photo when it is posted (web ShowEditor). */
  const [drawing, setDrawing] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>(initialStrokes);
  /** What a picked post or Shot looks like, already in hand: the layer stores only its id. */
  const [embeds, setEmbeds] = useState<Record<string, EmbedState>>({});
  const live = useMemo<LiveState>(() => ({ ...ARRANGING, embeds }), [embeds]);
  /** Whose Hype card one would be: until it is known, the tile is dimmed. */
  const [me, setMe] = useState<string | null>(null);
  useEffect(() => {
    let dropped = false;
    void supabase.auth.getUser().then((res) => {
      if (!dropped) setMe(res.data.user?.id ?? null);
    });
    return () => {
      dropped = true;
    };
  }, []);
  const [tray, setTray] = useState(false);
  const [picking, setPicking] = useState(false);
  /** One step back, which is the one people actually reach for. */
  const [previous, setPrevious] = useState<ShowLayer[] | null>(null);
  const [drag, setDrag] = useState<{ id: string; hot: boolean } | null>(null);
  const [holding, setHolding] = useState<string | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [ambient, setAmbient] = useState<string | null>(null);

  const origin = useRef<Point>({ x: 0, y: 0 });
  const grip = useRef<Grip | null>(null);
  const fingers = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** The photo's own colour, deepened, for the Ambient look. Read once. */
  useEffect(() => {
    let dropped = false;
    void (async () => {
      const tint = await photoTint(photoUri, renderWithManipulator);
      if (!dropped && tint) setAmbient(tint);
    })();
    return () => {
      dropped = true;
    };
  }, [photoUri]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const acts = useRef<PanActs>({ down: () => false, move: () => {}, up: () => {}, cancel: () => {} });
  useEffect(() => {
    const stopTimer = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    acts.current = {
      down(at) {
        if (!frame) return false;
        const g = gripDown(layers, selected, at, frame);
        setHolding(null);
        if (!g) return false;
        grip.current = g;
        fingers.current = 1;
        stopTimer();
        if (!g.empty) {
          timer.current = setTimeout(() => {
            const now = grip.current;
            if (!now || !holdCounts(now, fingers.current)) return;
            grip.current = { ...now, held: true };
            setSelected(now.id);
            setHolding(now.id);
            void Haptics.selectionAsync().catch(() => {});
          }, HOLD_MS);
        }
        return true;
      },
      move(points) {
        const g = grip.current;
        if (!g || !frame) return;
        fingers.current = points.length;
        const step = gripMove(g, points, frame);
        if (step.grip.pinch && !g.pinch) {
          stopTimer();
          setHolding(null);
        }
        if (step.grip.moved && !g.moved) stopTimer();
        grip.current = step.grip;
        if (step.remember) setPrevious(layers);
        if (step.select) setSelected(step.grip.id);
        if (step.placed) {
          const placed = step.placed;
          setLayers((l) => placeIn(l, step.grip.id, placed));
        }
        if (step.hot !== null) {
          const hot = step.hot;
          setDrag((d) => (d && d.id === step.grip.id && d.hot === hot ? d : { id: step.grip.id, hot }));
        }
      },
      up(last) {
        const g = grip.current;
        grip.current = null;
        fingers.current = 0;
        stopTimer();
        setDrag(null);
        if (!g || !frame) return;
        const end = gripUp(g, last, frame);
        if (end.kind === "bin") {
          setLayers((l) => l.filter((layer) => layer.id !== end.id));
          setSelected(null);
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        } else if (end.kind === "deselect") {
          setSelected(null);
        } else if (end.kind === "select") {
          setSelected(end.id);
        } else if (end.kind === "open") {
          const layer = layers.find((l) => l.id === end.id) ?? null;
          const as = opensAs(layer);
          if (as === "text") setWriting(end.id);
          else if (as === "tag") setTagging(end.id);
          else if (as === "card") setCarding(end.id);
          else if (as === "clock") setClocking(end.id);
          else if (as === "embed" && layer) setStyling({ id: end.id, before: layer });
          else if (as === "music" && layer) setTuning({ id: end.id, before: layer });
        }
      },
      cancel() {
        grip.current = null;
        fingers.current = 0;
        stopTimer();
        setDrag(null);
      },
    };
  });
  const pan = useArrangePan(acts, origin);

  const chosen = layers.find((l) => l.id === selected) ?? null;
  const full = layers.length >= MAX_LAYERS;

  function add(type: ShowLayer["type"], payload: LayerPayload): string | null {
    const id = freshId();
    const next = addLayer(layers, type, payload, id);
    if (!next) return null;
    setPrevious(layers);
    setLayers(next);
    setSelected(id);
    return id;
  }

  /** A tray tile: written on the card, typed on the sticker, stamped, or the emoji grid. */
  function place(key: TrayKey) {
    setTray(false);
    if (key === "embed") {
      setEmbedding(true);
    } else if (key === "hypecard") {
      if (me) add("hypecard", { ownerId: me });
    } else if (isCardKey(key)) {
      // Placed blank and written on the sticker itself.
      const card = cardFor(key);
      const id = add(card.type, card.payload);
      if (id) setCarding(id);
    } else if (key === "location" || key === "hashtag" || key === "mention" || key === "link") {
      const blank =
        key === "location" ? { place: "" } : key === "hashtag" ? { tag: "" } : key === "mention" ? { username: "" } : { url: "" };
      const id = add(key, blank);
      if (id) setTagging(id);
    } else if (key === "time") {
      add("time", { at: new Date().toISOString() });
    } else {
      // The grid, not a blank emoji: readLayers drops an emoji layer with no emoji.
      setPicking(true);
    }
  }

  function paint(look: number) {
    if (!chosen) return;
    setPrevious(layers);
    setLayers((l) => paintIn(l, chosen.id, look, ambient));
  }

  function nextColour() {
    if (!chosen) return;
    paint(nextLook(chosen.type, chosen.look));
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }

  function writeText(value: string, done: boolean) {
    if (!writing) return;
    const out = writeTextIn(layers, writing, value, done);
    if (!out) return;
    setLayers(out.layers);
    if (out.gone) {
      setWriting(null);
      setSelected(null);
    }
  }

  const tag = layers.find((l) => l.id === tagging) ?? null;
  const held = layers.find((l) => l.id === holding) ?? null;
  const writingLayer = layers.find((l) => l.id === writing) ?? null;
  const cardLayer = layers.find((l) => l.id === carding) ?? null;
  const clockLayer = layers.find((l) => l.id === clocking) ?? null;
  const styled = layers.find((l) => l.id === styling?.id) ?? null;
  const tuned = layers.find((l) => l.id === tuning?.id) ?? null;
  const editingAny = !!tagging || writing !== null || !!carding || !!clocking || !!styling || embedding || !!tuning || songs || drawing;

  const finishTag = () => {
    if (tagging) setLayers((l) => finishTagIn(l, tagging));
    setTagging(null);
  };
  const cancelStyling = () => {
    if (styling) setLayers((l) => restoreIn(l, styling.before));
    setStyling(null);
  };
  const cancelTuning = () => {
    if (tuning) setLayers((l) => restoreIn(l, tuning.before));
    setTuning(null);
  };

  /*
   * Android's own Back puts away whatever is on top, the last opened first,
   * the way its own button does; with nothing open it is the X. None of
   * these is a Modal, so none hears Back by itself. A card being written
   * answers for itself (ShowCardEditor).
   */
  useBack(() => {
    if (busy) return true;
    if (picking) setPicking(false);
    else if (tray) setTray(false);
    else if (embedding) setEmbedding(false);
    else if (songs) setSongs(false);
    else if (drawing) setDrawing(false);
    else if (tuning) cancelTuning();
    else if (styling) cancelStyling();
    else if (clocking) setClocking(null);
    else if (tagging) finishTag();
    else if (writing !== null) {
      writeText(writingLayer ? typedValue(writingLayer) : "", true);
      setWriting(null);
    } else if (selected) {
      setSelected(null);
      setHolding(null);
    } else onCancel();
    return true;
  });

  return (
    <View
      style={styles.screen}
      onLayout={(e: LayoutChangeEvent) => {
        // Taken once and kept: the keyboard must not move the layers.
        const { width, height } = e.nativeEvent.layout;
        if (frame || width <= 0 || height <= 0) return;
        setFrame({ width, height });
      }}
    >
      <View
        style={frame ? [styles.frame, { width: frame.width, height: frame.height }] : StyleSheet.absoluteFill}
        {...pan.panHandlers}
      >
        <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel="Your Show" />
        {/* What was drawn sits on the photo, under every sticker. */}
        {frame && <DrawLayer strokes={strokes} frame={frame} />}

        {/* The bin, while something is dragged; drawn under the layers so the sticker passes over it. */}
        {drag && (
          <View pointerEvents="none" style={[styles.bin, { bottom: 40 }]}>
            <View style={[styles.binTile, drag.hot ? styles.binHot : styles.binCold]}>
              <Trash2 size={drag.hot ? 30 : 26} strokeWidth={2.4} color="#fff" />
            </View>
            <Text style={styles.binText}>{drag.hot ? "Let go to delete" : "Drag here to delete"}</Text>
          </View>
        )}

        {frame &&
          layers.map((layer) => (
            <View
              key={layer.id}
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                // Drawn by its editor while it is open, as the web hides it underneath.
                styling?.id === layer.id || tuning?.id === layer.id || carding === layer.id ? styles.hidden : drag?.id === layer.id && drag.hot ? styles.halfGone : null,
              ]}
            >
              <LayerStack layers={[layer]} frame={frame} live={live} />
            </View>
          ))}
      </View>

      {/* The rail; put away while anything is selected, dragged or typed. */}
      {!selected && !drag && !editingAny && (
        <View style={[styles.rail, { top: topInset + 8 }]}>
          <RailButton
            label="Add text"
            disabled={full}
            onPress={() => {
              const id = add("text", { text: "" });
              if (id) setWriting(id);
            }}
          >
            <Text style={styles.aa}>Aa</Text>
          </RailButton>
          <RailButton label="Add something" disabled={full} onPress={() => setTray((t) => !t)}>
            <PeelIcon />
          </RailButton>
          <RailButton label="Add music" disabled={full} onPress={() => setSongs(true)}>
            <Music size={26} strokeWidth={2.5} color="#fff" />
          </RailButton>
          <RailButton label="Draw" onPress={() => setDrawing(true)}>
            <PenLine size={26} strokeWidth={2.5} color="#fff" />
          </RailButton>
          <RailButton
            label="Undo"
            disabled={!previous}
            onPress={() => {
              if (!previous) return;
              setLayers(previous);
              setPrevious(null);
              setSelected(null);
            }}
          >
            <Undo2 size={26} strokeWidth={2.5} color="#fff" />
          </RailButton>
        </View>
      )}

      {!drag && !editingAny && (
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onCancel} style={[styles.close, { top: topInset + 8 }]}>
          <X size={26} strokeWidth={2.6} color="#fff" style={styles.glyph} />
        </Pressable>
      )}

      {/* While something is selected: its colour wheel up top, and Done where the rail was. */}
      {chosen && !drag && !editingAny && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Change colour (now ${lookName(chosen.type, chosen.look)})`}
            onPress={nextColour}
            style={({ pressed }) => [styles.wheel, { top: topInset + 12 }, pressed && styles.pressed]}
          >
            <Svg width={38} height={38} style={StyleSheet.absoluteFill}>
              {discWedges(42, WHEEL, 0).map((w) => (
                <Path key={w.from} d={wedge(19, w.from, w.to + 0.5)} fill={w.color} />
              ))}
            </Svg>
            <Plate css={{ background: swatchOf(chosen, ambient), borderRadius: 7, border: "2px solid #ffffff" }} style={styles.wheelSwatch}>
              {null}
            </Plate>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSelected(null);
              setHolding(null);
            }}
            style={({ pressed }) => [styles.done, { top: topInset + 14 }, pressed && styles.pressed]}
          >
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </>
      )}

      {/* Held: every colour pops up in a column beside it. */}
      {held && frame && !drag && (
        <View accessibilityRole="radiogroup" accessibilityLabel="Colour" style={[styles.column, colourColumnAt(held, frame)]}>
          {colourColumn(held, frame).looks.map((i) => {
            const on = held.look === i;
            return (
              <Pressable
                key={i}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={lookName(held.type, i)}
                onPress={() => {
                  paint(i);
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                }}
              >
                <Plate
                  css={{ background: swatchOf({ ...held, look: i }, ambient), borderRadius: 13, border: on ? `3px solid ${palette.accent}` : "2px solid #ffffff" }}
                  style={styles.swatch}
                >
                  {null}
                </Plate>
              </Pressable>
            );
          })}
        </View>
      )}

      {/* The one way on: small, in the corner, out of the picture's way. */}
      {!selected && !drag && !tray && !editingAny && !picking && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => onDone(readLayers(layers), strokes.length > 0 && frame ? { strokes, frame } : null)}
          style={({ pressed }) => [styles.next, { bottom: Math.max(24, bottomInset) }, pressed && styles.pressed, busy && styles.dim]}
        >
          <Text style={styles.nextText}>{busy ? "Posting…" : "Next"}</Text>
          <ChevronRight size={18} strokeWidth={2.8} color={palette.accentInk} />
        </Pressable>
      )}

      {tag && isTagType(tag.type) && (
        <ShowTagWriter
          key={tag.id}
          layer={tag as ShowLayer & { type: TagType }}
          onType={(value) => setLayers((l) => typeTagIn(l, tag.id, value))}
          onPick={(payload) => {
            setLayers((l) => finishTagIn(l, tag.id, payload));
            setTagging(null);
          }}
          onDone={finishTag}
          topInset={topInset}
        />
      )}

      {isCard(cardLayer) && (
        <ShowCardEditor
          key={cardLayer.id}
          layer={cardLayer}
          topInset={topInset}
          bottomInset={bottomInset}
          onChange={(payload) => setLayers((l) => writeCardIn(l, cardLayer.id, payload))}
          onDone={() => {
            const out = finishCardIn(layers, cardLayer.id);
            setLayers(out.layers);
            if (out.gone) setSelected(null);
            setCarding(null);
          }}
        />
      )}

      {clockLayer && (
        <CountdownWhen
          at={(clockLayer.payload as { at?: string }).at ?? new Date().toISOString()}
          bottomInset={bottomInset}
          onClose={() => setClocking(null)}
          onPick={(at) => setLayers((l) => clockIn(l, clockLayer.id, at))}
        />
      )}

      {styled && styling && (
        <EmbedEditor
          layer={styled}
          embeds={embeds}
          topInset={topInset}
          bottomInset={bottomInset}
          onStyle={(style) => setLayers((l) => restyleIn(l, styled.id, style))}
          onSwap={() => setEmbedding(true)}
          onCancel={cancelStyling}
          onDone={() => setStyling(null)}
        />
      )}

      {tuned && tuning && (
        <ShowMusicEditor
          layer={tuned}
          live={live}
          topInset={topInset}
          bottomInset={bottomInset}
          onChange={(payload) => setLayers((l) => l.map((x) => (x.id === tuned.id ? ({ ...x, payload } as ShowLayer) : x)))}
          onColour={nextColour}
          onCancel={cancelTuning}
          onDone={() => setTuning(null)}
        />
      )}

      {drawing && frame && (
        <DrawTools
          frame={frame}
          topInset={topInset}
          bottomInset={bottomInset}
          onStroke={(stroke) => setStrokes((all) => [...all, stroke])}
          canUndo={strokes.length > 0}
          onUndo={() => setStrokes((all) => all.slice(0, -1))}
          onClear={() => setStrokes([])}
          onDone={() => setDrawing(false)}
        />
      )}

      {songs && (
        <TrackPicker
          bottomInset={bottomInset}
          onClose={() => setSongs(false)}
          onSelect={(track) => {
            const placed = placeSongIn(layers, songPayload(track), freshId());
            if (!placed) return;
            setPrevious(layers);
            setLayers(placed.next);
            setSelected(placed.before.id);
            // Straight into choosing how it looks and which part plays.
            setTuning({ id: placed.before.id, before: placed.before });
          }}
        />
      )}

      {embedding && (
        <EmbedSheet
          bottomInset={bottomInset}
          onClose={() => setEmbedding(false)}
          onPick={(choice) => {
            const id = freshId();
            const next = placeEmbedIn(layers, choice, id);
            setStyling(null);
            if (!next) return;
            setPrevious(layers);
            setLayers(next);
            setSelected(id);
            setEmbeds((e) => ({ ...e, [id]: { thumb: choice.thumb, caption: choice.caption, video: choice.video ?? null } }));
          }}
        />
      )}

      {tray && <ShowTray full={full} blocked={me ? undefined : HYPECARD_ONLY} onClose={() => setTray(false)} onPick={place} bottomInset={bottomInset} />}

      {picking && (
        <EmojiSheet
          bottomInset={bottomInset}
          onClose={() => setPicking(false)}
          onPick={(emoji) => {
            setPicking(false);
            add("sticker", { emoji });
          }}
        />
      )}

      {/* Words are typed in a real field at the foot, not on the picture. */}
      {writing !== null && (
        <View style={[styles.field, { paddingBottom: Math.max(bottomInset, 12) }]}>
          <TextInput
            autoFocus
            maxLength={MAX_LAYER_TEXT}
            defaultValue={writingLayer ? typedValue(writingLayer) : ""}
            onChangeText={(value) => writeText(value, false)}
            onEndEditing={(e) => {
              writeText(e.nativeEvent.text ?? "", true);
              setWriting(null);
            }}
            placeholder={
              writingLayer?.type === "location" ? "Where are you?" : writingLayer?.type === "hashtag" ? "#hashtag" : "Say something"
            }
            placeholderTextColor={palette.muted}
            accessibilityLabel="What it says"
            style={styles.input}
          />
        </View>
      )}
    </View>
  );
}

/** The colour column's place: the frame sits at the screen's top left, so frame terms are screen terms. */
function colourColumnAt(held: ShowLayer, frame: Frame) {
  const { left, top } = colourColumn(held, frame);
  return { left, top };
}

function RailButton({
  label,
  disabled,
  onPress,
  children,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.railButton, disabled && styles.railOff, pressed && styles.pressedRail]}
    >
      {children}
    </Pressable>
  );
}

/** A square sticker with its corner lifting: the tray's button (web PeelIcon). */
function PeelIcon() {
  return (
    <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M20 13.5V8a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v8a4 4 0 0 0 4 4h5.5z" />
      <Path d="M13.5 20v-3a3.5 3.5 0 0 1 3.5-3.5h3" />
      <Path d="M9.5 10h.01M14.5 10h.01" />
      <Path d="M9 14c.9.8 2 1.1 3 .9" />
    </Svg>
  );
}

const glyphShadow = { shadowColor: "#000", shadowOpacity: 0.6, shadowRadius: 1.5, shadowOffset: { width: 0, height: 1 } };

const styles = StyleSheet.create({
  // fixed inset-0 flex flex-col bg-black
  screen: { flex: 1, backgroundColor: "#000" },
  frame: { position: "absolute", left: 0, top: 0, overflow: "hidden" },
  hidden: { opacity: 0 },
  halfGone: { opacity: 0.55 },
  // absolute inset-x-0 bottom-10 flex flex-col items-center gap-2
  bin: { position: "absolute", left: 0, right: 0, alignItems: "center", gap: 8 },
  // rounded-[24px] border-[3px] border-white, h-16 w-16 bg-black/45 or h-[76px] w-[76px] bg-danger
  binTile: { borderRadius: 24, borderWidth: 3, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  binCold: { width: 64, height: 64, backgroundColor: "rgba(0,0,0,0.45)" },
  binHot: { width: 76, height: 76, backgroundColor: palette.danger },
  binText: {
    fontSize: 13,
    fontFamily: family.extrabold,
    color: "#fff",
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  // absolute right-2 top-2 flex flex-col gap-1.5
  rail: { position: "absolute", right: 8, gap: 6 },
  // h-12 w-12, white with a drop shadow, disabled:opacity-45
  railButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center", ...glyphShadow },
  railOff: { opacity: 0.45 },
  pressedRail: { transform: [{ scale: 0.9 }] },
  // text-[22px] font-extrabold tracking-[-0.06em]
  aa: { fontSize: 22, fontFamily: family.extrabold, letterSpacing: -22 * 0.06, color: "#fff", textShadowColor: "rgba(0,0,0,0.6)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 1.5 },
  // absolute left-2 top-2 h-12 w-12
  close: { position: "absolute", left: 8, width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  glyph: glyphShadow,
  // absolute left-1/2 top-3 h-11 w-11 -translate-x-1/2 rounded-[15px] border-[3px] border-white
  wheel: {
    position: "absolute",
    alignSelf: "center",
    width: 44,
    height: 44,
    borderRadius: 15,
    borderWidth: 3,
    borderColor: "#fff",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 4 },
  },
  // h-[18px] w-[18px] rounded-[7px] border-2 border-white
  wheelSwatch: { width: 18, height: 18 },
  // absolute right-3 top-3.5 h-10 rounded-[14px] bg-accent px-[18px] text-[15px] font-extrabold
  done: { position: "absolute", right: 12, height: 40, borderRadius: 14, paddingHorizontal: 18, backgroundColor: palette.accent, justifyContent: "center" },
  doneText: { color: palette.accentInk, fontSize: 15, fontFamily: family.extrabold },
  pressed: { transform: [{ scale: 0.95 }] },
  // absolute z-30 flex flex-col gap-2
  column: { position: "absolute", gap: 8 },
  // h-[38px] w-[38px] rounded-[13px] shadow
  swatch: { width: 38, height: 38, shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 6, shadowOffset: { width: 0, height: 4 } },
  // absolute bottom right-4 h-12 rounded-[17px] bg-accent pl-5 pr-4 text-[15px] font-extrabold
  next: {
    position: "absolute",
    right: 16,
    height: 48,
    borderRadius: 17,
    paddingLeft: 20,
    paddingRight: 16,
    backgroundColor: palette.accent,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  nextText: { color: palette.accentInk, fontSize: 15, fontFamily: family.extrabold },
  dim: { opacity: 0.6 },
  // absolute inset-x-0 bottom-0 border-t border-border bg-elevated p-3
  field: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.elevated,
    padding: 12,
  },
  // h-12 w-full rounded-xl bg-surface px-4 text-sm text-foreground
  input: {
    height: 48,
    borderRadius: 12,
    backgroundColor: palette.surface,
    paddingHorizontal: 16,
    fontSize: 14,
    fontFamily: family.normal,
    color: palette.foreground,
  },
});
