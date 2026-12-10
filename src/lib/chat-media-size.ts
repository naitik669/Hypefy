import type { CSSProperties } from "react";
import { MEDIA_W } from "@/lib/chat-thread";

/**
 * A photo, video or GIF in a chat, with its shape known before it loads.
 *
 * Media bubbles had a width and no height, so each one was nothing until
 * its picture arrived and then grew to full size. In a chat that scrolls
 * from the bottom, a picture growing below what you are reading pushes what
 * you are reading up: the thread jumped as media loaded, on open and when
 * scrolled back.
 *
 * The sender knows the size, so it travels with the message as
 * metadata.w / metadata.h (send_message keeps them from 0237 on). Messages
 * sent before that, or by an app that does not send them, have none and are
 * drawn exactly as before.
 */

export type MediaSize = { w: number; h: number };

/** The widest a media bubble is drawn. */
const MAX_W = MEDIA_W;
/** The bounds send_message clamps to; anything outside is not a size. */
const MAX_SIDE = 10000;

function side(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= MAX_SIDE ? Math.floor(v) : null;
}

/** The size a message carries, or null when it carries none that is usable. */
export function readMediaSize(meta: { w?: unknown; h?: unknown } | null | undefined): MediaSize | null {
  const w = side(meta?.w);
  const h = side(meta?.h);
  return w && h ? { w, h } : null;
}

/** What send_message is given: the size when there is one, else nothing. */
export function sizeMeta(size: MediaSize | null | undefined): { w: number; h: number } | Record<string, never> {
  const s = readMediaSize(size);
  return s ? { w: s.w, h: s.h } : {};
}

/**
 * The bubble's box.
 *
 * A photo and a video were already drawn MAX_W wide at their own shape, so
 * with a size the box is that width with that aspect ratio — the same
 * picture, holding its space from the first paint. A GIF was drawn at its
 * own width up to MAX_W, so it keeps that rule. Without a size, the styles
 * each kind had before.
 */
export function mediaBoxStyle(kind: string, size: MediaSize | null): CSSProperties {
  if (kind === "video") {
    return size ? { width: MAX_W, maxWidth: "100%", aspectRatio: `${size.w} / ${size.h}` } : { width: MAX_W, maxWidth: "100%" };
  }
  if (kind === "gif") {
    return size
      ? { width: Math.min(MAX_W, size.w), maxWidth: MAX_W, aspectRatio: `${size.w} / ${size.h}` }
      : { maxWidth: MAX_W };
  }
  return size ? { width: MAX_W, maxWidth: MAX_W, aspectRatio: `${size.w} / ${size.h}` } : { width: MAX_W, maxWidth: MAX_W };
}

/**
 * Measure a photo or video on this device before it is sent.
 *
 * Resolves null rather than failing — a size is an improvement, never a
 * reason not to send — and gives up after `timeoutMs`.
 */
export function measureFile(file: Blob, type: "image" | "video", timeoutMs = 3000): Promise<MediaSize | null> {
  return new Promise((resolve) => {
    let url: string | null = null;
    let done = false;
    const finish = (s: MediaSize | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
      resolve(s);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    // Anything missing or throwing — no DOM, no Image, a file the browser
    // will not open — is the same answer: no size, send anyway.
    try {
      url = URL.createObjectURL(file);
      if (type === "video") {
        const v = document.createElement("video");
        v.preload = "metadata";
        v.muted = true;
        v.onloadedmetadata = () => finish(readMediaSize({ w: v.videoWidth, h: v.videoHeight }));
        v.onerror = () => finish(null);
        v.src = url;
      } else {
        const img = new Image();
        img.onload = () => finish(readMediaSize({ w: img.naturalWidth, h: img.naturalHeight }));
        img.onerror = () => finish(null);
        img.src = url;
      }
    } catch {
      finish(null);
    }
  });
}
