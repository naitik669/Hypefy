"use client";

import { useEffect, useState } from "react";
import { formatPackCode, packCover, type StickerPack } from "@hypefy/core/sticker-packs";
import { stickerUrl, type Sticker } from "@hypefy/core/stickers";
import { hypefyQrDataUrl, paintHypefyQr } from "@/lib/hypefy-qr";
import { StickerImage } from "@/components/stickers/StickerImage";

/**
 * A pack's code, in the two shapes from board g5.
 *
 *  - The banner: a horizontal strip — two of the pack's stickers, the name,
 *    the eight characters, and a small square a camera reads. It is the
 *    default, because it lies along the bottom of a Show or a screenshot
 *    without covering what people are looking at. The little square stays:
 *    bars alone would only scan in our own camera.
 *  - The square: white, the code with the pack's cover in the middle, the
 *    name and the code under it. Kept as a Save image option.
 *
 * Both hold the pack's link (packLink), so any phone camera opens the
 * pack's page, and our own scanner reads the code out of it.
 */
export type QrShape = "banner" | "square";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

/** The Hypefy QR for this link, drawn once the page is in a browser. */
function useQr(link: string, px: number): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- drawn on a canvas, which only exists in the browser
    setSrc(hypefyQrDataUrl(link, px));
  }, [link, px]);
  return src;
}

export function PackQrSquare({ pack, link }: { pack: StickerPack; link: string }) {
  const src = useQr(link, 456);
  const [front] = packCover(pack.stickers, pack.coverStickerId, 1);
  return (
    <div data-qr-square className="flex flex-col items-center gap-3 rounded-3xl bg-white p-[18px]">
      <div className="relative h-[228px] w-[228px]">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- a data URL drawn here
          <img src={src} alt={`QR code for ${pack.name}`} width={228} height={228} className="h-full w-full" />
        ) : (
          <span className="block h-full w-full animate-pulse rounded-2xl bg-black/[0.06]" />
        )}
        {front && (
          // The cover sits where the code's badge is cleared — damage the
          // code's error correction already allows for — so a screenshot
          // of it still says whose it is.
          <span className="absolute left-1/2 top-1/2 flex h-[62px] w-[62px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-2xl bg-white">
            <StickerImage sticker={front} box={{ width: 48, height: 48 }} />
          </span>
        )}
      </div>
      <span className="text-[15px] font-extrabold text-[#0a0a0a]">{pack.name}</span>
      <span className="text-[11.5px] font-bold tracking-[0.1em] text-[#6a6a6a]">{formatPackCode(pack.code)}</span>
    </div>
  );
}

export function PackQrBanner({
  pack,
  link,
  light = false,
  caption,
}: {
  pack: StickerPack;
  link: string;
  light?: boolean;
  /** The small line under the name. Defaults to the code and the count. */
  caption?: string;
}) {
  const src = useQr(link, 168);
  const [a, b] = packCover(pack.stickers, pack.coverStickerId, 2);
  const n = pack.stickers.length;
  return (
    <div
      data-qr-banner
      className={`flex h-[76px] items-center gap-3 overflow-hidden rounded-[18px] border px-3 ${light ? "border-[#e6e6e6] bg-white" : "border-[#2a2a2a] bg-[#141414]"}`}
    >
      <span className="relative h-14 w-[60px] shrink-0">
        {b && (
          <span className="absolute bottom-0 left-0" style={{ transform: "rotate(-9deg)" }}>
            <StickerImage sticker={b} box={{ width: 46, height: 50 }} />
          </span>
        )}
        {a && (
          <span className="absolute bottom-0 left-3 z-[1]">
            <StickerImage sticker={a} box={{ width: 46, height: 50 }} />
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <b className={`truncate text-[14px] font-extrabold ${light ? "text-[#0a0a0a]" : "text-white"}`}>{pack.name}</b>
        <span className={`truncate text-[11px] font-bold tracking-[0.06em] ${light ? "text-[#6a6a6a]" : "text-[#8a8a8a]"}`}>
          {caption ?? `${formatPackCode(pack.code)} · ${n} sticker${n === 1 ? "" : "s"}`}
        </span>
      </span>
      <span className={`h-14 w-14 shrink-0 rounded-[10px] p-1 ${light ? "bg-[#f2f2f2]" : "bg-white"}`}>
        {src && (
          // eslint-disable-next-line @next/next/no-img-element -- a data URL drawn here
          <img src={src} alt={`QR code for ${pack.name}`} width={48} height={48} className="h-full w-full" />
        )}
      </span>
    </div>
  );
}

/* ── Save image ─────────────────────────────────────────────────────────── */

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    // The sticker bucket is public and answers with an open CORS header;
    // without this the canvas is tainted and cannot be saved.
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawFitted(ctx: CanvasRenderingContext2D, img: HTMLImageElement, s: Sticker, x: number, y: number, w: number, h: number) {
  const k = Math.min(w / s.width, h / s.height);
  const dw = s.width * k;
  const dh = s.height * k;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh), dw, dh);
}

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

const FONT = '"Plus Jakarta Sans", system-ui, sans-serif';

async function paint(shape: QrShape, pack: StickerPack, link: string, withPictures: boolean): Promise<HTMLCanvasElement> {
  const cover = packCover(pack.stickers, pack.coverStickerId, 2);
  const pics = withPictures ? await Promise.all(cover.map((s) => loadImage(stickerUrl(SUPABASE_URL, s.path)))) : [];
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  const code = formatPackCode(pack.code);

  if (shape === "square") {
    canvas.width = 1080;
    canvas.height = 1300;
    ctx.fillStyle = "#ffffff";
    rounded(ctx, 0, 0, 1080, 1300, 96);
    ctx.fill();
    const q = 900;
    ctx.save();
    ctx.translate(90, 90);
    paintHypefyQr(ctx, link, q);
    ctx.restore();
    if (pics[0] && cover[0]) {
      const side = q * 0.27;
      const x = 90 + (q - side) / 2;
      const y = 90 + (q - side) / 2;
      ctx.fillStyle = "#ffffff";
      rounded(ctx, x, y, side, side, side * 0.26);
      ctx.fill();
      drawFitted(ctx, pics[0], cover[0], x + side * 0.12, y + side * 0.12, side * 0.76, side * 0.76);
    }
    ctx.textAlign = "center";
    ctx.fillStyle = "#0a0a0a";
    ctx.font = `800 60px ${FONT}`;
    ctx.fillText(pack.name, 540, 1100, 960);
    ctx.fillStyle = "#6a6a6a";
    ctx.font = `700 42px ${FONT}`;
    ctx.fillText(code.split("").join(" "), 540, 1180);
  } else {
    canvas.width = 1500;
    canvas.height = 380;
    ctx.fillStyle = "#141414";
    rounded(ctx, 0, 0, 1500, 380, 90);
    ctx.fill();
    if (pics[1] && cover[1]) {
      ctx.save();
      ctx.translate(60 + 115, 330);
      ctx.rotate((-9 * Math.PI) / 180);
      drawFitted(ctx, pics[1], cover[1], -115, -250, 230, 250);
      ctx.restore();
    }
    if (pics[0] && cover[0]) drawFitted(ctx, pics[0], cover[0], 120, 80, 230, 250);
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 70px ${FONT}`;
    ctx.fillText(pack.name, 400, 180, 700);
    ctx.fillStyle = "#8a8a8a";
    ctx.font = `700 46px ${FONT}`;
    ctx.fillText(`${code} · ${pack.stickers.length} stickers`, 400, 260, 700);
    ctx.fillStyle = "#ffffff";
    rounded(ctx, 1160, 50, 280, 280, 50);
    ctx.fill();
    ctx.save();
    ctx.translate(1180, 70);
    paintHypefyQr(ctx, link, 240);
    ctx.restore();
  }
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), "image/png");
    } catch {
      // A tainted canvas throws here rather than calling back.
      resolve(null);
    }
  });
}

/**
 * The code as a PNG, in the shape asked for. If the stickers can't be read
 * into the picture it is drawn without them — the code is what has to
 * survive, and the name and the eight characters are printed beside it.
 */
export async function packQrImage(shape: QrShape, pack: StickerPack, link: string): Promise<Blob | null> {
  try {
    const blob = await toBlob(await paint(shape, pack, link, true));
    if (blob) return blob;
    return await toBlob(await paint(shape, pack, link, false));
  } catch {
    return null;
  }
}

export function packQrFileName(pack: StickerPack, shape: QrShape): string {
  const safe = pack.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 32) || "pack";
  return `${safe}-${pack.code}${shape === "banner" ? "-banner" : ""}.png`;
}
