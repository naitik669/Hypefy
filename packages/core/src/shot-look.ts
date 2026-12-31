/**
 * How a Shot sits on its screen, for both clients: look B, picked by the
 * person 31 Dec 2026 ("closest to today"). The clip starts at the top, the
 * name and caption stay on it, and only its lowest part is darkened.
 *
 * What a picture cannot tell us in CSS is worked out here from its poster:
 * the dark tone the clip fades into, and whether white buttons would vanish
 * on it. Each client reads the poster its own way (a canvas on the web, a
 * blurhash on the phone, which cannot read pixels) and both ask these.
 */

export type Pixels = { width: number; height: number; /** RGBA, row by row. */ data: ArrayLike<number> };
export type ShotTone = {
  /** Behind the clip, and what its foot fades into. Always dark enough for white words. */
  dark: string;
  /** White buttons would be lost on this clip, so they get a dark case. */
  bright: boolean;
};

/** Until the poster is read, or when it cannot be. */
export const NO_TONE: ShotTone = { dark: "#000000", bright: false };

/** The clip's box: 9:16 from the top of the page, or the whole page when it is shorter than that. */
export function clipHeight(width: number, height: number): number {
  return Math.min(height, Math.round((width * 16) / 9));
}

/** The dark parts laid over the clip. `side` and `top` are faint: they are for the buttons, not for looks. */
export const SHADE = {
  foot: { height: 190, openHeight: 420, stops: [[0, 0.72], [0.45, 0.4], [1, 0]] },
  /** The lowest part of the clip melts into the tone rather than ending on a line. */
  melt: 90,
  top: { height: 96, from: 0.28 },
  side: { width: 200, height: 640, from: 0.42 },
} as const;

/** White on anything lighter than this, once shaded, is under 4.5 to 1. */
const BRIGHT = 0.75;
/** The lightest the tone may be, 0 to 255. */
const DARKEST_NEEDED = 34;

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The average colour of part of a picture, given as shares of its width and height. */
function average(p: Pixels, x0: number, x1: number, y0: number, y1: number): [number, number, number] {
  const left = Math.min(p.width - 1, Math.floor(p.width * x0));
  const top = Math.min(p.height - 1, Math.floor(p.height * y0));
  const right = Math.max(left + 1, Math.round(p.width * x1));
  const bottom = Math.max(top + 1, Math.round(p.height * y1));
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const i = (y * p.width + x) * 4;
      r += p.data[i]!;
      g += p.data[i + 1]!;
      b += p.data[i + 2]!;
      n++;
    }
  return [r / n, g / n, b / n];
}

export function shotTone(p: Pixels): ShotTone {
  if (p.width < 1 || p.height < 1) return NO_TONE;
  const foot = average(p, 0, 1, 0.7, 1);
  const k = Math.min(1, DARKEST_NEEDED / Math.max(1, luma(...foot)));
  const hex = foot.map((c) => Math.round(c * k).toString(16).padStart(2, "0")).join("");
  // Any one stretch of the column is enough: the star can sit on bare sky
  // with the rest of the buttons on dark grass.
  let bright = false;
  for (let y = 0.48; y < 0.92; y += 0.11) if (luma(...average(p, 0.82, 1, y, y + 0.11)) / 255 > BRIGHT) bright = true;
  return { dark: `#${hex}`, bright };
}

/* --- Blurhash, read back into a small picture (blurha.sh, the published format) --- */

const B83 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~";
const num = (s: string) => [...s].reduce((n, c) => n * 83 + B83.indexOf(c), 0);
const toLinear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const toByte = (v: number) => {
  const c = Math.max(0, Math.min(1, v));
  return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
};
const signSquare = (v: number) => Math.sign(v) * v * v;

/** Null for anything that is not a whole blurhash. */
export function blurhashPixels(hash: string, width = 9, height = 16): Pixels | null {
  if (hash.length < 6 || [...hash].some((c) => !B83.includes(c))) return null;
  const size = num(hash[0]!);
  const nx = (size % 9) + 1;
  const ny = Math.floor(size / 9) + 1;
  if (hash.length !== 4 + 2 * nx * ny) return null;
  const most = (num(hash[1]!) + 1) / 166;
  const dc = num(hash.slice(2, 6));
  const parts: [number, number, number][] = [[toLinear(dc >> 16), toLinear((dc >> 8) & 255), toLinear(dc & 255)]];
  for (let i = 1; i < nx * ny; i++) {
    const v = num(hash.slice(4 + i * 2, 6 + i * 2));
    parts.push([signSquare((Math.floor(v / 361) - 9) / 9) * most, signSquare(((Math.floor(v / 19) % 19) - 9) / 9) * most, signSquare(((v % 19) - 9) / 9) * most]);
  }
  const data: number[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = [0, 0, 0];
      parts.forEach((p, i) => {
        const wave = Math.cos((Math.PI * (x + 0.5) * (i % nx)) / width) * Math.cos((Math.PI * (y + 0.5) * Math.floor(i / nx)) / height);
        for (let k = 0; k < 3; k++) c[k]! += p[k]! * wave;
      });
      data.push(toByte(c[0]!), toByte(c[1]!), toByte(c[2]!), 255);
    }
  return { width, height, data };
}

/* --- The line under the name --- */

/** When a Shot's sound takes the caption's line, and for how long. */
export const SOUND_LEAD_MS = 450;
export const SOUND_HOLD_MS = 2800;

/**
 * The sound's name, once, on arrival, then the caption for good. Returns the
 * stop for a Shot swiped away in between. With no caption there is nothing to
 * hand the line back to, so the sound keeps it.
 */
export function soundTurn(show: (sound: boolean) => void): () => void {
  const out = setTimeout(() => show(true), SOUND_LEAD_MS);
  const back = setTimeout(() => show(false), SOUND_LEAD_MS + SOUND_HOLD_MS);
  return () => {
    clearTimeout(out);
    clearTimeout(back);
  };
}
