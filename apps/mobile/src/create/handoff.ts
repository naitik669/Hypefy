import { parseTrack, type Track } from "@hypefy/core/track";

/**
 * Handing what was picked or recorded on the create screen to the editor
 * that finishes it (create-shot, create-show), as route params.
 *
 * The web's CreateScreen holds the File in state and swaps to its editor in
 * place. On the phone the editors are their own routes, and a route param
 * is a string, so the media travels as its file uri and three numbers. A
 * param that does not read back as what was sent is treated as nothing
 * handed over, and the editor opens the gallery itself as it did before.
 */

export type Handoff = {
  uri: string;
  mime: string | null;
  /** Bytes, when the picker knew. */
  size: number | null;
  /** Seconds. 0 for a photo. */
  duration: number;
  isVideo: boolean;
  width: number;
  height: number;
};

export type HandoffParams = Record<"uri" | "mime" | "size" | "duration" | "video" | "width" | "height", string>;

export function toParams(h: Handoff): HandoffParams {
  return {
    uri: h.uri,
    mime: h.mime ?? "",
    size: h.size == null ? "" : String(h.size),
    duration: String(h.duration),
    video: h.isVideo ? "1" : "0",
    width: String(h.width),
    height: String(h.height),
  };
}

const num = (v: string | string[] | undefined): number | null => {
  const s = Array.isArray(v) ? v[0] : v;
  if (s === undefined || s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const str = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));

/** What the create screen handed over, or null when nothing (or nothing usable) was. */
export function fromParams(p: Partial<Record<keyof HandoffParams, string | string[]>>): Handoff | null {
  const uri = str(p.uri);
  if (!uri) return null;
  const duration = num(p.duration);
  if (duration === null) return null;
  return {
    uri,
    mime: str(p.mime) || null,
    size: num(p.size),
    duration,
    isVideo: str(p.video) === "1",
    width: num(p.width) ?? 0,
    height: num(p.height) ?? 0,
  };
}

/**
 * A picker asset as a handoff. expo-image-picker gives the length in
 * milliseconds; everything downstream works in seconds.
 */
export function fromAsset(a: {
  uri: string;
  mimeType?: string | null;
  fileSize?: number | null;
  duration?: number | null;
  type?: string | null;
  width: number;
  height: number;
}): Handoff {
  return {
    uri: a.uri,
    mime: a.mimeType ?? null,
    size: a.fileSize ?? null,
    duration: (a.duration ?? 0) / 1000,
    isVideo: a.type === "video",
    width: a.width,
    height: a.height,
  };
}

/** The web's DURATIONS: the recording caps the Timer button cycles through. */
export const DURATIONS = [15, 30, 60] as const;
export type Duration = (typeof DURATIONS)[number];
export function nextDuration(d: Duration): Duration {
  return DURATIONS[(DURATIONS.indexOf(d) + 1) % DURATIONS.length];
}

/**
 * The song chosen on the create screen, carried to the Shot editor as one
 * route param (the web keeps it in CreateScreen's state). Read back through
 * parseTrack, so a param that is not a song is no song.
 */
export function soundToParam(track: Track | null): string {
  return track ? JSON.stringify(track) : "";
}

export function soundFromParam(v: string | string[] | undefined): Track | null {
  const s = Array.isArray(v) ? v[0] : v;
  if (!s) return null;
  try {
    return parseTrack(JSON.parse(s));
  } catch {
    return null;
  }
}
