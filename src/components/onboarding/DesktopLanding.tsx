import Link from "next/link";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { LandingCompare } from "@/components/onboarding/LandingCompare";
import {
  ADA,
  ChatMock,
  Face,
  MAYA,
  NAP,
  Photo,
  ProfileMock,
  RECORDS,
  ShotMock,
  ShowMock,
  Sticker,
} from "@/components/onboarding/LandingMocks";

/**
 * The signed-out front door on a desktop (design V6, picked 16 Dec, canvas
 * "Round 11"; it replaced L1). A hero with a moving wall of real posts and
 * the two ways in, then six sections down the page: a profile that looks like
 * you, the same profile plain and dressed, a Shot beside a Show, a Shot as
 * hypes land, a chat, and a photo becoming a sticker; then the ways in again.
 *
 * A platform-forced difference under the parity rule. The phone opens on
 * Welcome, one screen sized for a phone; this replaces it from the lg breakpoint,
 * chosen in CSS (onboarding/page.tsx) so the server never has to guess the
 * width. The Expo app has no signed-out web page, so it has nothing to match.
 *
 * Everything is drawn from the photos the phone's intro already ships, so
 * nothing here waits on the database. There is no "look around first": the
 * app sits behind an invite code, so there is nothing to look around yet.
 */

type Tile = { src: string; h: number; pos?: string; label?: React.ReactNode };

const playing = (t: string) => (
  <>
    <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M6 4l14 8-14 8z" /></svg>
    {t}
  </>
);
const hyped = (t: string) => (
  <>
    <HypeIcon size={11} fill="currentColor" className="text-accent" />
    {t}
  </>
);

/** Three columns, each drifting up or down; each list is drawn twice so the loop has no seam. */
export const WALL: { dir: "up" | "down"; seconds: number; tiles: Tile[] }[] = [
  {
    dir: "up",
    seconds: 38,
    tiles: [
      { src: "ada-post.webp", h: 300, label: hyped("1.2k hypes") },
      { src: "disc6.webp", h: 220, pos: "50% 35%", label: playing("Shot") },
      { src: "nia-post.jpg", h: 280 },
      { src: "disc9.webp", h: 240, pos: "50% 32%", label: "@zoya.wav" },
    ],
  },
  {
    dir: "down",
    seconds: 44,
    tiles: [
      { src: "jay-post.jpg", h: 250 },
      { src: "disc1.webp", h: 320, label: playing("Shot · 0:14") },
      { src: "leo-post.jpg", h: 260, label: hyped("860") },
      { src: "ada-pfp.webp", h: 220 },
    ],
  },
  {
    dir: "up",
    seconds: 34,
    tiles: [
      { src: "disc3.webp", h: 280, label: "Show · 2h left" },
      { src: "post-sample.jpg", h: 230 },
      { src: "disc5.webp", h: 300, label: playing("Shot") },
      { src: "jay-pfp.webp", h: 240 },
    ],
  },
];

function Wall() {
  return (
    <div aria-hidden data-landing-wall className="absolute -top-20 left-[max(600px,46%)] flex w-[760px] -rotate-[7deg] gap-[22px]">
      {WALL.map((col, c) => (
        <div key={c} className="w-[210px] shrink-0">
          <div className={col.dir === "up" ? "landing-up" : "landing-down"} style={{ animationDuration: `${col.seconds}s` }}>
            {[0, 1].map((copy) =>
              col.tiles.map((t) => (
                <div key={`${copy}-${t.src}`} className="relative mb-3.5 overflow-hidden rounded-[20px]" style={{ height: t.h }}>
                  <Photo src={t.src} pos={t.pos} eager={copy === 0} />
                  {t.label && (
                    <span className="absolute bottom-2.5 left-2.5 flex items-center gap-1 rounded-lg bg-[#0a0a0acc] px-2 py-1 text-[11px] font-extrabold">
                      {t.label}
                    </span>
                  )}
                </div>
              )),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function WaysIn({ onLime = false }: { onLime?: boolean }) {
  return onLime ? (
    <div className="flex gap-3">
      <Link href="/signup" className="flex h-[52px] items-center rounded-2xl bg-[#0a0a0a] px-[26px] text-[15px] font-extrabold text-[#fafafa]">
        Create your profile
      </Link>
      <Link href="/signin" className="flex h-[52px] items-center rounded-2xl bg-[#0a0a0a22] px-[26px] text-[15px] font-extrabold text-[#0a0a0a]">
        Sign in
      </Link>
    </div>
  ) : (
    <div className="flex w-[400px] flex-col gap-2.5 rounded-[22px] border border-border bg-[#111] p-5 shadow-[0_30px_80px_rgba(0,0,0,0.55)]">
      <Link href="/signup" className="flex h-12 items-center justify-center rounded-[14px] bg-accent text-[15px] font-extrabold text-accent-ink">
        Create your profile
      </Link>
      <Link href="/signin" className="flex h-12 items-center justify-center rounded-[14px] bg-[#1f1f1f] text-[15px] font-extrabold">
        Sign in
      </Link>
    </div>
  );
}

function Words({ kicker, title, children }: { kicker: string; title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="max-w-[440px]">
      <p className="text-[13px] font-extrabold tracking-[0.14em] text-accent">{kicker}</p>
      <h2 className="mt-3.5 text-[46px] font-extrabold leading-[1.05] tracking-[-0.035em]">{title}</h2>
      <p className="mt-4 text-[17px] leading-relaxed text-muted">{children}</p>
    </div>
  );
}

/** One section: words on one side, the drawing on the other. */
function Section({ flip = false, words, art }: { flip?: boolean; words: React.ReactNode; art: React.ReactNode }) {
  return (
    <section data-landing-section className="mx-auto grid max-w-[1180px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-12 px-14 py-24">
      <div className={flip ? "order-2" : ""}>{words}</div>
      <div aria-hidden className={`relative flex justify-center ${flip ? "order-1" : ""}`}>
        {/* Drawn for 1280 and up; below xl the column is ~430px, so the drawing shrinks to fit it. */}
        <div className="scale-[0.76] xl:scale-100">{art}</div>
      </div>
    </section>
  );
}

const SHOW_RING = [
  { src: "ada-pfp.webp", ring: "#f472b6", pos: "50% 22%", name: "ada" },
  { src: "jay-pfp.webp", ring: "#a3e635", pos: "50% 16%", name: "jay" },
  { src: "disc9.webp", ring: "#22d3ee", pos: "50% 32%", name: "zoya" },
  { src: "disc6.webp", ring: "#fde047", pos: "50% 35%", name: "mira" },
  { src: "maya.webp", ring: "#3f3f46", pos: "50% 18%", name: "maya" },
];

const COMMENTS = [
  { src: "ada-pfp.webp", pos: "50% 22%", name: "ada", when: "2m", text: "that Lana record though" },
  { src: "disc9.webp", pos: "50% 32%", name: "zoya", when: "5m", text: "this song with this clip" },
  { src: "maya.webp", pos: "50% 18%", name: "maya", when: "9m", text: "where is this shop" },
  { src: "jay-pfp.webp", pos: "50% 16%", name: "jay", when: "12m", text: "going this weekend" },
];

export function DesktopLanding() {
  return (
    <div data-desktop-landing className="relative w-full overflow-x-clip bg-background">
      <div className="relative h-[max(680px,min(100dvh,860px))] overflow-hidden">
        <Wall />
        {/* The wall leans, so near the top its tiles reach further left than
            the fade begins. The fade therefore starts at the page's edge:
            solid behind the words, then 260px to clear. A fade with nothing
            left of it showed a black band across those tiles (16 Dec). */}
        <div
          aria-hidden
          data-landing-fade
          className="pointer-events-none absolute inset-y-0 left-0 w-[calc(max(480px,40%)+260px)] bg-[linear-gradient(to_right,var(--color-background)_calc(100%-260px),transparent)]"
        />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[90px] bg-gradient-to-b from-background to-transparent" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-background to-transparent" />

        <header className="relative z-10 mx-auto flex max-w-[1280px] items-center justify-between px-14 pt-7">
          <span className="text-[22px] font-extrabold tracking-tight">
            Hypefy<span className="text-accent">.</span>
          </span>
          <nav className="flex gap-2.5">
            <Link href="/signin" className="flex h-10 items-center rounded-xl bg-elevated px-[18px] text-[13px] font-extrabold">
              Sign in
            </Link>
            <Link href="/signup" className="flex h-10 items-center rounded-xl bg-accent px-[18px] text-[13px] font-extrabold text-accent-ink">
              Get started
            </Link>
          </nav>
        </header>

        <main className="relative z-10 mx-auto max-w-[1280px] px-14 pt-[max(48px,calc(50dvh-300px))]">
          <h1 className="text-[58px] font-extrabold leading-[1.02] tracking-[-0.035em]">
            Where your
            <br />
            personality
            <br />
            <span className="text-accent">lives.</span>
          </h1>
          <p className="mb-7 mt-5 max-w-[420px] text-[17px] leading-relaxed text-muted">
            Profiles you can dress up, Shots, Shows that vanish, and hype for what hits.
          </p>
          <WaysIn />
        </main>
      </div>

      <Section
        words={
          <Words kicker="DRESS IT" title={<>A profile that<br />looks like you.</>}>
            Frames, nameplates, decorations and themes. Mix them, change them, and your profile wears it everywhere you go.
          </Words>
        }
        art={
          <div className="relative h-[720px] w-[520px]">
            <div className="absolute right-0 top-[110px] rotate-[7deg]"><ProfileMock look={ADA} width={300} /></div>
            <div className="absolute left-0 top-0 -rotate-3"><ProfileMock look={MAYA} width={380} /></div>
          </div>
        }
      />

      <Section
        words={
          <Words kicker="TRY IT" title={<>Same person.<br />Now it&apos;s you.</>}>
            Move across it: on the left a plain profile, on the right the same one with a frame, a nameplate, a banner and a theme.
          </Words>
        }
        art={<LandingCompare />}
      />

      <Section
        flip
        words={
          <>
            <Words kicker="POST IT" title={<>Shots, Shows<br />and posts.</>}>
              Clips with a song and a hype button, Shows that vanish after a day, and photos that stay. The best Shows go on your Showcase.
            </Words>
            <div aria-hidden className="mt-8 flex gap-3.5">
              {SHOW_RING.map((f) => (
                <span key={f.name} className="text-center text-[11.5px] font-bold text-muted">
                  <Face src={f.src} pos={f.pos} size={58} ring={f.ring} gap="#0a0a0a" />
                  <span className="mt-2 block">{f.name}</span>
                </span>
              ))}
            </div>
          </>
        }
        art={
          <div className="relative h-[620px] w-[520px]">
            <div className="absolute left-[220px] top-[80px] rotate-[5deg]"><ShowMock width={240} /></div>
            <div className="absolute left-0 top-0 -rotate-[4deg]"><ShotMock shot={NAP} width={300} /></div>
          </div>
        }
      />

      <Section
        words={
          <Words kicker="HYPE IT" title={<>Post it.<br />Watch it hit.</>}>
            Every hype and comment lands while you watch. Shows vanish after a day unless you keep them.
          </Words>
        }
        art={
          <div className="relative h-[560px] w-[560px]">
            <div className="absolute left-0 top-0"><ShotMock shot={RECORDS} width={300} /></div>
            {[0, 0.7, 1.4, 2.1].map((delay, i) => (
              <span key={i} className="landing-rise absolute top-[420px] text-accent" style={{ left: 240 + (i % 2) * 14 - (i === 2 ? 6 : 0), animationDelay: `${delay}s` }}>
                <HypeIcon size={22} fill="currentColor" />
              </span>
            ))}
            <div className="absolute left-[250px] top-[40px] w-[310px] rounded-[22px] border border-border bg-[#111] p-[18px] shadow-[0_30px_80px_rgba(0,0,0,0.55)]">
              <b className="text-sm">88 comments</b>
              {COMMENTS.map((c) => (
                <div key={c.name} className="mt-3.5 flex items-center gap-2.5">
                  <Face src={c.src} pos={c.pos} size={34} ring="#262626" gap="#111" />
                  <div>
                    <b className="text-[12.5px]">{c.name}</b> <span className="text-[11px] text-muted">{c.when}</span>
                    <p className="mt-0.5 text-[13.5px]">{c.text}</p>
                  </div>
                </div>
              ))}
              <div className="mt-4 flex h-[38px] items-center rounded-xl bg-[#1a1a1a] px-3.5 text-[12.5px] text-muted">Add a comment…</div>
            </div>
          </div>
        }
      />

      <Section
        flip
        words={
          <Words kicker="CHAT" title={<>Talk to your<br />people.</>}>
            Reply in comments, and keep the rest in DMs: Shots shared in a tap, and stickers you cut from your own photos.
          </Words>
        }
        art={<div className="rotate-2"><ChatMock width={460} /></div>}
      />

      <Section
        words={
          <Words kicker="STICKERS" title={<>Make a sticker.<br />Send it.</>}>
            Pick a photo, Hypefy cuts it out, and it&apos;s a sticker in your chat a second later.
          </Words>
        }
        art={
          <div className="flex items-center gap-5">
            <div className="h-[220px] w-[170px] overflow-hidden rounded-3xl"><Photo src="disc6.webp" pos="50% 35%" /></div>
            <span className="text-3xl font-light text-[#52525b]">→</span>
            <Sticker size={150} rotate={-6} />
          </div>
        }
      />

      <div className="mx-auto max-w-[1280px] px-14 pb-24 pt-8">
        <div className="relative h-[300px] overflow-hidden rounded-[40px] bg-accent text-[#0a0a0a]">
          <div className="absolute left-14 top-16">
            <p className="text-[52px] font-extrabold leading-none tracking-[-0.04em]">Your profile<br />is waiting.</p>
            <div className="mt-7"><WaysIn onLime /></div>
          </div>
          <div aria-hidden className="absolute right-[6%] top-0 hidden h-full w-[460px] xl:block">
            {[
              { src: "ada-post.webp", left: 0, top: 60, r: -8 },
              { src: "disc6.webp", left: 150, top: 30, r: 4 },
              { src: "nia-post.jpg", left: 300, top: 70, r: -3 },
            ].map((p) => (
              <div key={p.src} className="absolute h-[200px] w-[150px] overflow-hidden rounded-[22px] shadow-[0_20px_40px_#0005]" style={{ left: p.left, top: p.top, transform: `rotate(${p.r}deg)` }}>
                <Photo src={p.src} pos={p.src === "disc6.webp" ? "50% 35%" : undefined} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
