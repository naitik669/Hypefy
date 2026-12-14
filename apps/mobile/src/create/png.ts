import { unzlibSync } from "fflate";

/**
 * Just enough PNG to read a tiny image's pixels: 8-bit RGB or RGBA, not
 * interlaced, which is what expo-image-manipulator writes.
 *
 * Why it exists: the web refuses a photo that matches one already taken
 * down by hashing it in a canvas before upload (src/lib/media-hash-client).
 * React Native has no canvas and no way to read pixels, so the phone asks
 * the manipulator for the same 9x8 thumbnail as a PNG and reads it here.
 * Anything this cannot read returns null, which the caller treats as the
 * web does a decode failure: "we do not know", let it through.
 */
export function decodePng(bytes: Uint8Array): { width: number; height: number; rgba: Uint8Array } | null {
  try {
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (let i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 8;
    let width = 0;
    let height = 0;
    let channels = 0;
    const idat: Uint8Array[] = [];
    while (at + 8 <= bytes.length) {
      const len = view.getUint32(at);
      const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
      const data = bytes.subarray(at + 8, at + 8 + len);
      if (type === "IHDR") {
        width = view.getUint32(at + 8);
        height = view.getUint32(at + 12);
        const depth = data[8];
        const colour = data[9];
        const interlace = data[12];
        if (depth !== 8 || interlace !== 0) return null;
        channels = colour === 6 ? 4 : colour === 2 ? 3 : 0;
        if (!channels) return null;
      } else if (type === "IDAT") {
        idat.push(data);
      } else if (type === "IEND") {
        break;
      }
      at += 12 + len;
    }
    if (!width || !height || !idat.length) return null;
    const joined = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
    let o = 0;
    for (const c of idat) {
      joined.set(c, o);
      o += c.length;
    }
    const raw = unzlibSync(joined);
    const stride = width * channels;
    if (raw.length < height * (stride + 1)) return null;
    const px = new Uint8Array(height * stride);
    for (let y = 0; y < height; y++) {
      const filter = raw[y * (stride + 1)];
      const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let x = 0; x < stride; x++) {
        const a = x >= channels ? px[y * stride + x - channels] : 0;
        const b = y > 0 ? px[(y - 1) * stride + x] : 0;
        const c = x >= channels && y > 0 ? px[(y - 1) * stride + x - channels] : 0;
        let v = line[x];
        if (filter === 1) v += a;
        else if (filter === 2) v += b;
        else if (filter === 3) v += (a + b) >> 1;
        else if (filter === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        } else if (filter !== 0) return null;
        px[y * stride + x] = v & 255;
      }
    }
    if (channels === 4) return { width, height, rgba: px };
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0, j = 0; i < px.length; i += 3, j += 4) {
      rgba[j] = px[i];
      rgba[j + 1] = px[i + 1];
      rgba[j + 2] = px[i + 2];
      rgba[j + 3] = 255;
    }
    return { width, height, rgba };
  } catch {
    return null;
  }
}
