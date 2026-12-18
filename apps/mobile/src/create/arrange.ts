import {
  AMBIENT_LOOK,
  LOOKS,
  isEmbedType,
  MAX_LAYERS,
  isTyped,
  layerBox,
  linkFrom,
  typedPayload,
  typedValue,
  type EmbedStyle,
  type LayerPayload,
  type LayerType,
  type MusicPayload,
  type ShowLayer,
} from "@hypefy/core/show-layers";
import { COLOUR_SWATCHES, lookFor, usesColours } from "@hypefy/core/show-looks";
import { dragged, pinched, topmostAt, type Placed, type Point } from "@hypefy/core/transform-gesture";
import { AVERAGE_SIDE, ambientTint, averageRgb } from "@hypefy/core/ambient-tint";
import { blankCard, cardIsBlank, isCard, isCardType, tidyCard, type CardPayload, type CardType } from "@hypefy/core/show-cards";
import { decodePng } from "./png";
import type { Render } from "./photo-prep";

/**
 * Arranging a Show on the phone: the web's ShowEditor
 * (src/components/shows/ShowEditor.tsx), its rules as functions so the
 * screen (ShowArrange.tsx) is only the drawing and the fingers.
 *
 * Every number here is the web's: where a new layer lands, how long a
 * hold is, how far a finger may wander and still be a tap, how big a
 * thumb's target is, where the bin is and where the colours pop up.
 */

/** A new layer lands here, and slightly off square so it reads as placed. */
export const DROP = { x: 0.5, y: 0.45, scale: 1, rotation: -3 };

/**
 * Where the nth layer lands: each a little below and to the right of the
 * last, wrapping before it walks off the bottom (web dropAt).
 */
export function dropAt(count: number) {
  const step = count % 6;
  return { ...DROP, x: DROP.x + step * 0.035, y: DROP.y + step * 0.055 };
}

/** How long a still finger counts as holding, in ms. */
export const HOLD_MS = 420;
/** How far a finger may wander, in frame px, and still be a tap or a hold. */
export const SLOP = 8;

/** The emoji a Show can wear (web EMOJI), one grapheme each so readLayers keeps them. */
export const EMOJI = [
  "🌙", "✨", "🔥", "💚", "⭐", "🫶", "👀", "💀",
  "😭", "🥹", "😮‍💨", "🤌", "🎧", "📸", "🛹", "🌴",
] as const;

export function freshId(): string {
  return `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** The layers with one more on top, or null when the Show is full. */
export function addLayer(
  layers: readonly ShowLayer[],
  type: LayerType,
  payload: LayerPayload,
  id: string,
): ShowLayer[] | null {
  if (layers.length >= MAX_LAYERS) return null;
  const layer = { id, type, ...dropAt(layers.length), look: 0, payload } as ShowLayer;
  // Appended, so a new layer lands on top — the list is back to front.
  return [...layers, layer];
}

/** One layer moved, sized or turned. */
export function placeIn(layers: readonly ShowLayer[], id: string, next: Placed): ShowLayer[] {
  return layers.map((layer) => (layer.id === id ? { ...layer, ...next } : layer));
}

/** Dress a layer in a look; Ambient wears the photo's own colour when it is known. */
export function paintIn(layers: readonly ShowLayer[], id: string, look: number, ambient: string | null): ShowLayer[] {
  return layers.map((layer) => {
    if (layer.id !== id) return layer;
    const { tint: _drop, ...rest } = layer;
    void _drop;
    return (look === AMBIENT_LOOK && ambient ? { ...rest, look, tint: ambient } : { ...rest, look }) as ShowLayer;
  });
}

/** A keystroke on a tag being typed on its sticker. */
export function typeTagIn(layers: readonly ShowLayer[], id: string, value: string): ShowLayer[] {
  return layers.map((layer) =>
    layer.id === id && isTyped(layer.type) ? ({ ...layer, payload: typedPayload(layer.type, value) } as ShowLayer) : layer,
  );
}

/**
 * Leaving a tag: a link gets its scheme, and one that says nothing — or a
 * link that is not one — goes, rather than sitting there empty.
 */
export function finishTagIn(layers: readonly ShowLayer[], id: string, payload?: LayerPayload): ShowLayer[] {
  return layers.flatMap((layer) => {
    if (layer.id !== id) return [layer];
    const next = { ...layer, payload: payload ?? layer.payload } as ShowLayer;
    if (next.type === "link") {
      const url = linkFrom((next.payload as { url: string }).url);
      return url ? [{ ...next, payload: { url } } as ShowLayer] : [];
    }
    return typedValue(next).trim() ? [next] : [];
  });
}

/**
 * The words field at the foot (web writeText). Mid-typing an empty value
 * is just a start and changes nothing; leaving the field empty removes the
 * layer, since an empty text layer is nothing to look at.
 */
export function writeTextIn(
  layers: readonly ShowLayer[],
  id: string,
  value: string,
  done: boolean,
): { layers: ShowLayer[]; gone: boolean } | null {
  const layer = layers.find((l) => l.id === id);
  const type = layer && isTyped(layer.type) ? layer.type : "text";
  const payload = typedPayload(type, value);
  const text = typedValue({ ...(layer ?? { type: "text" }), payload } as ShowLayer);
  if (!text.trim() && !done) return null;
  if (!text.trim()) return { layers: layers.filter((l) => l.id !== id), gone: true };
  return { layers: layers.map((l) => (l.id === id ? ({ ...l, payload } as ShowLayer) : l)), gone: false };
}

/** What a layer's look looks like, as one swatch (web swatchOf). */
export function swatchOf(layer: Pick<ShowLayer, "type" | "look">, ambient: string | null): string {
  if (usesColours(layer.type)) {
    const sw = COLOUR_SWATCHES[layer.look] ?? COLOUR_SWATCHES[0];
    return layer.look === AMBIENT_LOOK && ambient ? ambient : sw.background;
  }
  const bg = lookFor(layer.type, layer.look).box.background;
  return typeof bg === "string" && bg !== "transparent" ? bg : "#ffffff";
}

/**
 * Where the colours pop up after a hold: a column on the layer's right,
 * or its left when the right edge is too close (web, inline in the editor).
 */
export function colourColumn(
  held: Pick<ShowLayer, "type" | "x" | "y" | "scale" | "rotation">,
  frame: { width: number; height: number },
): { left: number; top: number; looks: number[] } {
  const looks = Array.from({ length: LOOKS[held.type] }, (_, i) => i);
  const box = layerBox(held, frame);
  const reach = 90 * held.scale;
  const height = looks.length * 46;
  const right = box.left + reach + 12 + 46 <= frame.width;
  const left = right ? box.left + reach + 12 : Math.max(8, box.left - reach - 12 - 42);
  const top = Math.min(Math.max(box.top - height / 2, 70), Math.max(70, frame.height - height - 24));
  return { left, top, looks };
}

/** The bin: the foot of the frame, 150 tall, 90 either side of the middle. */
export const BIN_HEIGHT = 150;
export const BIN_HALF_WIDTH = 90;

export function overBin(at: Point, frame: { width: number; height: number }): boolean {
  return at.y > frame.height - BIN_HEIGHT && Math.abs(at.x - frame.width / 2) < BIN_HALF_WIDTH;
}

/** A thumb's target: a 110px square about the layer's centre, times its scale. */
export function hitBoxes(layers: readonly ShowLayer[], frame: { width: number; height: number }) {
  return layers.map((layer) => {
    const box = layerBox(layer, frame);
    const side = 110 * layer.scale;
    return { id: layer.id, left: box.left - side / 2, top: box.top - side / 2, width: side, height: side };
  });
}

/**
 * One finger (or two) on the picture: what it took hold of, where that was
 * when it did, and what the gesture has turned into so far (web Grip).
 */
export type Grip = {
  id: string;
  /** Where the layer was when this stage of the gesture began. */
  from: Placed;
  /** Where it is now, so a second finger pinches from here. */
  now: Placed;
  start: Point;
  /** Both fingers as the pinch began. */
  pinchFrom: [Point, Point] | null;
  moved: boolean;
  pinch: boolean;
  held: boolean;
  /** It began on bare picture, for the selected layer: a pinch, or a tap that lets go. */
  empty: boolean;
  wasSelected: boolean;
};

/**
 * A finger comes down. On a layer, it takes hold of that one; on bare
 * picture, of the selected one (to pinch it, or to let it go); on bare
 * picture with nothing selected, of nothing.
 */
export function gripDown(
  layers: readonly ShowLayer[],
  selected: string | null,
  at: Point,
  frame: { width: number; height: number },
): Grip | null {
  const hit = topmostAt(at, hitBoxes(layers, frame));
  const id = hit ?? selected;
  const layer = id ? layers.find((l) => l.id === id) : undefined;
  if (!id || !layer) return null;
  const placed: Placed = { x: layer.x, y: layer.y, scale: layer.scale, rotation: layer.rotation };
  return {
    id,
    from: placed,
    now: placed,
    start: at,
    pinchFrom: null,
    moved: false,
    pinch: false,
    held: false,
    empty: !hit,
    wasSelected: id === selected,
  };
}

/** What one movement of the fingers does. */
export type GripStep = {
  grip: Grip;
  /** Where the layer goes, if anywhere. */
  placed: Placed | null;
  /** Take an undo step first: the layers are about to change. */
  remember: boolean;
  /** Select the gripped layer. */
  select: boolean;
  /** A one-finger drag: whether it is over the bin. Null when not dragging. */
  hot: boolean | null;
};

/**
 * The fingers moved. `points` are the fingers down now, first two first.
 *
 * A second finger makes it a pinch measured from both fingers as they are
 * now; one finger of a pinch lifting makes the other carry on as a drag
 * from where things are; a single finger past SLOP is a drag.
 */
export function gripMove(g: Grip, points: readonly Point[], frame: { width: number; height: number }): GripStep {
  const none = (grip: Grip, remember = false): GripStep => ({ grip, placed: null, remember, select: false, hot: null });
  if (points.length === 0) return none(g);

  if (points.length >= 2) {
    const [a, b] = points;
    if (!g.pinch || !g.pinchFrom) {
      // A second finger joins the gesture already under way.
      const remember = !g.moved && !g.empty;
      return none({ ...g, pinch: true, from: g.now, pinchFrom: [a, b], moved: true }, remember);
    }
    const next = pinched(g.from, g.pinchFrom[0], g.pinchFrom[1], a, b);
    return { grip: { ...g, now: next }, placed: next, remember: false, select: false, hot: null };
  }

  const [now] = points;
  if (g.pinch) {
    // One finger of a pinch lifted: the other carries on as a drag.
    return none({ ...g, pinch: false, pinchFrom: null, empty: false, from: g.now, start: now });
  }
  if (g.held || g.empty) return none(g);
  let grip = g;
  let remember = false;
  let select = false;
  if (!g.moved) {
    if (Math.hypot(now.x - g.start.x, now.y - g.start.y) < SLOP) return none(g);
    grip = { ...g, moved: true };
    remember = true;
    select = true;
  }
  const next = dragged(grip.from, grip.start, now, frame);
  return { grip: { ...grip, now: next }, placed: next, remember, select, hot: overBin(now, frame) };
}

/** Whether a hold that has lasted HOLD_MS counts: one still finger on a layer. */
export function holdCounts(g: Grip, fingers: number): boolean {
  return !g.moved && !g.pinch && !g.empty && fingers === 1;
}

/** What letting go does (web `end`, with every finger up). */
export type GripEnd =
  | { kind: "bin"; id: string }
  | { kind: "none" }
  | { kind: "deselect" }
  | { kind: "open"; id: string }
  | { kind: "select"; id: string };

export function gripUp(g: Grip, last: Point, frame: { width: number; height: number }): GripEnd {
  if (g.moved && !g.pinch && overBin(last, frame)) return { kind: "bin", id: g.id };
  if (g.moved || g.pinch || g.held) return { kind: "none" };
  if (g.empty) return { kind: "deselect" };
  if (g.wasSelected) return { kind: "open", id: g.id };
  return { kind: "select", id: g.id };
}

/**
 * What a tap on the selected layer opens: its words, its tag, its card, or
 * (a clock) the countdown's time picker, as the web's does. Null for the rest.
 */
export function opensAs(layer: Pick<ShowLayer, "type"> | null): "text" | "tag" | "card" | "clock" | "embed" | "music" | null {
  if (!layer) return null;
  if (layer.type === "text") return "text";
  // A song opens its tuner: its styles and the part that plays (web MusicEditor).
  if (layer.type === "music") return "music";
  // A post or Shot opens its styles (the web's EmbedEditor); a page has none.
  if (layer.type === "post" || layer.type === "shot") return "embed";
  if (layer.type === "time") return "clock";
  if (isCardType(layer.type)) return "card";
  if (isTagType(layer.type)) return "tag";
  return null;
}

/** The tray's big stickers that are written on (the web's card keys, and the Hype meter). */
export type CardKey = CardType | "hypemeter";
export function isCardKey(key: string): key is CardKey {
  return key === "hypemeter" || isCardType(key);
}

/**
 * What a card tile places: blank, to be written on. The Hype meter is a
 * slider carrying the hype flag, as the web's place() does.
 */
export function cardFor(key: CardKey, now = Date.now()): { type: CardType; payload: LayerPayload } {
  if (key === "hypemeter") return { type: "slider", payload: { ...blankCard("slider", now), hype: true } as LayerPayload };
  return { type: key, payload: blankCard(key, now) as LayerPayload };
}

/**
 * Done on a card (the web's CardEditor onDone): left empty, it goes, as if
 * it had never been added; otherwise it is kept trimmed, with no blank or
 * repeated options. `gone` says whether to let go of the selection.
 */
export function finishCardIn(layers: readonly ShowLayer[], id: string): { layers: ShowLayer[]; gone: boolean } {
  const card = layers.find((l) => l.id === id) ?? null;
  if (!isCard(card)) return { layers: [...layers], gone: false };
  if (cardIsBlank(card)) return { layers: layers.filter((l) => l.id !== id), gone: true };
  const kept = tidyCard(card);
  return { layers: layers.map((l) => (l.id === id ? kept : l)), gone: false };
}

/** A clock set to another time (the web's clocking onPick). */
export function clockIn(layers: readonly ShowLayer[], id: string, at: Date): ShowLayer[] {
  return layers.map((l) => (l.id === id && l.type === "time" ? ({ ...l, payload: { at: at.toISOString() } } as ShowLayer) : l));
}

/**
 * One of your posts or Shots onto the Show (the web's EmbedSheet onPick):
 * one per Show, so a second replaces the first, in its place, size and
 * turn. Null when the Show is full and there was nothing to replace.
 */
export function placeEmbedIn(
  layers: readonly ShowLayer[],
  choice: { kind: "post" | "shot"; id: string },
  id: string,
): ShowLayer[] | null {
  const old = layers.find((l) => isEmbedType(l.type)) ?? null;
  const rest = old ? layers.filter((l) => l.id !== old.id) : [...layers];
  const payload = (choice.kind === "post" ? { postId: choice.id } : { shotId: choice.id }) as LayerPayload;
  const next = addLayer(rest, choice.kind, payload, id);
  if (!next || !old) return next;
  return placeIn(next, id, { x: old.x, y: old.y, scale: old.scale, rotation: old.rotation });
}

/**
 * A picked song on the Show, as the web's TrackPicker onSelect adds it: the
 * layer list with it, and the song as it was placed — what Cancel in its
 * tuner goes back to. Null when the Show is full.
 */
export function placeSongIn(
  layers: readonly ShowLayer[],
  payload: MusicPayload,
  id: string,
): { next: ShowLayer[]; before: ShowLayer } | null {
  const next = addLayer(layers, "music", payload as LayerPayload, id);
  const before = next?.find((l) => l.id === id);
  return next && before ? { next, before } : null;
}

/** An embedded post or Shot in another of its styles (card, tall, compact, bubble). */
export function restyleIn(layers: readonly ShowLayer[], id: string, style: EmbedStyle): ShowLayer[] {
  return layers.map((l) =>
    l.id === id && (l.type === "post" || l.type === "shot") ? ({ ...l, payload: { ...l.payload, style } } as ShowLayer) : l,
  );
}

/** Cancel in the embed's styles: the layer as it was when they opened. */
export function restoreIn(layers: readonly ShowLayer[], before: ShowLayer): ShowLayer[] {
  return layers.map((l) => (l.id === before.id ? before : l));
}

/** A card's words as they are typed. */
export function writeCardIn(layers: readonly ShowLayer[], id: string, payload: CardPayload): ShowLayer[] {
  return layers.map((l) => (l.id === id ? ({ ...l, payload } as ShowLayer) : l));
}

/** The tags typed on the sticker itself (web TagWriter isTagType). */
export type TagType = "location" | "hashtag" | "mention" | "link";
export function isTagType(type: string): type is TagType {
  return type === "location" || type === "hashtag" || type === "mention" || type === "link";
}

/**
 * The photo's own colour, deepened, for the Ambient look: the web's
 * photoAverage reads a 24px canvas copy; the phone renders a 24px PNG and
 * decodes it. Null for "not known", and Ambient then wears its fallback.
 */
export async function photoTint(uri: string, render: Render): Promise<string | null> {
  try {
    const png = decodePng(new Uint8Array(await render(uri, { width: AVERAGE_SIDE, height: AVERAGE_SIDE }, "png", 1)));
    if (!png || png.rgba.length === 0) return null;
    return ambientTint(averageRgb(png.rgba));
  } catch {
    return null;
  }
}
