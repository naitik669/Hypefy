"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { PACK_HOSTS, codeFromScan } from "@hypefy/core/sticker-packs";
import { BLANK_POSTER } from "@/lib/blank-poster";

/** The ZXing reader the polyfill loads, served from here rather than a CDN. */
export const ZXING_WASM = "/vendor/zxing_reader-3.1.7.wasm";

type Detector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };

/**
 * A QR reader: the browser's own where it has one, otherwise the ZXing
 * polyfill, fetched only now — nobody who never taps Scan pays for it.
 */
async function makeDetector(): Promise<Detector> {
  const native = (globalThis as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (native) {
    try {
      const formats = (await native.getSupportedFormats?.()) ?? ["qr_code"];
      if (formats.includes("qr_code")) return new native({ formats: ["qr_code"] });
    } catch {
      // fall through to the polyfill
    }
  }
  const mod = await import("barcode-detector/ponyfill");
  mod.setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? ZXING_WASM : prefix + path) });
  return new mod.BarcodeDetector({ formats: ["qr_code"] }) as unknown as Detector;
}

/**
 * Scan one (board g5, 4). Opens the camera — the permission is asked here,
 * when Scan is tapped, and nowhere earlier — and reads either shape of the
 * code, square or banner. It only finds the code: nothing is added until
 * Add is tapped on what it found.
 *
 * Only a link from a host we serve counts (codeFromScan), so a code on a
 * poster that points somewhere else opens nothing.
 */
export function PackScanner({
  onCode,
  onType,
  onClose,
}: {
  /** A code was read. The scanner stays open behind whatever opens it. */
  onCode: (code: string) => void;
  /** "Type the code instead". */
  onType: () => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const last = useRef<string | null>(null);
  const onCodeRef = useRef(onCode);
  useEffect(() => { onCodeRef.current = onCode; }, [onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let live = true;
    const hosts = [...PACK_HOSTS, window.location.host.toLowerCase()];

    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setProblem("This browser can't use the camera. Type the code instead.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch (e) {
        const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
        setProblem(denied ? "Camera access is off. Allow it in your browser, or type the code instead." : "Couldn't open the camera.");
        return;
      }
      if (!live) { stream.getTracks().forEach((t) => t.stop()); return; }
      const v = video.current;
      if (!v) return;
      v.srcObject = stream;
      await v.play().catch(() => {});
      let detector: Detector;
      try {
        detector = await makeDetector();
      } catch {
        setProblem("Couldn't start the code reader. Type the code instead.");
        return;
      }
      const tick = async () => {
        if (!live) return;
        if (v.readyState >= 2) {
          try {
            for (const hit of await detector.detect(v)) {
              const code = codeFromScan(hit.rawValue, hosts);
              if (code && code !== last.current) {
                last.current = code;
                onCodeRef.current(code);
              }
            }
          } catch {
            // one bad frame is not a failure
          }
        }
        timer = setTimeout(() => void tick(), 250);
      };
      void tick();
    })();

    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const body = (
    <div role="dialog" aria-modal="true" aria-label="Scan a pack code" className="fixed inset-0 z-[90] overflow-hidden bg-[#0a0a0a] text-white">
      <video poster={BLANK_POSTER} ref={video} playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-x-9 top-[46%] h-[42vw] max-h-[260px] -translate-y-1/2">
        <i className="absolute left-0 top-0 h-[26px] w-[26px] rounded-tl-[10px] border-l-[3px] border-t-[3px] border-[#a3e635]" />
        <i className="absolute right-0 top-0 h-[26px] w-[26px] rounded-tr-[10px] border-r-[3px] border-t-[3px] border-[#a3e635]" />
        <i className="absolute bottom-0 left-0 h-[26px] w-[26px] rounded-bl-[10px] border-b-[3px] border-l-[3px] border-[#a3e635]" />
        <i className="absolute bottom-0 right-0 h-[26px] w-[26px] rounded-br-[10px] border-b-[3px] border-r-[3px] border-[#a3e635]" />
      </div>
      <div className="absolute inset-x-0 top-7 z-[4] flex h-14 items-center gap-2.5 px-3.5">
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-[38px] w-[38px] items-center justify-center rounded-[14px] bg-black/55">
          <X size={20} />
        </button>
        <span className="inline-flex h-[34px] items-center rounded-full bg-black/60 px-3.5 text-[12px] font-bold">Point at a Hypefy code</span>
      </div>
      {problem && (
        <p role="alert" className="absolute inset-x-6 top-1/2 z-[4] -translate-y-1/2 rounded-2xl bg-[#1e1e1e] p-4 text-center text-[13px] font-semibold">
          {problem}
        </p>
      )}
      <div className="absolute inset-x-0 bottom-6 z-[4] flex justify-center">
        <button type="button" onClick={onType} className="h-10 rounded-full bg-white/[0.14] px-4 text-[12.5px] font-bold">
          Type the code instead
        </button>
      </div>
    </div>
  );
  return typeof document === "undefined" ? null : createPortal(body, document.body);
}
