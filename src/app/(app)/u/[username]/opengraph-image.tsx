import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { shareProfile, type ShareProfile } from "@/lib/profile-share";

/**
 * The picture a shared profile link unfurls into — on WhatsApp, iMessage, X,
 * Discord, anywhere that reads og:image. It is the profile card, landscape:
 * the photo down the left, fading into the dark the way it does in the app,
 * and who they are down the right, with a Follow to act on.
 *
 * It replaces the bare avatar the link used to carry, which most apps drew as
 * a small square beside the title and said nothing about the person.
 */
export const alt = "Profile on Hypefy";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const BG = "#0a0a0a";
const ACCENT = "#a3e635";
const PHOTO_W = 520;

// Spelled out in full so the build sees which files are read and ships them
// with the server; a path assembled at runtime would leave them behind.
const fonts = () =>
  Promise.all([
    readFile(join(process.cwd(), "src/assets/fonts/PlusJakartaSans-ExtraBold.ttf")),
    readFile(join(process.cwd(), "src/assets/fonts/PlusJakartaSans-Medium.ttf")),
  ]);

/** Cut to a length the layout holds, on a word where there is one. */
function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

function compact(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const [profile, [extraBold, medium]] = await Promise.all([shareProfile(username), fonts()]);

  return new ImageResponse(profile ? <Card p={profile} /> : <Fallback />, {
    ...size,
    fonts: [
      { name: "Jakarta", data: extraBold, weight: 800, style: "normal" },
      { name: "Jakarta", data: medium, weight: 500, style: "normal" },
    ],
  });
}

function Card({ p }: { p: ShareProfile }) {
  const name = clip(p.name, 26);
  return (
    <div style={{ display: "flex", width: "100%", height: "100%", background: BG, fontFamily: "Jakarta", color: "#fff" }}>
      {/* The photo, full height, fading into the page on its right and foot. */}
      <div style={{ display: "flex", position: "relative", width: PHOTO_W, height: "100%" }}>
        {p.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.photo} alt="" width={PHOTO_W} height={630} style={{ objectFit: "cover", width: PHOTO_W, height: 630 }} />
        ) : (
          <div
            style={{
              display: "flex",
              width: "100%",
              height: "100%",
              alignItems: "center",
              justifyContent: "center",
              background: `linear-gradient(140deg, hsl(${p.hue} 75% 52%), hsl(${(p.hue + 50) % 360} 70% 38%))`,
              fontSize: 260,
              fontWeight: 800,
            }}
          >
            {p.name.trim()[0]?.toUpperCase() ?? "?"}
          </div>
        )}
        <div
          style={{
            position: "absolute",
            // The renderer has no inset shorthand; spelled out.
            top: 0,
            left: 0,
            width: PHOTO_W,
            height: 630,
            display: "flex",
            background: `linear-gradient(90deg, rgba(10,10,10,0) 58%, ${BG} 100%)`,
          }}
        />
        <div
          style={{
            position: "absolute",
            // The renderer has no inset shorthand; spelled out.
            top: 0,
            left: 0,
            width: PHOTO_W,
            height: 630,
            display: "flex",
            background: `linear-gradient(180deg, rgba(10,10,10,0) 72%, rgba(10,10,10,0.7) 100%)`,
          }}
        />
      </div>

      {/* Who they are. */}
      <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "56px 64px 56px 36px" }}>
        <div style={{ display: "flex", fontSize: 30, fontWeight: 800, letterSpacing: -0.5 }}>
          Hypefy<span style={{ color: ACCENT }}>.</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <span style={{ fontSize: name.length > 16 ? 62 : 76, fontWeight: 800, letterSpacing: -2, lineHeight: 1.05 }}>{name}</span>
            {p.verified && <Seal />}
          </div>
          <span style={{ marginTop: 8, fontSize: 30, fontWeight: 500, color: "#8f8f8f" }}>@{p.username}</span>
          {p.bio && (
            <span style={{ marginTop: 24, fontSize: 30, fontWeight: 500, lineHeight: 1.35, color: "#c9c9c9" }}>
              {clip(p.bio, 110)}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", marginTop: 40 }}>
          <Stat icon={<PeopleIcon />} value={compact(p.followers)} label={p.followers === 1 ? "follower" : "followers"} />
          {p.posts !== null && <Stat icon={<GridIcon />} value={compact(p.posts)} label={p.posts === 1 ? "post" : "posts"} />}
          <div
            style={{
              display: "flex",
              marginLeft: "auto",
              alignItems: "center",
              height: 64,
              padding: "0 34px",
              borderRadius: 999,
              flexShrink: 0,
              whiteSpace: "nowrap",
              background: ACCENT,
              color: "#0f1405",
              fontSize: 28,
              fontWeight: 800,
            }}
          >
            Follow +
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", marginRight: 36, fontSize: 28 }}>
      {icon}
      <span style={{ marginLeft: 10, fontWeight: 800 }}>{value}</span>
      <span style={{ marginLeft: 8, fontWeight: 500, color: "#8f8f8f" }}>{label}</span>
    </div>
  );
}

/**
 * Hypefy's Verified Spark badge — the same single even-odd path as
 * VerifiedStar, so the spark is a hole and the card shows through it.
 *
 * The badge used to be drawn here as a CSS box with a gradient background,
 * because a rounded square can be. A flower cannot, so it is SVG now; the
 * card renderer draws an inline SVG's gradient and even-odd fill itself
 * (checked by rendering this card with next/og on 1 Dec 2026).
 */
function Seal() {
  return (
    <svg width="54" height="54" viewBox="0 0 24 24" style={{ marginLeft: 12, flexShrink: 0 }}>
      <defs>
        <linearGradient id="seal-lit" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6AA4FF" />
          <stop offset="1" stopColor="#1B48CC" />
        </linearGradient>
      </defs>
      <path
        d="M12 1C12.54 1 13.12 1.53 13.61 1.85C14.1 2.16 14.44 2.74 14.95 2.91C15.46 3.07 16.08 2.81 16.67 2.84C17.25 2.87 18.03 2.79 18.47 3.1C18.9 3.42 19.06 4.18 19.27 4.73C19.48 5.28 19.42 5.95 19.73 6.38C20.05 6.81 20.71 6.96 21.16 7.33C21.61 7.7 22.3 8.09 22.46 8.6C22.63 9.11 22.3 9.83 22.15 10.39C22 10.96 21.56 11.46 21.56 12C21.56 12.54 22 13.04 22.15 13.61C22.3 14.17 22.63 14.89 22.46 15.4C22.3 15.91 21.61 16.3 21.16 16.67C20.71 17.04 20.05 17.19 19.73 17.62C19.42 18.05 19.48 18.72 19.27 19.27C19.06 19.82 18.9 20.58 18.47 20.9C18.03 21.21 17.25 21.13 16.67 21.16C16.08 21.19 15.46 20.93 14.95 21.09C14.44 21.26 14.1 21.84 13.61 22.15C13.12 22.47 12.54 23 12 23C11.46 23 10.88 22.47 10.39 22.15C9.9 21.84 9.56 21.26 9.05 21.09C8.54 20.93 7.92 21.19 7.33 21.16C6.75 21.13 5.97 21.21 5.53 20.9C5.1 20.58 4.94 19.82 4.73 19.27C4.52 18.72 4.58 18.05 4.27 17.62C3.95 17.19 3.29 17.04 2.84 16.67C2.39 16.3 1.7 15.91 1.54 15.4C1.37 14.89 1.7 14.17 1.85 13.61C2 13.04 2.44 12.54 2.44 12C2.44 11.46 2 10.96 1.85 10.39C1.7 9.83 1.37 9.11 1.54 8.6C1.7 8.09 2.39 7.7 2.84 7.33C3.29 6.96 3.95 6.81 4.27 6.38C4.58 5.95 4.52 5.28 4.73 4.73C4.94 4.18 5.1 3.42 5.53 3.1C5.97 2.79 6.75 2.87 7.33 2.84C7.92 2.81 8.54 3.07 9.05 2.91C9.56 2.74 9.9 2.16 10.39 1.85C10.88 1.53 11.46 1 12 1Z M11.57 5.48A0.45 0.45 0 0 1 12.43 5.48L13.72 10.28L18.52 11.57A0.45 0.45 0 0 1 18.52 12.43L13.72 13.72L12.43 18.52A0.45 0.45 0 0 1 11.57 18.52L10.28 13.72L5.48 12.43A0.45 0.45 0 0 1 5.48 11.57L10.28 10.28Z"
        fill="url(#seal-lit)"
        fillRule="evenodd"
      />
    </svg>
  );
}

function PeopleIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#8f8f8f" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#8f8f8f" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

/** A username that does not exist still unfurls into something, not a broken image. */
function Fallback() {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        alignItems: "center",
        justifyContent: "center",
        background: BG,
        fontFamily: "Jakarta",
        color: "#fff",
      }}
    >
      <div style={{ display: "flex", fontSize: 96, fontWeight: 800, letterSpacing: -2 }}>
        Hypefy<span style={{ color: ACCENT }}>.</span>
      </div>
      <span style={{ marginTop: 16, fontSize: 36, fontWeight: 500, color: "#9b9b9b" }}>Where your personality lives.</span>
    </div>
  );
}
