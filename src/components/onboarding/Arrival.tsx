"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { LAND_AT, RING, STAR, STARS } from "@hypefy/core/arrival-landing";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import { nameWidth } from "@hypefy/core/name-width";
import { ARRIVAL_MS, arrivalTiles, SIGNUP_STEPS } from "@hypefy/core/signup-flow";
import { QUIET, Wordmark } from "@/components/auth/flow/FlowScreen";
import { shareProfile } from "@/components/growth/InviteButton";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { Photo } from "@/components/onboarding/LandingMocks";
import "./arrival.css";

export type Arriving = {
  name: string;
  username: string;
  avatarUrl: string | null;
  hue: number;
  bannerUrl: string | null;
  bio: string | null;
};

type Tile = [src: string, top: number, height: number, dx: number, dy: number, pos?: string];
/** The three columns a phone shows. The middle one leaves the gap their card lands in. No cats: his call, 23 Dec. */
const COLUMNS: Tile[][] = [
  [["jay-post.jpg", -34, 184, -14, -8], ["ada-pfp.webp", 160, 214, -16, 0], ["disc5.webp", 384, 190, -14, 10]],
  [["nia-post.jpg", -54, 150, 0, -14], ["disc7.webp", 356, 200, 0, 16]],
  [["disc9.webp", -90, 182, 14, -10], ["post-sample.jpg", 102, 204, 16, 0], ["leo-post.jpg", 316, 210, 14, 10]],
];
/** More of the same either side, for a screen wider than a phone. */
const WIDER: Tile[] = [["maya.webp", -70, 214, 0, 0, "50% 25%"], ["disc3.webp", 154, 184, 0, 0], ["disc4.jpg", 348, 214, 0, 0]];
const columns: [left: number, tiles: Tile[]][] = [
  [-447, COLUMNS[0]],
  [-259, WIDER],
  ...COLUMNS.map((c, i): [number, Tile[]] => [-71 + i * 188, c]),
  [493, WIDER],
  [681, COLUMNS[2]],
];

/**
 * The arrival ("Arrival 2", picked 29 Dec 2026): their name fills the screen,
 * shrinks to a card, turns over into their profile and lands on the wall. The
 * six step lines then join into the button. A tap goes to the end, and so
 * does a browser set to reduce motion (arrival.css).
 */
export function Arrival({ me, followed }: { me: Arriving; followed: number }) {
  const router = useRouter();
  const [playing, setPlaying] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setPlaying(false), ARRIVAL_MS);
    return () => clearTimeout(id);
  }, []);

  const letters = [...`@${me.username}`];
  const photo = avatarFullUrl(me.avatarUrl);
  const wash = `linear-gradient(145deg, hsl(${me.hue} 45% 46%), hsl(${(me.hue + 36) % 360} 45% 34%))`;

  return (
    <main
      className={`arrival ${playing ? "" : "arrival-still"}`}
      style={{ "--wide": nameWidth(letters.join("")).toFixed(2) } as React.CSSProperties}
      // The buttons are there before they can be seen, so a tap while it
      // plays only skips to the end.
      onClickCapture={(e) => {
        if (!playing) return;
        e.preventDefault();
        e.stopPropagation();
        setPlaying(false);
      }}
    >
      <div className="arrival-stage">
        <div className="arrival-scene">
          <div className="arrival-wall">
            <div aria-hidden>
              {columns.map(([left, tiles], c) =>
                tiles.map(([src, top, height, dx, dy, pos], i) => (
                  <div
                    key={`${c}-${i}`}
                    className="arrival-tile"
                    style={{ left, top, height, animationDelay: `${3.28 + ((c + i) % 4) * 0.05}s`, "--dx": `${dx}px`, "--dy": `${dy}px` } as React.CSSProperties}
                  >
                    <Photo src={src} pos={pos ?? "50% 25%"} eager />
                  </div>
                )),
              )}
            </div>
            {/* The landing, behind their card: rings, then hype stars. */}
            <div aria-hidden className="arrival-impact">
              {Array.from({ length: RING.count }, (_, i) => (
                <span key={i} className="arrival-ring" style={{ animationDelay: `${(LAND_AT + i * RING.lagMs) / 1000}s` }} />
              ))}
              {STARS.map(({ x, y, size, turn, lagMs }) => (
                <HypeIcon
                  key={`${x},${y}`}
                  size={size}
                  fill="currentColor"
                  className="arrival-star text-hype"
                  style={{ margin: -size / 2, animationDelay: `${(LAND_AT + STAR.waitMs + lagMs) / 1000}s`, "--x": `${x}px`, "--y": `${y}px`, "--turn": `${turn}deg` } as React.CSSProperties}
                />
              ))}
            </div>
            <div data-arrival-card className="arrival-card">
              <div className="h-[104px]" style={{ background: wash }}>
                {me.bannerUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={me.bannerUrl} alt="" className="h-full w-full object-cover" />
                )}
              </div>
              <div className="relative -mt-[37px] px-3.5">
                <div className="flex h-[74px] w-[74px] items-center justify-center overflow-hidden rounded-[23px] border-4 border-[#202020] text-[28px] font-extrabold" style={{ background: wash }}>
                  {photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photo} alt="" className="h-full w-full object-cover" />
                  ) : (
                    me.name.trim()[0]?.toUpperCase()
                  )}
                </div>
                <p className="mt-[7px] truncate text-[21px] font-extrabold leading-[25px] tracking-[-0.03em]">{me.name}</p>
                <p className="truncate text-sm font-semibold text-[#cfcfcf]">@{me.username}</p>
                {me.bio && <p className="mt-1 line-clamp-2 text-[13px] leading-[17px] text-[#cfcfcf]">{me.bio}</p>}
              </div>
            </div>
          </div>
        </div>
        <div aria-hidden className="arrival-fade" />
      </div>

      <div className="arrival-low">
        <h1 className="arrival-up whitespace-nowrap text-[min(52px,12.4vw)] font-extrabold leading-[54px] tracking-[-0.04em]" style={{ animationDelay: "3.4s" }}>There you are.</h1>
        <p className="arrival-up mb-[18px] mt-1.5 text-base leading-[23px] text-[#d6d6d6] [overflow-wrap:anywhere]" style={{ animationDelay: "3.54s" }}>
          <span className="font-bold text-foreground">@{me.username}</span> has a spot on Hypefy now.
        </p>
        <ul className="flex gap-2">
          {arrivalTiles(followed).map((words, i) => (
            <li key={words} className="arrival-pop flex min-w-0 flex-1 flex-col items-center gap-2 rounded-[18px] bg-[#1a1a1a] px-1.5 py-3 text-center text-sm font-bold leading-[18px]" style={{ animationDelay: `${3.85 + i * 0.35}s` }}>
              <span aria-hidden className="flex h-[26px] w-[26px] items-center justify-center rounded-[9px] bg-accent text-accent-ink">
                <Check size={15} strokeWidth={3.6} />
              </span>
              {words}
            </li>
          ))}
        </ul>
        <div className="relative mt-3.5 flex h-[54px] items-center">
          <div aria-hidden className="arrival-bar">
            {SIGNUP_STEPS.map((step, i) => (
              <span key={step} className="flex-1 bg-[#2c2c2c]">
                <span className="arrival-seg" style={{ animationDelay: `${3.9 + i * 0.2}s` }} />
              </span>
            ))}
          </div>
          <button
            type="button"
            disabled={leaving}
            onClick={() => {
              setLeaving(true);
              router.replace("/home");
            }}
            className="arrival-up absolute inset-0 flex items-center justify-center rounded-2xl text-base font-bold text-accent-ink"
            style={{ animationDelay: "5.4s" }}
          >
            {leaving ? <Loader2 size={18} className="animate-spin" aria-label="Opening Home" /> : "Go to Home"}
          </button>
        </div>
        <div className="arrival-up pt-3" style={{ animationDelay: "5.7s" }}>
          <button type="button" className={QUIET} onClick={async () => setCopied((await shareProfile(me.username)) === "copied")}>
            {copied ? "Link copied" : "Share my profile"}
          </button>
        </div>
      </div>

      <div className="arrival-mark"><Wordmark className="text-2xl" /></div>
      <div aria-hidden className="arrival-slab" />
      <div aria-hidden className="arrival-name">
        {letters.map((letter, i) => (
          <span key={i} style={{ animationDelay: `${0.12 + (i * 0.6) / letters.length}s` }}>{letter}</span>
        ))}
        <i />
      </div>
    </main>
  );
}
