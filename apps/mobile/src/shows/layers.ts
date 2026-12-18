import {
  DESIGN_WIDTH,
  type HashtagPayload,
  type LayerType,
  type LinkPayload,
  type LocationPayload,
  type MentionPayload,
  type MusicPayload,
  type ShowLayer,
} from "@hypefy/core/show-layers";

/**
 * Where and how the phone draws a Show's layers: the decisions of the
 * web's LayerView/LayerStack (src/components/shows/LayerView.tsx) as pure
 * functions, so the tests drive them.
 */

/**
 * The kinds the phone draws: every kind, since 17 Dec 2026 (embedded
 * posts, Shots, Spotlight pages and Hype cards were the last). A kind
 * added later and not drawn here makes a Show say "open it on the web".
 */
export const DRAWN: ReadonlySet<LayerType> = new Set<LayerType>([
  "text",
  "sticker",
  "music",
  "mention",
  "hashtag",
  "link",
  "location",
  "time",
  "poll",
  "question",
  "quiz",
  "slider",
  "countdown",
  "addyours",
  // 17 Dec 2026: what is looked up when the Show opens (EmbedSticker.tsx).
  "post",
  "shot",
  "spotlight",
  "hypecard",
]);

/** The kinds that open something when tapped: a Shot opens the reel, a Hype card its owner's profile. */
export const OPENS: ReadonlySet<LayerType> = new Set<LayerType>(["shot", "hypecard"]);

/** The kinds you answer in place: they take a finger, and send what you do to the server. */
export const ANSWERED: ReadonlySet<LayerType> = new Set<LayerType>([
  "poll",
  "question",
  "quiz",
  "slider",
  "countdown",
  "addyours",
]);

/** Whether a Show has a layer the phone cannot draw yet. */
export function hasUndrawn(layers: readonly ShowLayer[]): boolean {
  return layers.some((layer) => !DRAWN.has(layer.type));
}

/**
 * One layer's place on a frame of this size, in screen pixels.
 *
 * The web lays the whole stack out at DESIGN_WIDTH and scales it by
 * k = width / DESIGN_WIDTH about the top left, then moves each layer to
 * (x, y) of the design frame and turns and scales it about its own
 * centre. Scaling about the top left takes the point (x * 390, y * H/k)
 * to (x * W, y * H) and every size by k, so the same picture is: the
 * layer's centre at (x * W, y * H), and its own scale times k. That is
 * what this returns, and it needs no transform origin on the phone.
 */
export function placeLayer(
  layer: Pick<ShowLayer, "x" | "y" | "scale" | "rotation">,
  frame: { width: number; height: number },
): { x: number; y: number; scale: number; rotate: string } {
  const k = frame.width / DESIGN_WIDTH;
  return {
    x: layer.x * frame.width,
    y: layer.y * frame.height,
    scale: layer.scale * k,
    rotate: `${layer.rotation}deg`,
  };
}

/** Below this much of the frame, the callout opens upward (web StickerCallout). */
export const CALLOUT_FLIP_Y = 0.62;

/** Where a callout's button goes: a screen in the app, or out to the browser. */
export type CalloutGo = { route: string } | { url: string } | null;

export type Callout = {
  /** The quiet word above the name. */
  kind: string;
  title: string;
  sub?: string;
  /** What the button says; absent when the phone has nowhere to send it. */
  go?: string;
  to: CalloutGo;
  up: boolean;
};

/** The host a link sticker shows, as the web shows it. */
export function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * What a tap on a layer opens, or null when a tap on it should go through
 * to the Show (the web's PRESSABLE, for the kinds the phone draws).
 *
 * The web's first tap names the destination and the second goes; the phone
 * keeps that step. Where the destinations differ it is because the phone
 * has no such screen yet, and each is said here:
 * - a tag opens Search for it; the web has a tag page the phone does not.
 * - a song has no "Open song" button; the web's sound page is not on the
 *   phone. The callout still names the song and its artist.
 */
export function calloutFor(layer: ShowLayer): Callout | null {
  const up = layer.y > CALLOUT_FLIP_Y;
  switch (layer.type) {
    case "mention": {
      const { username } = layer.payload as MentionPayload;
      return { kind: "Mention", title: `@${username}`, go: "Open profile", to: { route: `/u/${username}` }, up };
    }
    case "hashtag": {
      const { tag } = layer.payload as HashtagPayload;
      return {
        kind: "Tag",
        title: `#${tag}`,
        go: "Open tag",
        to: { route: `/search?q=${encodeURIComponent(`#${tag}`)}` },
        up,
      };
    }
    case "link": {
      const { url } = layer.payload as LinkPayload;
      return { kind: "Link", title: linkHost(url), sub: url, go: "Open link", to: { url }, up };
    }
    case "location": {
      const { place, area } = layer.payload as LocationPayload;
      const query = [place, area].filter(Boolean).join(", ");
      return {
        kind: "Place",
        title: place,
        sub: area,
        go: "Open in Maps",
        to: { url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` },
        up,
      };
    }
    case "music": {
      const song = layer.payload as MusicPayload;
      // "Music only" draws nothing for a viewer, so there is nothing to press.
      if (song.style === "only") return null;
      return { kind: "Song", title: song.title, sub: song.artist, to: null, up };
    }
    default:
      return null;
  }
}

/** The time sticker in the viewer's own clock: the moment is fixed, the reading is theirs. */
export function timeLabel(at: string): string {
  return new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** The heights of the waves bars, as a share of 30 (web MusicSticker). */
export const WAVE_BARS = [0.45, 0.8, 1, 0.6, 0.9, 0.5, 0.75] as const;

/** The disc's colours, round from 30 degrees (web: conic-gradient from 30deg). */
export const DISC_STOPS = ["#f9a8d4", "#a5b4fc", "#67e8f9", "#fde68a", "#f9a8d4"] as const;

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * The conic disc as wedges: react-native-svg has no conic gradient, so the
 * sweep is cut into `count` wedges, each the blend of the stops at its
 * middle. Angles are degrees clockwise from the top, starting at `start`
 * (the song disc's 30). The Show editor's colour wheel cuts its own stops.
 */
export function discWedges(
  count = 48,
  stops: readonly string[] = DISC_STOPS,
  start = 30,
): { from: number; to: number; color: string }[] {
  const out: { from: number; to: number; color: string }[] = [];
  const spans = stops.length - 1;
  for (let i = 0; i < count; i++) {
    const mid = (i + 0.5) / count;
    const at = mid * spans;
    const j = Math.min(Math.floor(at), spans - 1);
    const t = at - j;
    const a = hex(stops[j]);
    const b = hex(stops[j + 1]);
    const mix = a.map((v, n) => Math.round(v + (b[n] - v) * t));
    out.push({
      from: start + (360 * i) / count,
      to: start + (360 * (i + 1)) / count,
      color: `#${mix.map((v) => v.toString(16).padStart(2, "0")).join("")}`,
    });
  }
  return out;
}

/** The colour wheel's stops (the web's conic-gradient), for the Show editor and the song tuner. */
export const WHEEL = ["#ef4444", "#f59e0b", "#a3e635", "#22d3ee", "#6366f1", "#d946ef", "#ef4444"];

/** One wedge of a circle of radius r, degrees clockwise from the top. */
export function wedge(r: number, from: number, to: number): string {
  const point = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${r + r * Math.cos(a)} ${r + r * Math.sin(a)}`;
  };
  return `M${r} ${r} L${point(from)} A${r} ${r} 0 0 1 ${point(to)} Z`;
}
