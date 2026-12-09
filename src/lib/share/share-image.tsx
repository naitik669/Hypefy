import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { photoData } from "@/lib/profile-share";
import type { ShareAuthor, ShareCard } from "./share-card";

/**
 * Draws a ShareCard as the 1200 × 630 picture a chat app shows. Design A,
 * "Photo first" (see ./share-card). One drawing for posts, Shots, Shows and
 * Showcases, so the four stay one family.
 */
export const SHARE_SIZE = { width: 1200, height: 630 };

/**
 * Kept at Vercel's edge for an hour, then served stale while one redraw runs
 * behind it, so a link pasted into a big group costs one draw and one
 * storage read an hour rather than one per member. Spelled out because a
 * route with [id] in it is drawn on demand and, left alone, not kept at all.
 * An hour is also the longest a post made private keeps unfurling.
 */
export const SHARE_CACHE = "public, max-age=0, s-maxage=3600, stale-while-revalidate=600";

const BG = "#0a0a0a";
const SURF = "#141414";
const ACCENT = "#a3e635";
const BAND_H = 132;

// Spelled out in full so the build ships them with the server.
const fonts = () =>
  Promise.all([
    readFile(join(process.cwd(), "src/assets/fonts/PlusJakartaSans-ExtraBold.ttf")),
    readFile(join(process.cwd(), "src/assets/fonts/PlusJakartaSans-Medium.ttf")),
  ]);

/** Cut on a word where there is one. */
export function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

type Drawn = { card: ShareCard | null; pictures: (string | null)[]; avatar: string | null };

export async function shareImage(card: ShareCard | null): Promise<ImageResponse> {
  const urls =
    card?.kind === "board" ? card.pictures : card?.kind === "photo" || card?.kind === "shot" ? [card.picture] : [];
  const [[extraBold, medium], avatar, ...pictures] = await Promise.all([
    fonts(),
    card ? photoData(card.author.avatarUrl) : Promise.resolve(null),
    ...urls.map((u) => photoData(u)),
  ]);
  return new ImageResponse(<Card card={card} pictures={pictures} avatar={avatar} />, {
    ...SHARE_SIZE,
    headers: { "Cache-Control": SHARE_CACHE },
    fonts: [
      { name: "Jakarta", data: extraBold, weight: 800, style: "normal" },
      { name: "Jakarta", data: medium, weight: 500, style: "normal" },
    ],
  });
}

function Wordmark({ size }: { size: number }) {
  return (
    <div style={{ display: "flex", fontSize: size, fontWeight: 800, letterSpacing: -0.5, color: "#fff" }}>
      Hypefy<span style={{ color: ACCENT }}>.</span>
    </div>
  );
}

/** Their photo in a lime ring, or their initial on their colour. */
function Face({ a, photo, size }: { a: ShareAuthor; photo: string | null; size: number }) {
  return (
    <div style={{ display: "flex", padding: 4, borderRadius: size, background: ACCENT, flexShrink: 0 }}>
      <div style={{ display: "flex", padding: 4, borderRadius: size, background: BG }}>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" width={size} height={size} style={{ width: size, height: size, borderRadius: size, objectFit: "cover" }} />
        ) : (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: size,
              height: size,
              borderRadius: size,
              fontSize: size * 0.48,
              fontWeight: 800,
              color: "#fff",
              background: `linear-gradient(140deg, hsl(${a.hue} 75% 52%), hsl(${(a.hue + 50) % 360} 70% 38%))`,
            }}
          >
            {a.name.trim()[0]?.toUpperCase() ?? "?"}
          </div>
        )}
      </div>
    </div>
  );
}

/** The band across the foot: face, name, a line, the wordmark. */
function Band({ a, avatar, line, solid }: { a: ShareAuthor; avatar: string | null; line: string; solid?: boolean }) {
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        bottom: 0,
        width: SHARE_SIZE.width,
        height: BAND_H,
        display: "flex",
        alignItems: "center",
        padding: "0 44px",
        background: solid ? SURF : "rgba(10,10,10,0.8)",
      }}
    >
      <Face a={a} photo={avatar} size={64} />
      <div style={{ display: "flex", flexDirection: "column", marginLeft: 22, flex: 1 }}>
        <span style={{ fontSize: 34, fontWeight: 800, color: "#fff", lineHeight: 1.15 }}>{clip(a.name, 28)}</span>
        <span style={{ fontSize: 24, fontWeight: 500, color: "#a3a3a3", marginTop: 4 }}>{clip(line, 48)}</span>
      </div>
      <Wordmark size={42} />
    </div>
  );
}

function Full({ src }: { src: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={SHARE_SIZE.width}
      height={SHARE_SIZE.height}
      style={{ position: "absolute", top: 0, left: 0, width: SHARE_SIZE.width, height: SHARE_SIZE.height, objectFit: "cover" }}
    />
  );
}

function Card({ card, pictures, avatar }: Drawn) {
  const frame = { display: "flex", position: "relative" as const, width: "100%", height: "100%", background: BG, fontFamily: "Jakarta", color: "#fff" };

  // Not found, private, removed, expired: the plain card, saying nothing.
  if (!card) {
    return (
      <div style={{ ...frame, flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <Wordmark size={120} />
        <span style={{ marginTop: 18, fontSize: 34, fontWeight: 500, color: "#a3a3a3" }}>Where your personality lives.</span>
      </div>
    );
  }

  const a = card.author;

  if (card.kind === "photo" && pictures[0]) {
    return (
      <div style={frame}>
        <Full src={pictures[0]} />
        <Band a={a} avatar={avatar} line={card.line} />
      </div>
    );
  }

  if (card.kind === "shot" || card.kind === "photo") {
    // An upright cover on a blurred, darkened copy of itself, so a chat
    // app's landscape crop still shows the whole clip cover.
    const src = pictures[0];
    // Sized to sit wholly above the band: 24 + 450 leaves 24 clear of it.
    const H = SHARE_SIZE.height - BAND_H - 48;
    const W = Math.round((H * 9) / 16);
    return (
      <div style={frame}>
        {src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt=""
            width={SHARE_SIZE.width}
            height={SHARE_SIZE.height}
            style={{ position: "absolute", top: 0, left: 0, width: SHARE_SIZE.width, height: SHARE_SIZE.height, objectFit: "cover", filter: "blur(36px)", opacity: 0.5 }}
          />
        )}
        <div
          style={{
            position: "absolute",
            top: 24,
            left: (SHARE_SIZE.width - W) / 2,
            width: W,
            height: H,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 32,
            overflow: "hidden",
            background: SURF,
          }}
        >
          {src && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="" width={W} height={H} style={{ position: "absolute", top: 0, left: 0, width: W, height: H, objectFit: "cover" }} />
          )}
          <svg width="96" height="96" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="12" fill="rgba(0,0,0,0.45)" />
            <path d="M10 7.5l6.5 4.5-6.5 4.5z" fill="#fff" />
          </svg>
        </div>
        <Band a={a} avatar={avatar} line={card.kind === "photo" ? card.line : `@${a.username}'s Shot`} />
      </div>
    );
  }

  if (card.kind === "words") {
    const text = clip(card.text, 140);
    return (
      <div style={{ ...frame, background: SURF }}>
        <div style={{ display: "flex", padding: "64px 72px 0", width: "100%", height: SHARE_SIZE.height - BAND_H }}>
          <span style={{ fontSize: text.length > 80 ? 52 : 66, fontWeight: 800, letterSpacing: -1.5, lineHeight: 1.18 }}>
            {`“${text}”`}
          </span>
        </div>
        <Band a={a} avatar={avatar} line={`@${a.username}`} solid />
      </div>
    );
  }

  // A Showcase board: up to four covers as a strip.
  const shown = pictures.filter((p): p is string => !!p);
  const TW = 240;
  const TH = 400;
  return (
    <div style={{ ...frame, background: SURF }}>
      <div style={{ display: "flex", position: "absolute", top: 40, left: 0, width: SHARE_SIZE.width, justifyContent: "center" }}>
        {(shown.length ? shown : [null]).map((src, i) => (
          <div key={i} style={{ display: "flex", width: TW, height: TH, marginLeft: i ? 20 : 0, borderRadius: 28, overflow: "hidden", background: "#1f1f1f" }}>
            {src && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={src} alt="" width={TW} height={TH} style={{ width: TW, height: TH, objectFit: "cover" }} />
            )}
          </div>
        ))}
      </div>
      <Band
        a={a}
        avatar={avatar}
        line={`${clip(card.title, 26)} · ${card.count} ${card.count === 1 ? "item" : "items"}`}
        solid
      />
    </div>
  );
}
