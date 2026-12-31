"use client";

/**
 * The pieces a letter is drawn from: the sheet, the wax seal, the stamp
 * and the envelope. Everything is laid out against the 390 x 690 sheet and
 * the 306 x 202 cover in packages/core, then scaled, so the same letter is
 * the same letter in a chat bubble, full screen and on the phone.
 */

import Image from "next/image";
import { useEffect, useState } from "react";
import { resolveChatMediaUrl } from "@/lib/chat-media-url";
import {
  COVER_H,
  COVER_W,
  SHEET_H,
  SHEET_W,
  fontOf,
  paperOf,
  waxOf,
  type FontKey,
  type LetterItem,
  type LetterStamp,
  type PaperKey,
  type StickerKey,
  type WaxKey,
} from "@hypefy/core/dm-letter";

/** The blob a seal is: not a circle, because wax never is. */
const BLOB =
  "M50 2 C59 0 66 5 73 8 C81 11 89 15 92 24 C95 32 99 40 98 50 C97 58 98 66 93 74 C88 82 81 88 73 92 C65 95 58 99 49 98 C41 97 32 98 25 92 C18 87 9 82 6 74 C2 66 1 58 2 50 C3 41 1 32 6 24 C11 16 18 11 26 8 C33 5 41 4 50 2Z";
/** The H. of the logo, carved into the wax. */
const MARK = "M0 1.307H5.109V9.624H13.307V1.307H18.416V22.693H13.307V13.901H5.109V22.693H0Z";

const WAX_SHADE: Record<WaxKey, [string, string]> = {
  red: ["#d14b40", "#8d1c19"],
  lime: ["#a8e04a", "#6a9c1c"],
  black: ["#4a4a4a", "#1a1a1a"],
  gold: ["#e0b346", "#96681a"],
  pink: ["#e87ba8", "#a83464"],
  blue: ["#5b8ddd", "#1f4687"],
};

/** The wax seal, whole or snapped in two. */
export function WaxSeal({
  wax,
  size,
  broken = false,
  id,
}: {
  wax: WaxKey;
  size: number;
  broken?: boolean;
  id: string;
}) {
  const [light, dark] = WAX_SHADE[wax] ?? WAX_SHADE.red;
  const mid = waxOf(wax).mid;
  const half = (side: "l" | "r") => (
    <g
      clipPath={`url(#${id}-${side})`}
      style={{
        transform: broken
          ? side === "l"
            ? "translate(-7%, 2%) rotate(-7deg)"
            : "translate(7%, 4%) rotate(6deg)"
          : "none",
        transformOrigin: "50% 50%",
        transition: "transform .5s cubic-bezier(.3,1.1,.5,1)",
      }}
    >
      <path d={BLOB} fill={`url(#${id}-g)`} stroke={dark} strokeWidth="1.5" />
      <path d={MARK} fill={dark} fillOpacity=".55" transform="translate(40 38) scale(1.05)" />
      <path d={MARK} fill={light} fillOpacity=".3" transform="translate(39.3 37.3) scale(1.05)" />
      <rect x="61" y="56" width="4.6" height="4.6" fill={dark} fillOpacity=".55" />
    </g>
  );
  return (
    <svg width={size} height={size} viewBox="-4 -4 108 108" aria-hidden="true" style={{ display: "block", overflow: "visible" }}>
      <defs>
        <radialGradient id={`${id}-g`} cx=".36" cy=".3" r=".8">
          <stop offset="0" stopColor={light} />
          <stop offset=".6" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </radialGradient>
        <clipPath id={`${id}-l`}>
          <path d="M-10 -10H57L46 30L58 54L44 78L52 110H-10Z" />
        </clipPath>
        <clipPath id={`${id}-r`}>
          <path d="M110 -10H57L46 30L58 54L44 78L52 110H110Z" />
        </clipPath>
      </defs>
      {half("l")}
      {half("r")}
    </svg>
  );
}

const STICKER_PATH: Record<StickerKey, { d: string; c: string } | "logo"> = {
  heart: { d: "M12 20.5C5 15.5 2.5 12 2.5 8.5A5 5 0 0 1 12 6.5 5 5 0 0 1 21.5 8.5C21.5 12 19 15.5 12 20.5Z", c: "#e0453f" },
  star: { d: "M12 2.4 L14.94 7.96 L21.13 9.03 L16.76 13.55 L17.64 19.77 L12 17 L6.36 19.77 L7.24 13.55 L2.87 9.03 L9.06 7.96 Z", c: "#ffb400" },
  bolt: { d: "M13.5 2L4.5 13.5H11L9.5 22 19.5 10H13Z", c: "#2e6fe0" },
  moon: { d: "M20 14.5A8.5 8.5 0 1 1 10 3.5 7 7 0 0 0 20 14.5Z", c: "#7a6bb0" },
  leaf: { d: "M12 21C12 14 6 12 3 6 10 5 13 9 13.5 12 15 8 18 6 21.5 6.5 21 12 17 15 12.5 15.5L12 21Z", c: "#4f8a3c" },
  h: "logo",
};

/** A sticker, with the white border that makes it a sticker. */
export function LetterSticker({ s, size }: { s: StickerKey; size: number }) {
  const art = STICKER_PATH[s];
  if (art === "logo") {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ display: "block" }}>
        <rect x="1" y="1" width="46" height="46" rx="15" fill="#fff" />
        <rect x="4" y="4" width="40" height="40" rx="12" fill="#0a0a0a" />
        <path d={MARK} fill="#fff" transform="translate(13 12)" />
        <rect x="33.5" y="31.2" width="3.5" height="3.5" fill="#a3e635" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="-2 -2 28 28" aria-hidden="true" style={{ display: "block" }}>
      <path d={art.d} fill="#fff" stroke="#fff" strokeWidth="5" strokeLinejoin="round" />
      <path d={art.d} fill={art.c} stroke={art.c} strokeWidth="1" strokeLinejoin="round" />
    </svg>
  );
}

/** The stamp on a cover: one of the four, or the sender's own picture. */
export function LetterStampArt({ stamp, width, frame }: { stamp: LetterStamp; width: number; frame: string }) {
  const h = Math.round(width * 1.18);
  const inner =
    stamp.src ? (
      // eslint-disable-next-line @next/next/no-img-element -- any avatar or
      // photo host the sender picked; next/image would need every one listed.
      <img src={stamp.src} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
    ) : (
      <span style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", justifyContent: "center", background: "#fbf8f0" }}>
        <LetterSticker s={stamp.kind} size={Math.round(width * 0.62)} />
      </span>
    );
  return (
    <span
      style={{
        display: "block",
        width,
        height: h,
        boxSizing: "border-box",
        border: `${Math.max(2, Math.round(width / 16))}px dotted ${frame}`,
        background: "#fbf8f0",
        padding: Math.max(1, Math.round(width / 22)),
      }}
    >
      {inner}
    </span>
  );
}

/**
 * A photo on the paper.
 *
 * It lives in chat-media, the private bucket a photo sent in this chat goes
 * to, so it is read through a signed link like every other chat picture:
 * the letter's picture is no more reachable than the letter's words.
 */
export function LetterPhoto({ src, size = 122 }: { src: string; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void resolveChatMediaUrl(src).then((signed) => {
      if (alive) setUrl(signed);
    });
    return () => {
      alive = false;
    };
  }, [src]);
  return (
    <span style={{ display: "block", background: "#fff", padding: "7px 7px 22px", boxShadow: "0 4px 10px rgba(0,0,0,.35)" }}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a signed
        // storage link that changes every hour; next/image would cache it.
        <img src={url} alt="" style={{ display: "block", width: size, height: Math.round(size * 0.85), objectFit: "cover" }} />
      ) : (
        <span style={{ display: "block", width: size, height: Math.round(size * 0.85), background: "#e8e2d6" }} />
      )}
    </span>
  );
}

/**
 * The song's disc.
 *
 * Drawn by the reader and the composer, not by the sheet: it is a control,
 * and a letter saved as a picture should not carry a dead record in the
 * corner.
 */
export function LetterDisc({ title, artist, art, size = 64 }: { title: string; artist: string; art?: string; size?: number }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 10, maxWidth: 250 }}>
      <span
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          flex: "none",
          background: art ? `center/cover url(${JSON.stringify(art)})` : "conic-gradient(#3a3a3a,#111,#3a3a3a,#111,#3a3a3a)",
          boxShadow: "0 3px 8px rgba(0,0,0,.4)",
          display: "grid",
          placeItems: "center",
        }}
      >
        <span style={{ width: size * 0.22, height: size * 0.22, borderRadius: "50%", background: "#f7efdf", boxShadow: "0 0 0 2px rgba(0,0,0,.3)" }} />
      </span>
      <span style={{ minWidth: 0, fontFamily: "var(--font-elite), monospace", fontSize: 14, lineHeight: "17px", color: "#4a3a28" }}>
        <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>
        <span style={{ display: "block", opacity: 0.7, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{artist}</span>
      </span>
    </span>
  );
}

/**
 * A letter, drawn at whatever width it is given.
 *
 * `reveal` clips it from the top, which is how a letter rises out of its
 * envelope: the words are there, only not out yet.
 */
export function LetterSheet({
  paper,
  font,
  ink,
  body,
  items = [],
  to,
  from,
  date,
  width,
  rounded = 10,
}: {
  paper: PaperKey;
  font: FontKey;
  ink?: string | null;
  body: string;
  items?: LetterItem[];
  to?: string | null;
  from?: string | null;
  date?: string;
  width: number;
  rounded?: number;
}) {
  const p = paperOf(paper);
  const f = fontOf(font);
  const k = width / SHEET_W;
  return (
    <div
      style={{
        position: "relative",
        width,
        height: Math.round(SHEET_H * k),
        borderRadius: rounded,
        overflow: "hidden",
        flex: "none",
      }}
    >
      <div style={{ position: "absolute", left: 0, top: 0, width: SHEET_W, height: SHEET_H, transform: `scale(${k})`, transformOrigin: "0 0" }}>
        <Image src={`/letters/p_${paper}.svg`} alt="" width={SHEET_W} height={SHEET_H} style={{ position: "absolute", inset: 0 }} unoptimized />
        <div
          style={{
            position: "absolute",
            left: 44,
            right: 44,
            top: p.toY,
            display: "flex",
            justifyContent: "space-between",
            fontFamily: "var(--font-elite), monospace",
            fontSize: 15,
            lineHeight: "18px",
            color: p.soft,
          }}
        >
          <span>{to ? `To @${to}` : ""}</span>
          <span>{date ?? ""}</span>
        </div>
        <div
          style={{
            position: "absolute",
            left: 44,
            top: p.bodyY,
            width: 302,
            fontFamily: f.css,
            fontSize: f.size,
            lineHeight: "36px",
            fontWeight: 600,
            color: ink ?? p.ink,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {body}
        </div>
        <div
          style={{
            position: "absolute",
            left: 44,
            right: 44,
            top: p.fromY,
            textAlign: "right",
            fontFamily: "var(--font-elite), monospace",
            fontSize: 15,
            lineHeight: "18px",
            color: p.soft,
          }}
        >
          {from ? `From @${from}` : ""}
        </div>
        <svg
          width={SHEET_W}
          height={SHEET_H}
          viewBox={`0 0 ${SHEET_W} ${SHEET_H}`}
          fill="none"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
        >
          {items.map((it, i) => (it.k === "ink" ? <path key={i} d={it.d} stroke={it.c} /> : null))}
        </svg>
        {items.map((it, i) =>
          it.k === "sticker" ? (
            <span key={i} style={{ position: "absolute", left: it.x, top: it.y, transform: `rotate(${it.r}deg)` }}>
              <LetterSticker s={it.s} size={58} />
            </span>
          ) : it.k === "photo" ? (
            <span key={i} style={{ position: "absolute", left: it.x, top: it.y, transform: `rotate(${it.r}deg)` }}>
              <LetterPhoto src={it.src} />
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

/** The envelope, with its stamp, the person it is for, and the seal. */
export function LetterCover({
  envelope,
  wax,
  stamp,
  to,
  width,
  broken = false,
  sealId,
}: {
  envelope: PaperKey;
  wax: WaxKey;
  stamp: LetterStamp;
  to?: string | null;
  width: number;
  broken?: boolean;
  sealId: string;
}) {
  const k = width / COVER_W;
  const p = paperOf(envelope);
  const seal = Math.round(width * 0.27);
  return (
    <div style={{ position: "relative", width, height: Math.round(COVER_H * k), flex: "none" }}>
      <Image src={`/letters/e_${envelope}.svg`} alt="" width={COVER_W} height={COVER_H} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} unoptimized />
      <span style={{ position: "absolute", left: stamp.x * k, top: stamp.y * k }}>
        <LetterStampArt stamp={stamp} width={Math.round(width * 0.15)} frame={p.accent} />
      </span>
      {to ? (
        <span
          style={{
            position: "absolute",
            right: width * 0.05,
            bottom: width * 0.05,
            fontFamily: "var(--font-caveat), cursive",
            fontSize: Math.max(13, Math.round(width * 0.08)),
            fontWeight: 700,
            lineHeight: 1,
            color: p.ink,
          }}
        >
          @{to}
        </span>
      ) : null}
      <span style={{ position: "absolute", left: (width - seal) / 2, top: Math.round(COVER_H * k * 0.46) - seal / 2 }}>
        <WaxSeal wax={wax} size={seal} broken={broken} id={sealId} />
      </span>
    </div>
  );
}
