/**
 * The CSS backgrounds that chat themes and bubble styles are written in
 * (core chat-looks), read into layers a client without CSS can paint.
 *
 * The web hands the strings straight to `background:`. The phone has no
 * CSS, so it draws each layer with react-native-svg; this file is the
 * reading, kept free of any renderer so a test can run it. It reads what
 * the catalogue uses and no more: colours (hex with or without alpha,
 * rgb/rgba, transparent), linear-gradient, repeating-linear-gradient with
 * hard bands, and radial-gradient with an ellipse size and centre.
 * Anything else reads as no layer, never a throw.
 */

/** A colour split into the parts an SVG stop takes. */
export type Rgba = { hex: string; alpha: number };

export type GradientStop = { color: string; opacity: number; offset: number };

export type PaintLayer =
  | { kind: "color"; color: string; opacity: number }
  | { kind: "linear"; angle: number; stops: GradientStop[] }
  | { kind: "radial"; rx: Length; ry: Length; cx: number; cy: number; stops: GradientStop[] }
  /** Hard bands repeating every `period` px along the angle, as the catalogue writes them. */
  | { kind: "bands"; angle: number; period: number; bands: { color: string; opacity: number; from: number; to: number }[] };

/** A size as written: a share of the box (0..1) or pixels. */
export type Length = { value: number; unit: "%" | "px" };

const NAMED: Record<string, string> = { white: "#ffffff", black: "#000000" };

function hex2(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
}

/** A colour as hex plus alpha, or null when it is not one this reads. */
export function readColor(raw: string): Rgba | null {
  const c = raw.trim().toLowerCase();
  if (c === "transparent") return { hex: "#000000", alpha: 0 };
  if (NAMED[c]) return { hex: NAMED[c], alpha: 1 };
  let m = /^#([0-9a-f]{3,4})$/.exec(c);
  if (m) {
    const [r, g, b, a] = m[1].split("").map((d) => parseInt(d + d, 16));
    return { hex: `#${hex2(r)}${hex2(g)}${hex2(b)}`, alpha: a === undefined ? 1 : a / 255 };
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(c);
  if (m) return { hex: `#${m[1]}`, alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  m = /^rgba?\(([^)]+)\)$/.exec(c);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n))) return null;
    const alpha = parts.length > 3 && Number.isFinite(parts[3]) ? parts[3] : 1;
    return { hex: `#${hex2(parts[0])}${hex2(parts[1])}${hex2(parts[2])}`, alpha };
  }
  return null;
}

/** Split on commas that are not inside parentheses. */
export function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** "rgba(1,2,3,0.5) 10px 20px" → the colour and its positions. */
function readStop(raw: string): { color: Rgba; at: string[] } | null {
  const m = /^((?:rgba?\([^)]*\))|#[0-9a-f]+|[a-z]+)\s*(.*)$/i.exec(raw.trim());
  if (!m) return null;
  const color = readColor(m[1]);
  if (!color) return null;
  return { color, at: m[2].split(/\s+/).filter(Boolean) };
}

function toUnit(pos: string): number | null {
  const m = /^(-?[\d.]+)%$/.exec(pos);
  if (m) return Number(m[1]) / 100;
  if (pos === "0") return 0;
  return null;
}

function toPx(pos: string): number | null {
  const m = /^(-?[\d.]+)(px)?$/.exec(pos);
  return m ? Number(m[1]) : null;
}

/**
 * Stops with every offset filled in, the CSS way: the first defaults to 0,
 * the last to 1, the rest spaced evenly between their known neighbours.
 * `transparent` takes its neighbour's colour at no opacity, which is how
 * CSS blends to it (in premultiplied colour) rather than through black.
 */
function fillStops(raw: { color: Rgba; offset: number | null }[]): GradientStop[] {
  const n = raw.length;
  const offsets = raw.map((s) => s.offset);
  if (offsets[0] === null) offsets[0] = 0;
  if (offsets[n - 1] === null) offsets[n - 1] = 1;
  for (let i = 1; i < n - 1; i++) {
    if (offsets[i] !== null) continue;
    let j = i;
    while (offsets[j] === null) j++;
    const from = offsets[i - 1] as number;
    const to = offsets[j] as number;
    for (let k = i; k < j; k++) offsets[k] = from + ((to - from) * (k - i + 1)) / (j - i + 1);
  }
  return raw.map((s, i) => {
    let color = s.color;
    if (color.alpha === 0) {
      const near = raw[i + 1]?.color.alpha ? raw[i + 1] : raw[i - 1];
      if (near) color = { hex: near.color.hex, alpha: 0 };
    }
    return { color: color.hex, opacity: color.alpha, offset: offsets[i] as number };
  });
}

function readAngle(first: string): number | null {
  const m = /^(-?[\d.]+)deg$/.exec(first.trim());
  return m ? Number(m[1]) : null;
}

function readLinear(args: string[]): PaintLayer | null {
  const angle = readAngle(args[0]);
  const stopArgs = angle === null ? args : args.slice(1);
  const stops: { color: Rgba; offset: number | null }[] = [];
  for (const a of stopArgs) {
    const s = readStop(a);
    if (!s) return null;
    if (s.at.length === 0) stops.push({ color: s.color, offset: null });
    for (const p of s.at) stops.push({ color: s.color, offset: toUnit(p) });
  }
  if (stops.length < 2) return null;
  return { kind: "linear", angle: angle ?? 180, stops: fillStops(stops) };
}

function readBands(args: string[]): PaintLayer | null {
  const angle = readAngle(args[0]);
  const stopArgs = angle === null ? args : args.slice(1);
  const bands: { color: string; opacity: number; from: number; to: number }[] = [];
  for (const a of stopArgs) {
    const s = readStop(a);
    if (!s || s.at.length !== 2) return null;
    const from = toPx(s.at[0]);
    const to = toPx(s.at[1]);
    if (from === null || to === null) return null;
    bands.push({ color: s.color.hex, opacity: s.color.alpha, from, to });
  }
  if (!bands.length) return null;
  return { kind: "bands", angle: angle ?? 180, period: bands[bands.length - 1].to, bands };
}

function readLength(raw: string): Length | null {
  let m = /^(-?[\d.]+)%$/.exec(raw);
  if (m) return { value: Number(m[1]) / 100, unit: "%" };
  m = /^(-?[\d.]+)px$/.exec(raw);
  return m ? { value: Number(m[1]), unit: "px" } : null;
}

function readRadial(args: string[]): PaintLayer | null {
  const shape = /^(\S+)\s+(\S+)\s+at\s+(\S+)\s+(\S+)$/.exec(args[0].trim());
  if (!shape) return null;
  const rx = readLength(shape[1]);
  const ry = readLength(shape[2]);
  const cx = toUnit(shape[3]);
  const cy = toUnit(shape[4]);
  if (!rx || !ry || cx === null || cy === null) return null;
  const stops: { color: Rgba; offset: number | null }[] = [];
  for (const a of args.slice(1)) {
    const s = readStop(a);
    if (!s) return null;
    stops.push({ color: s.color, offset: s.at.length ? toUnit(s.at[0]) : null });
  }
  if (stops.length < 2) return null;
  return { kind: "radial", rx, ry, cx, cy, stops: fillStops(stops) };
}

/**
 * A CSS background, as layers listed top first (CSS order). A painter
 * draws them in reverse so the first one ends up on top.
 */
export function readPaint(css: string): PaintLayer[] {
  const out: PaintLayer[] = [];
  for (const part of splitTop(css)) {
    const fn = /^([a-z-]+)\(([\s\S]*)\)$/i.exec(part);
    let layer: PaintLayer | null = null;
    if (!fn) {
      const c = readColor(part);
      layer = c ? { kind: "color", color: c.hex, opacity: c.alpha } : null;
    } else {
      const args = splitTop(fn[2]);
      if (fn[1] === "linear-gradient") layer = readLinear(args);
      else if (fn[1] === "repeating-linear-gradient") layer = readBands(args);
      else if (fn[1] === "radial-gradient") layer = readRadial(args);
    }
    if (layer) out.push(layer);
  }
  return out;
}

/**
 * Where a CSS linear gradient's line runs in a w×h box: through the centre
 * at the angle (0deg points up, 90deg right), long enough that the corners
 * land on 0 and 1, which is the CSS rule.
 */
export function linearLine(angle: number, w: number, h: number): { x1: number; y1: number; x2: number; y2: number } {
  const a = (angle * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const cx = w / 2;
  const cy = h / 2;
  return { x1: cx - dx * half, y1: cy - dy * half, x2: cx + dx * half, y2: cy + dy * half };
}

/** A CSS border shorthand, "2px dashed #ff7ab8", or null. */
export function readBorder(css: string | undefined): { width: number; style: "solid" | "dashed"; color: string } | null {
  if (!css) return null;
  const m = /^([\d.]+)px\s+(solid|dashed)\s+(.+)$/.exec(css.trim());
  if (!m) return null;
  const c = readColor(m[3]);
  if (!c) return null;
  const color = c.alpha === 1 ? c.hex : `rgba(${parseInt(c.hex.slice(1, 3), 16)},${parseInt(c.hex.slice(3, 5), 16)},${parseInt(c.hex.slice(5, 7), 16)},${c.alpha})`;
  return { width: Number(m[1]), style: m[2] as "solid" | "dashed", color };
}

/** A hard box-shadow, "3px 3px 0 #2a2000": the offset and colour, or null for a soft one. */
export function readHardShadow(css: string | undefined): { x: number; y: number; color: string } | null {
  if (!css) return null;
  const m = /^(-?[\d.]+)px\s+(-?[\d.]+)px\s+0(?:px)?\s+(#[0-9a-f]+)$/i.exec(css.trim());
  return m ? { x: Number(m[1]), y: Number(m[2]), color: m[3] } : null;
}
