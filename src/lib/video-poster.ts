/**
 * Shot media constants and poster-frame capture.
 *
 * Extracted from ShotComposer so the new camera-first creator and the old
 * composer agree on the limits instead of drifting apart.
 */

export { MAX_SHOT_MB, MAX_SHOW_MB, isBlankFrame, posterTimes } from "@hypefy/core/poster-frames";
import { POSTER_WIDTH, isBlankFrame, posterTimes } from "@hypefy/core/poster-frames";

/** Long enough for a phone to decode a big clip, short enough not to hold a publish. */
const GIVE_UP_MS = 12_000;

/**
 * Grab a still from a video for use as its poster.
 *
 * `at` is a chosen cover time in seconds; without one, or when the frame
 * there is black, it tries further in (see posterTimes). A black poster is
 * the same as no poster to anyone looking at the grid, and the first frames
 * of a phone recording are very often black, which is why the cover picker
 * exists and why this does not stop at the first attempt.
 *
 * Waits for a frame to actually be decoded before drawing — a seek reports
 * itself done before the picture is there on some phones, and drawing then
 * gives exactly the black frame above.
 *
 * Resolves null on any failure, and gives up after 12s so a video the
 * browser cannot decode never hangs a publish.
 */
export function capturePoster(src: string, at?: number | null): Promise<Blob | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    // Set BEFORE src, and required for any source that is not a local blob:
    // drawing a cross-origin video onto a canvas taints it, and the toBlob
    // below then throws a SecurityError. Publishing captures from a local
    // object URL where this is moot, but anything re-capturing from storage
    // (a backfill for the Shots that predate posters) needs it, and Supabase
    // Storage does send the CORS headers that make it work.
    video.crossOrigin = "anonymous";

    let done = false;
    const finish = (blob: Blob | null) => {
      if (done) return;
      done = true;
      clearTimeout(bail);
      video.removeAttribute("src");
      video.load();
      resolve(blob);
    };
    const bail = setTimeout(() => finish(null), GIVE_UP_MS);

    video.onerror = () => finish(null);

    video.onloadeddata = async () => {
      const times = posterTimes(video.duration, at);
      let best: Blob | null = null;
      for (const t of times) {
        const frame = await drawAt(video, t);
        if (!frame) continue;
        // The first frame with something in it wins; a black one is kept
        // only in case every other attempt fails too.
        if (!frame.blank) return finish(frame.blob);
        best = best ?? frame.blob;
      }
      finish(best);
    };

    video.src = src;
    video.load();
  });
}

/** Seek, wait for the picture, draw it. Null if the seek or the draw fails. */
function drawAt(
  video: HTMLVideoElement,
  time: number,
): Promise<{ blob: Blob | null; blank: boolean } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const give = setTimeout(() => settle(null), 4000);
    const settle = (v: { blob: Blob | null; blank: boolean } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(give);
      video.onseeked = null;
      resolve(v);
    };

    video.onseeked = () => {
      // A seek says it is done before the frame is necessarily painted. Where
      // the browser can tell us a frame is ready, wait for it; otherwise give
      // it a tick, which is what the rest have.
      const draw = () => settle(paint(video));
      const withFrame = video as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      };
      if (typeof withFrame.requestVideoFrameCallback === "function") {
        withFrame.requestVideoFrameCallback(draw);
      } else {
        setTimeout(draw, 60);
      }
    };

    try {
      video.currentTime = time;
    } catch {
      settle(null);
    }
  });
}

/** The frame on screen, as a JPEG, and whether it is simply black. */
function paint(video: HTMLVideoElement): { blob: Blob | null; blank: boolean } | null {
  const scale = Math.min(1, POSTER_WIDTH / (video.videoWidth || POSTER_WIDTH));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((video.videoWidth || POSTER_WIDTH) * scale);
  canvas.height = Math.round((video.videoHeight || POSTER_WIDTH) * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  let blank = false;
  try {
    blank = isBlankFrame(ctx.getImageData(0, 0, canvas.width, canvas.height));
  } catch {
    // A tainted canvas cannot be read — or written out either, so there is
    // nothing to judge and nothing to keep.
    return null;
  }
  const url = canvas.toDataURL("image/jpeg", 0.82);
  const bin = atob(url.slice(url.indexOf(",") + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { blob: new Blob([bytes], { type: "image/jpeg" }), blank };
}
