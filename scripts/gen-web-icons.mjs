// Web icons, cut from the one source of truth: resources/icon.png (the 1024
// black tile with the white H and lime full stop, also the phone app's icon).
// Run: node scripts/gen-web-icons.mjs
//
// Two families, because the platforms disagree about who owns the corners:
//
// ROUNDED, transparent corners — the browser tab (/icon.png, /favicon.ico),
// the manifest's purpose "any" icons (a desktop install shows them in the
// dock or taskbar exactly as drawn) and notifications. No browser or desktop
// shell rounds these, so the corners have to be in the file.
//
// SQUARE, fully opaque — the apple-touch-icon and the manifest's "maskable"
// icon. iOS cuts its own squircle and paints any transparency black;
// Android's launcher cuts its own shape from a maskable icon. Rounding these
// would show our curve inside theirs. public/icons/icon-maskable-512.png is
// already that square (its H. sits well inside the 80% safe circle) and is
// not rewritten here. The phone app's launcher icons
// (resources/, apps/mobile) are untouched for the same reason.
//
// Corner radius 22% of the width: design A, picked on the "Round the Hypefy
// app icon" card on 13 Dec 2026.
import sharp from "sharp";
import { writeFileSync } from "node:fs";

const SRC = "resources/icon.png";
export const CORNER = 0.22;

function roundedMask(size) {
  const r = size * CORNER;
  return Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" rx="${r}" ry="${r}" fill="#fff"/></svg>`,
  );
}

async function rounded(size) {
  return sharp(SRC)
    .resize(size, size, { kernel: "lanczos3" })
    .ensureAlpha()
    .composite([{ input: roundedMask(size), blend: "dest-in" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function square(size) {
  return sharp(SRC)
    .resize(size, size, { kernel: "lanczos3" })
    .flatten({ background: "#000000" })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// An .ico holding PNG entries (supported by every browser since IE Vista).
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)]);
}

writeFileSync("src/app/icon.png", await rounded(256));
writeFileSync("public/icons/icon-192.png", await rounded(192));
writeFileSync("public/icons/icon-512.png", await rounded(512));
writeFileSync(
  "public/favicon.ico",
  ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await rounded(size) })))),
);
writeFileSync("public/icons/apple-touch-icon.png", await square(180));

console.log("Web icons written.");
