"use client";

/**
 * A letter, open, filling the screen.
 *
 * Nothing is fetched here: the bubble already broke the seal and holds the
 * words, so this is only the reading of them. The song, where the sender
 * put one, sits as a disc in the corner the sender left it in.
 */

import { useEffect, useRef, useState } from "react";
import { Download, Feather, X } from "lucide-react";
import { SHEET_H, SHEET_W, type OpenedLetter } from "@hypefy/core/dm-letter";
import { LetterSheet } from "./LetterArt";

export function LetterReader({
  letter,
  from,
  to,
  onClose,
  onWriteBack,
  onSave,
}: {
  letter: OpenedLetter;
  from?: string | null;
  to?: string | null;
  onClose: () => void;
  onWriteBack?: () => void;
  onSave?: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const song = letter.items.find((i) => i.k === "song");
  const width = Math.min(390, typeof window === "undefined" ? 390 : window.innerWidth);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  // The song starts when the letter opens, which is what a song on a letter
  // is for. A browser that refuses to play unasked simply leaves the disc
  // still, and tapping it starts the song.
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    void el.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
    return () => {
      el.pause();
    };
  }, []);

  const toggleSong = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play().then(() => setPlaying(true), () => setPlaying(false));
    else {
      el.pause();
      setPlaying(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Letter from @${from ?? "them"}`}
      style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(6,6,6,.92)", display: "flex", flexDirection: "column", alignItems: "center", overflowY: "auto" }}
    >
      <div style={{ position: "sticky", top: 0, alignSelf: "stretch", display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", background: "linear-gradient(#060606,rgba(6,6,6,0))" }}>
        <button type="button" onClick={onClose} aria-label="Close the letter" style={{ width: 40, height: 40, borderRadius: 14, border: 0, background: "rgba(255,255,255,.06)", color: "#fff", display: "grid", placeItems: "center" }}>
          <X size={20} />
        </button>
        <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: "#e8e8e8" }}>From @{from ?? "them"}</span>
        {letter.allowSave && onSave ? (
          <button type="button" onClick={onSave} aria-label="Save this letter as an image" style={{ width: 40, height: 40, borderRadius: 14, border: 0, background: "rgba(255,255,255,.06)", color: "#fff", display: "grid", placeItems: "center" }}>
            <Download size={19} />
          </button>
        ) : null}
      </div>
      <div style={{ padding: "0 0 112px" }}>
        <LetterSheet
          paper={letter.paper}
          font={letter.font}
          ink={letter.ink}
          body={letter.body}
          items={letter.items}
          to={to}
          from={from}
          width={width}
          rounded={0}
        />
      </div>
      {song?.src ? <audio ref={audio} src={song.src} loop preload="auto" /> : null}
      {song ? (
        <button
          type="button"
          onClick={toggleSong}
          aria-label={playing ? `Pause ${song.title}` : `Play ${song.title}`}
          style={{
            position: "fixed",
            // Where the sender dragged it, kept inside the screen; bottom
            // left is where it starts, which is what Naitik asked for.
            left: Math.max(12, Math.min(width - 160, (song.x / SHEET_W) * width)),
            bottom: Math.max(96, Math.min(360, SHEET_H - song.y - 40)),
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 14px 8px 8px",
            borderRadius: 999,
            background: "rgba(20,20,20,.9)",
            color: "#f2f2f2",
            maxWidth: Math.min(300, width - 36),
            border: 0,
            textAlign: "left",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 34,
              height: 34,
              borderRadius: "50%",
              background: song.art ? `center/cover url(${JSON.stringify(song.art)})` : "conic-gradient(#e0453f,#ffb400,#a3e635,#2e6fe0,#e0453f)",
              display: "grid",
              placeItems: "center",
              animation: "spin 4s linear infinite",
              animationPlayState: playing ? "running" : "paused",
            }}
          >
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#141414" }} />
          </span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{song.title || "A song"}</span>
            <span style={{ display: "block", fontSize: 11.5, color: "#a8a8a8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{song.artist}</span>
          </span>
        </button>
      ) : null}
      {onWriteBack ? (
        <button
          type="button"
          onClick={onWriteBack}
          style={{ position: "fixed", right: 18, bottom: 96, height: 50, padding: "0 20px", borderRadius: 18, border: 0, background: "#f2f2f2", color: "#0a0a0a", fontSize: 15, fontWeight: 800, display: "flex", alignItems: "center", gap: 8 }}
        >
          <Feather size={18} /> Write back
        </button>
      ) : null}
    </div>
  );
}
