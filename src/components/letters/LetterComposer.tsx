"use client";

/**
 * Writing a letter, from the paper to the post.
 *
 * Three steps, in the order the thing is actually done: choose the paper,
 * write on it, then dress the envelope and press the seal. Nothing is sent
 * until the wax has set, because the hold is the moment you commit.
 */

import { useCallback, useId, useRef, useState } from "react";
import { ArrowLeft, Droplet, ImagePlus, Music, PenLine, Send, Smile, Trash2, Type, Undo2, X } from "lucide-react";
import { TrackPicker } from "@/components/music/TrackPicker";
import { createClient } from "@/lib/supabase/client";
import { shrinkForUpload } from "@/lib/post-image";
import { randomObjectName } from "@hypefy/core/object-name";
import type { Track } from "@hypefy/core/track";
import {
  COVER_H,
  COVER_W,
  FONTS,
  MAX_LETTER_BODY,
  MAX_LETTER_ITEMS,
  PAPERS,
  SEAL_HOLD_MS,
  SHEET_H,
  SHEET_W,
  STICKERS,
  openingLine,
  paperOf,
  WAXES,
  type FontKey,
  type LetterItem,
  type LetterStamp,
  type PaperKey,
  type StampKey,
  type StickerKey,
  type WaxKey,
} from "@hypefy/core/dm-letter";
import { LetterCover, LetterDisc, LetterPhoto, LetterSheet, LetterSticker, LetterStampArt, WaxSeal } from "./LetterArt";

type Step = "paper" | "write" | "seal";
type Tool = "font" | "ink" | "photo" | "sticker" | "draw" | "song";

const INKS = [
  ["Red", "#c23a2e"],
  ["Blue", "#2e5fa3"],
  ["Green", "#3f7a45"],
  ["Pink", "#d64c7f"],
  ["Gold", "#b98516"],
] as const;

const STAMPS: StampKey[] = ["heart", "star", "moon", "leaf"];
/** Where the bin sits on the paper, and how near counts as over it. */
const BIN = { x: 195, y: 634, r: 56 };

export function LetterComposer({
  senderId,
  toName,
  fromName,
  onCancel,
  onSend,
}: {
  /** Whose folder a photo is uploaded into (the chat-media path). */
  senderId: string;
  toName?: string | null;
  fromName?: string | null;
  onCancel: () => void;
  onSend: (letter: {
    body: string;
    paper: PaperKey;
    envelope: PaperKey;
    wax: WaxKey;
    font: FontKey;
    ink: string | null;
    items: LetterItem[];
    stamp: LetterStamp;
    allowSave: boolean;
  }) => Promise<boolean>;
}) {
  const sealId = useId().replace(/:/g, "");
  const [step, setStep] = useState<Step>("paper");
  const [paper, setPaper] = useState<PaperKey>("plain");
  const [envelope, setEnvelope] = useState<PaperKey | null>(null);
  const [wax, setWax] = useState<WaxKey | null>(null);
  const [font, setFont] = useState<FontKey>("hand");
  const [ink, setInk] = useState<string | null>(null);
  const [body, setBody] = useState<string | null>(null);
  const [items, setItems] = useState<LetterItem[]>([]);
  const [stamp, setStamp] = useState<LetterStamp>({ kind: "heart", x: 14, y: 128 });
  const [allowSave, setAllowSave] = useState(true);
  const [tool, setTool] = useState<Tool>("font");
  const [held, setHeld] = useState<number | null>(null);
  const [overBin, setOverBin] = useState(false);
  const [press, setPress] = useState<0 | 1 | 2>(0);
  const [sending, setSending] = useState(false);
  const [songOpen, setSongOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const photoInput = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  const p = paperOf(paper);
  const env = envelope ?? paper;
  const seal = wax ?? paperOf(env).wax;
  const words = body ?? openingLine(paper, toName);
  const sheet = useRef<HTMLDivElement | null>(null);
  const holdTimer = useRef<number | null>(null);
  const drag = useRef<{ i: number; x: number; y: number; ox: number; oy: number; k: number } | null>(null);
  const pen = useRef(false);

  /** Page coordinates to the 390 x 690 the sheet is laid out against. */
  const onSheet = useCallback((cx: number, cy: number) => {
    const r = sheet.current?.getBoundingClientRect();
    if (!r || !r.width) return null;
    return { x: ((cx - r.left) / r.width) * SHEET_W, y: ((cy - r.top) / r.height) * SHEET_H, k: SHEET_W / r.width };
  }, []);

  /**
   * A photo on the paper.
   *
   * It goes to chat-media, the bucket a photo sent in this chat already
   * goes to: private, read through a signed link, so a letter's picture is
   * no more reachable than a letter's words.
   */
  const addPhoto = async (file: File) => {
    if (items.length >= MAX_LETTER_ITEMS || uploading) return;
    setUploading(true);
    setError(null);
    const supabase = createClient();
    const small = await shrinkForUpload(file);
    const path = randomObjectName(senderId, file.name.split(".").pop() ?? "jpg");
    const { error: failed } = await supabase.storage.from("chat-media").upload(path, small, { contentType: small.type });
    setUploading(false);
    if (failed) {
      setError("That photo did not go up. Try again.");
      return;
    }
    const src = supabase.storage.from("chat-media").getPublicUrl(path).data.publicUrl;
    setItems((cur) => cur.concat([{ k: "photo", src, x: 132, y: 330, r: -3 }]));
  };

  const addSong = (t: Track) => {
    setSongOpen(false);
    setItems((cur) => [
      ...cur.filter((i) => i.k !== "song"),
      { k: "song", x: 18, y: 560, title: t.title, artist: t.artist, ...(t.preview ? { src: t.preview } : {}), ...(t.artwork ? { art: t.artwork } : {}) },
    ]);
  };

  const addSticker = (s: StickerKey) =>
    setItems((cur) =>
      cur.length >= MAX_LETTER_ITEMS
        ? cur
        : cur.concat([{ k: "sticker", s, x: 150 + ((cur.length * 37) % 120), y: 300 + ((cur.length * 29) % 110), r: [9, -8, 5][cur.length % 3] }]),
    );

  const startDrag = (i: number) => (e: React.PointerEvent) => {
    const it = items[i];
    if (!it || it.k === "ink") return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const at = onSheet(e.clientX, e.clientY);
    drag.current = { i, x: e.clientX, y: e.clientY, ox: it.x, oy: it.y, k: at?.k ?? 1 };
    setHeld(i);
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const x = d.ox + (e.clientX - d.x) * d.k;
    const y = d.oy + (e.clientY - d.y) * d.k;
    setOverBin(Math.hypot(x - BIN.x, y - BIN.y) < BIN.r);
    setItems((cur) => cur.map((it, i) => (i === d.i && it.k !== "ink" ? { ...it, x, y } : it)));
  };
  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (d && overBin) setItems((cur) => cur.filter((_, i) => i !== d.i));
    setHeld(null);
    setOverBin(false);
  };

  const penDown = (e: React.PointerEvent) => {
    const at = onSheet(e.clientX, e.clientY);
    if (!at) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pen.current = true;
    setItems((cur) => cur.concat([{ k: "ink", d: `M${at.x.toFixed(0)} ${at.y.toFixed(0)}l.1 0`, c: ink ?? p.accent }]));
  };
  const penMove = (e: React.PointerEvent) => {
    if (!pen.current) return;
    const at = onSheet(e.clientX, e.clientY);
    if (!at) return;
    setItems((cur) => {
      const last = cur[cur.length - 1];
      if (!last || last.k !== "ink") return cur;
      return cur.slice(0, -1).concat([{ ...last, d: `${last.d}L${at.x.toFixed(0)} ${at.y.toFixed(0)}` }]);
    });
  };
  const undoInk = () =>
    setItems((cur) => {
      const i = [...cur].reverse().findIndex((x) => x.k === "ink");
      return i < 0 ? cur : cur.filter((_, n) => n !== cur.length - 1 - i);
    });

  const holdSeal = () => {
    if (press === 2) return;
    setPress(1);
    holdTimer.current = window.setTimeout(() => setPress(2), SEAL_HOLD_MS);
  };
  const letGo = () => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    setPress((cur) => (cur === 1 ? 0 : cur));
  };

  const send = async () => {
    if (press !== 2 || sending) return;
    setSending(true);
    setError(null);
    const ok = await onSend({
      body: words.slice(0, MAX_LETTER_BODY),
      paper,
      envelope: env,
      wax: seal,
      font,
      ink,
      items,
      stamp,
      allowSave,
    });
    setSending(false);
    if (!ok) setError("That letter did not go. Try again.");
  };

  const chrome: React.CSSProperties = { position: "fixed", inset: 0, zIndex: 80, background: "#0a0a0a", color: "#fff", display: "flex", flexDirection: "column" };
  const sheetWidth = 352;

  if (step === "paper") {
    return (
      <div style={chrome} role="dialog" aria-modal="true" aria-label="Write a letter">
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 10px" }}>
          <button type="button" onClick={onCancel} aria-label="Close" style={iconBtn}>
            <X size={20} />
          </button>
          <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, letterSpacing: "-.02em" }}>Pick a paper</h2>
        </div>
        <div style={{ flex: 1, display: "flex", gap: 14, overflowX: "auto", padding: "4px 20px 0", scrollSnapType: "x mandatory", alignItems: "center" }}>
          {PAPERS.map((q) => (
            <button
              key={q.key}
              type="button"
              onClick={() => {
                setPaper(q.key);
                setStep("write");
              }}
              aria-label={`${q.name} paper`}
              style={{ border: 0, background: "none", padding: 0, scrollSnapAlign: "center", flex: "none", textAlign: "center", cursor: "pointer" }}
            >
              <LetterSheet paper={q.key} font="hand" body={openingLine(q.key, toName)} to={toName} from={fromName} width={238} rounded={12} />
              <span style={{ display: "block", marginTop: 12, fontSize: 16, fontWeight: 800 }}>{q.name}</span>
            </button>
          ))}
        </div>
        <p style={{ margin: "14px 20px 24px", fontSize: 13.5, color: "#9a9a9a", textAlign: "center" }}>
          {toName ? `For @${toName}. They see the envelope until they break the seal.` : "They see the envelope until they break the seal."}
        </p>
      </div>
    );
  }

  if (step === "write") {
    return (
      <div style={chrome} role="dialog" aria-modal="true" aria-label="Write a letter">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px 8px 6px" }}>
          <button type="button" onClick={() => setStep("paper")} aria-label="Back to the papers" style={iconBtn}>
            <ArrowLeft size={20} />
          </button>
          <span style={{ fontSize: 15, fontWeight: 800 }}>{toName ? `@${toName}` : "Your letter"}</span>
          <button type="button" onClick={() => setStep("seal")} style={{ height: 40, padding: "0 18px", borderRadius: 14, border: 0, background: "#f2f2f2", color: "#0a0a0a", fontSize: 14, fontWeight: 800 }}>
            Seal
          </button>
        </div>
        <input
          ref={photoInput}
          type="file"
          accept="image/*"
          aria-label="Choose a photo for your letter"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void addPhoto(file);
          }}
        />
        <TrackPicker open={songOpen} onClose={() => setSongOpen(false)} onSelect={addSong} pickPart={false} />
        {error ? (
          <p role="alert" style={{ margin: "0 16px 6px", fontSize: 13, color: "#ff9a93" }}>
            {error}
          </p>
        ) : null}
        <div style={{ flex: 1, display: "flex", justifyContent: "center", overflow: "hidden" }}>
          <div ref={sheet} style={{ position: "relative", width: sheetWidth, flex: "none" }}>
            <LetterSheet paper={paper} font={font} ink={ink} body="" to={toName} from={fromName} width={sheetWidth} />
            <textarea
              aria-label="Your letter"
              value={words}
              maxLength={MAX_LETTER_BODY}
              onChange={(e) => setBody(e.target.value)}
              spellCheck={false}
              style={{
                position: "absolute",
                left: (44 / SHEET_W) * sheetWidth,
                top: (p.bodyY / SHEET_H) * ((sheetWidth / SHEET_W) * SHEET_H),
                width: (302 / SHEET_W) * sheetWidth,
                height: ((p.fromY - 8 - p.bodyY) / SHEET_H) * ((sheetWidth / SHEET_W) * SHEET_H),
                border: 0,
                outline: "none",
                resize: "none",
                background: "none",
                padding: 0,
                fontFamily: FONTS.find((f) => f.key === font)?.css,
                fontSize: (FONTS.find((f) => f.key === font)?.size ?? 27) * (sheetWidth / SHEET_W),
                lineHeight: `${36 * (sheetWidth / SHEET_W)}px`,
                fontWeight: 600,
                color: ink ?? p.ink,
                caretColor: p.accent,
                overflow: "hidden",
              }}
            />
            {items.map((it, i) =>
              it.k === "sticker" ? (
                <button
                  key={i}
                  type="button"
                  aria-label={`Move the ${it.s} sticker`}
                  onPointerDown={startDrag(i)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={(e) => {
                    if (e.key === "Delete" || e.key === "Backspace") setItems((cur) => cur.filter((_, n) => n !== i));
                  }}
                  style={{
                    position: "absolute",
                    left: (it.x / SHEET_W) * sheetWidth,
                    top: (it.y / SHEET_H) * ((sheetWidth / SHEET_W) * SHEET_H),
                    border: 0,
                    background: "none",
                    padding: 0,
                    touchAction: "none",
                    cursor: "grab",
                    transform: `rotate(${it.r}deg) scale(${held === i ? (overBin ? 0.45 : 1.08) : 1})`,
                    opacity: held === i && overBin ? 0.75 : 1,
                    transition: "transform .15s ease-out, opacity .15s linear",
                  }}
                >
                  <LetterSticker s={it.s} size={58 * (sheetWidth / SHEET_W)} />
                </button>
              ) : it.k === "photo" || it.k === "song" ? (
                <button
                  key={i}
                  type="button"
                  aria-label={it.k === "photo" ? "Move the photo" : "Move the song"}
                  onPointerDown={startDrag(i)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  style={{
                    position: "absolute",
                    left: (it.x / SHEET_W) * sheetWidth,
                    top: (it.y / SHEET_H) * ((sheetWidth / SHEET_W) * SHEET_H),
                    border: 0,
                    background: "none",
                    padding: 0,
                    touchAction: "none",
                    cursor: "grab",
                    transformOrigin: "0 0",
                    transform: `scale(${sheetWidth / SHEET_W}) rotate(${it.k === "photo" ? it.r : 0}deg) scale(${held === i ? (overBin ? 0.45 : 1.06) : 1})`,
                    opacity: held === i && overBin ? 0.75 : 1,
                    transition: "opacity .15s linear",
                  }}
                >
                  {it.k === "photo" ? <LetterPhoto src={it.src} /> : <LetterDisc title={it.title} artist={it.artist} art={it.art} />}
                </button>
              ) : null,
            )}
            {tool === "draw" ? (
              <div
                onPointerDown={penDown}
                onPointerMove={penMove}
                onPointerUp={() => {
                  pen.current = false;
                }}
                onPointerCancel={() => {
                  pen.current = false;
                }}
                style={{ position: "absolute", inset: 0, touchAction: "none", cursor: "crosshair" }}
              />
            ) : null}
            <span
              aria-hidden="true"
              style={{
                position: "absolute",
                left: ((BIN.x - 34) / SHEET_W) * sheetWidth,
                top: ((BIN.y - 34) / SHEET_H) * ((sheetWidth / SHEET_W) * SHEET_H),
                width: 68 * (sheetWidth / SHEET_W),
                height: 68 * (sheetWidth / SHEET_W),
                borderRadius: "50%",
                background: overBin ? "#d92d2a" : "rgba(20,20,20,.86)",
                color: "#fff",
                display: "grid",
                placeItems: "center",
                opacity: held !== null ? 1 : 0,
                transform: `scale(${overBin ? 1.18 : held !== null ? 1 : 0.5})`,
                pointerEvents: "none",
                transition: "transform .18s cubic-bezier(.3,1.4,.5,1), opacity .15s linear, background .12s linear",
              }}
            >
              <Trash2 size={26} />
            </span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "0 14px", height: 58, overflowX: "auto" }}>
          {tool === "font"
            ? FONTS.map((f) => (
                <button key={f.key} type="button" aria-pressed={font === f.key} onClick={() => setFont(f.key)} style={{ ...chip, flex: 1, fontFamily: f.css, background: font === f.key ? "#f2f2f2" : "#1e1e1e", color: font === f.key ? "#0a0a0a" : "#d0d0d0" }}>
                  {f.name}
                </button>
              ))
            : null}
          {tool === "ink"
            ? [["Paper ink", p.ink] as const, ...INKS].map(([name, c]) => (
                <button key={c} type="button" aria-label={`${name} ink`} onClick={() => setInk(c)} style={{ width: 44, height: 44, border: 0, background: "none", display: "grid", placeItems: "center", flex: "none" }}>
                  <span style={{ width: 28, height: 28, borderRadius: "50%", background: c, boxShadow: (ink ?? p.ink) === c ? "0 0 0 3px #0a0a0a,0 0 0 5px #fff" : "0 0 0 1px #555" }} />
                </button>
              ))
            : null}
          {tool === "sticker"
            ? STICKERS.map((s) => (
                <button key={s} type="button" aria-label={`Add a ${s} sticker`} onClick={() => addSticker(s)} style={{ ...chip, width: 54, flex: "none", background: "#1e1e1e", display: "grid", placeItems: "center" }}>
                  <LetterSticker s={s} size={34} />
                </button>
              ))
            : null}
          {tool === "photo" ? (
            <>
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                disabled={uploading}
                style={{ ...chip, background: "#1e1e1e", color: "#fff", display: "flex", alignItems: "center", gap: 8, flex: "none" }}
              >
                <ImagePlus size={17} /> {uploading ? "Adding" : "Add a photo"}
              </button>
              <span style={{ flex: 1, fontSize: 13, color: "#9a9a9a" }}>Drag it where you want it</span>
            </>
          ) : null}
          {tool === "song" ? (
            <>
              <button
                type="button"
                onClick={() => setSongOpen(true)}
                style={{ ...chip, background: "#1e1e1e", color: "#fff", display: "flex", alignItems: "center", gap: 8, flex: "none" }}
              >
                <Music size={17} /> {items.some((i) => i.k === "song") ? "Change the song" : "Add a song"}
              </button>
              <span style={{ flex: 1, fontSize: 13, color: "#9a9a9a", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {(() => {
                  const song = items.find((i) => i.k === "song");
                  return song ? `${song.title} · ${song.artist}` : "It starts when they open the letter";
                })()}
              </span>
            </>
          ) : null}
          {tool === "draw" ? (
            <>
              <span style={{ flex: 1, fontSize: 14, color: "#c8c8c8" }}>Draw or sign with your finger</span>
              <button type="button" onClick={undoInk} style={{ ...chip, background: "#1e1e1e", color: "#fff", display: "flex", alignItems: "center", gap: 7, flex: "none" }}>
                <Undo2 size={16} /> Undo
              </button>
            </>
          ) : null}
        </div>
        <div style={{ display: "flex", justifyContent: "space-around", padding: "0 8px 14px" }}>
          {(
            [
              ["font", <Type key="t" size={20} />, "Font"],
              ["ink", <Droplet key="i" size={20} />, "Ink"],
              ["photo", <ImagePlus key="p" size={20} />, "Photo"],
              ["sticker", <Smile key="s" size={20} />, "Sticker"],
              ["draw", <PenLine key="d" size={20} />, "Draw"],
              ["song", <Music key="m" size={20} />, "Song"],
            ] as [Tool, React.ReactNode, string][]
          ).map(([k, icon, label]) => (
            <button key={k} type="button" aria-pressed={tool === k} onClick={() => setTool(k)} style={{ width: 58, height: 54, border: 0, borderRadius: 16, background: tool === k ? "#2a2a2a" : "transparent", color: tool === k ? "#fff" : "#a8a8a8", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 5, fontSize: 11.5, fontWeight: 700 }}>
              {icon}
              {label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div style={chrome} role="dialog" aria-modal="true" aria-label="Seal the letter">
      <div style={{ display: "flex", alignItems: "center", padding: "8px 10px" }}>
        <button type="button" onClick={() => setStep("write")} aria-label="Back to writing" style={iconBtn}>
          <ArrowLeft size={20} />
        </button>
      </div>
      <div style={{ textAlign: "center", padding: "0 32px" }}>
        <p style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: "-.02em" }}>{press === 2 ? "Sealed" : press === 1 ? "Keep holding" : "Dress it, then hold to seal"}</p>
        <p style={{ margin: "8px 0 0", fontSize: 14.5, lineHeight: 1.5, color: "#b4b4b4" }}>
          {press === 2 ? `Nobody reads it until ${toName ? `@${toName}` : "they"} break${toName ? "s" : ""} the seal.` : "Press and hold the envelope until the wax sets."}
        </p>
      </div>
      <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
        <button
          type="button"
          aria-label="Hold to seal the letter"
          onPointerDown={holdSeal}
          onPointerUp={letGo}
          onPointerCancel={letGo}
          style={{ position: "relative", border: 0, background: "none", padding: 0, touchAction: "none", transform: press === 1 ? "scale(.982) translateY(3px)" : press === 2 ? "scale(1.01)" : "none", transition: "transform .25s ease-out" }}
        >
          <LetterCover envelope={env} wax={seal} stamp={stamp} to={toName} width={COVER_W} broken={false} sealId={sealId} />
          {press < 2 ? (
            <span
              aria-hidden="true"
              style={{
                position: "absolute",
                left: COVER_W / 2 - 44,
                top: COVER_H * 0.46 - 44,
                width: 88,
                height: 88,
                borderRadius: "50%",
                border: "2px dashed rgba(255,255,255,.55)",
                display: "grid",
                placeItems: "center",
              }}
            >
              {press === 1 ? <WaxSeal wax={seal} size={74} id={`${sealId}-p`} /> : null}
            </span>
          ) : null}
        </button>
      </div>
      <div style={{ display: "flex", gap: 10, justifyContent: "center", padding: "0 12px", minHeight: 62, alignItems: "center", flexWrap: "wrap" }}>
        {WAXES.map((w) => (
          <button key={w.key} type="button" aria-label={`${w.name} wax`} onClick={() => setWax(w.key)} style={{ border: 0, padding: 4, borderRadius: 16, background: seal === w.key ? "#2e2e2e" : "transparent" }}>
            <WaxSeal wax={w.key} size={38} id={`${sealId}-${w.key}`} />
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, justifyContent: "center", padding: "0 12px 4px", flexWrap: "wrap" }}>
        {PAPERS.map((q) => (
          <button key={q.key} type="button" aria-label={`${q.name} envelope`} onClick={() => setEnvelope(q.key)} style={{ border: 0, padding: 0, background: "none" }}>
            <span style={{ display: "block", width: 38, height: 38, borderRadius: 13, background: `linear-gradient(145deg, ${q.accent}, ${q.soft})`, boxShadow: env === q.key ? "0 0 0 3px #0a0a0a,0 0 0 5px #fff" : "0 0 0 1px rgba(255,255,255,.14)" }} />
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, justifyContent: "center", padding: "8px 12px 0", flexWrap: "wrap" }}>
        {STAMPS.map((s) => (
          <button key={s} type="button" aria-label={`${s} stamp`} onClick={() => setStamp((cur) => ({ ...cur, kind: s }))} style={{ border: 0, padding: 4, borderRadius: 13, background: stamp.kind === s ? "#2e2e2e" : "transparent" }}>
            <LetterStampArt stamp={{ kind: s, x: 0, y: 0 }} width={34} frame="#555" />
          </button>
        ))}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={allowSave}
        onClick={() => setAllowSave((v) => !v)}
        style={{ margin: "16px 16px 0", height: 54, border: 0, borderRadius: 18, background: "#171717", color: "#fff", display: "flex", alignItems: "center", gap: 12, padding: "0 16px", fontSize: 14.5, fontWeight: 600, textAlign: "left" }}
      >
        <span style={{ flex: 1 }}>{toName ? `@${toName} can save it as an image` : "They can save it as an image"}</span>
        <span style={{ width: 46, height: 28, borderRadius: 14, background: allowSave ? "#a3e635" : "#444", position: "relative", flex: "none", transition: "background .2s" }}>
          <span style={{ position: "absolute", top: 3, left: allowSave ? 21 : 3, width: 22, height: 22, borderRadius: "50%", background: "#fff", transition: "left .2s" }} />
        </span>
      </button>
      {error ? (
        <p role="alert" style={{ margin: "10px 16px 0", fontSize: 13.5, color: "#ff9a93" }}>
          {error}
        </p>
      ) : null}
      <button
        type="button"
        onClick={send}
        disabled={press !== 2 || sending}
        style={{ margin: "12px 16px 24px", height: 54, border: 0, borderRadius: 18, background: press === 2 ? "#f2f2f2" : "#1e1e1e", color: press === 2 ? "#0a0a0a" : "#8f8f8f", fontSize: 16, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", gap: 9 }}
      >
        {sending ? "Sending" : <><Send size={18} /> {toName ? `Send to @${toName}` : "Send"}</>}
      </button>
    </div>
  );
}

const iconBtn: React.CSSProperties = { width: 40, height: 40, borderRadius: 14, border: 0, background: "transparent", color: "#fff", display: "grid", placeItems: "center" };
const chip: React.CSSProperties = { height: 44, border: 0, borderRadius: 15, padding: "0 14px", background: "#1e1e1e", color: "#e6e6e6", fontSize: 14, fontWeight: 700, whiteSpace: "nowrap" };

