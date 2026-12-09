import Link from "next/link";

/**
 * The signed-out front door on a desktop (design L1, picked 9 Dec, canvas
 * "Round 5"): the headline and the two ways in on the left, three
 * dressed-up profiles fanned out on the right.
 *
 * A platform-forced difference under the parity rule. The phone's intro is a
 * swiped carousel sized for a phone; at 1440px it sat in a 680px column with
 * a 300px phone mock-up in it, the first thing a new visitor on a laptop
 * saw. The phone keeps the carousel (IntroCarousel); this replaces it from
 * the lg breakpoint, chosen in CSS (onboarding/page.tsx) so the server never
 * has to guess the width. The Expo app has no signed-out web page, so it has
 * nothing to match.
 *
 * The profiles are drawn, not fetched: nothing on this page waits on the
 * database, and nobody's real profile is put on a marketing page.
 */

type Look = { name: string; cover: string; ring: string; plate: string; tiles: string[] };

const LOOKS: Look[] = [
  {
    name: "@mira.makes",
    cover: "linear-gradient(200deg,#0f766e,#22d3ee 45%,#1e3a8a)",
    ring: "#22d3ee",
    plate: "linear-gradient(90deg,#22d3ee,#a78bfa)",
    tiles: ["#155e75", "#0e7490", "#1e40af", "#0f766e", "#3730a3", "#0891b2"],
  },
  {
    name: "@kabir",
    cover: "linear-gradient(160deg,#3b2f63,#7c3aed 40%,#db2777 75%,#f59e0b)",
    ring: "#a3e635",
    plate: "linear-gradient(90deg,#a3e635,#22d3ee)",
    tiles: ["#7c3aed", "#db2777", "#f59e0b", "#6d28d9", "#be185d", "#ea580c"],
  },
  {
    name: "@zoya.wav",
    cover: "linear-gradient(140deg,#365314,#a3e635 55%,#fde047)",
    ring: "#fde047",
    plate: "linear-gradient(90deg,#fde047,#f97316)",
    tiles: ["#4d7c0f", "#a16207", "#65a30d", "#ca8a04", "#3f6212", "#84cc16"],
  },
];

function ProfileCard({ look, className }: { look: Look; className: string }) {
  return (
    <div
      aria-hidden
      className={`absolute w-[220px] overflow-hidden rounded-[34px] border border-border bg-surface shadow-[0_30px_80px_rgba(0,0,0,0.6)] ${className}`}
    >
      <div className="h-[118px]" style={{ background: look.cover }} />
      <div className="-mt-[34px] flex justify-center">
        <span
          className="h-[68px] w-[68px] rounded-[22px]"
          style={{ background: look.cover, boxShadow: `0 0 0 4px ${look.ring}, 0 0 0 7px var(--color-surface)` }}
        />
      </div>
      <p className="mt-2.5 text-center text-sm font-extrabold">{look.name}</p>
      <div className="mx-auto mt-2 h-[18px] w-3/5 rounded-full" style={{ background: look.plate }} />
      <div className="grid grid-cols-3 gap-[3px] p-3">
        {look.tiles.map((c, i) => (
          <span key={i} className="aspect-square rounded-md" style={{ background: c }} />
        ))}
      </div>
    </div>
  );
}

export function DesktopLanding() {
  return (
    <div data-desktop-landing className="relative min-h-dvh w-full overflow-hidden bg-background">
      <header className="mx-auto flex max-w-[1280px] items-center justify-between px-14 pt-7">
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

      <main className="mx-auto grid max-w-[1280px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-10 px-14 pb-16 pt-[max(48px,calc(50dvh-330px))]">
        <section>
          <h1 className="text-[64px] font-extrabold leading-[1.02] tracking-[-0.02em]">
            Where your
            <br />
            personality <span className="text-accent">lives.</span>
          </h1>
          <p className="mb-8 mt-6 max-w-[520px] text-[17px] leading-relaxed text-muted">
            Frames, nameplates, themes and a profile that looks like you. Post, share Shots and Shows, and hype what hits.
          </p>
          <div className="flex gap-3">
            <Link href="/signup" className="flex h-[52px] items-center rounded-2xl bg-accent px-[26px] text-[15px] font-extrabold text-accent-ink">
              Create your profile
            </Link>
            <Link href="/signin" className="flex h-[52px] items-center rounded-2xl bg-elevated px-[26px] text-[15px] font-extrabold">
              Sign in
            </Link>
          </div>
          {/* The same way out that isn't a form as on the phone's intro. */}
          <Link href="/explore" className="mt-6 inline-block text-sm font-medium text-muted hover:text-foreground">
            Or <span className="font-semibold text-foreground">look around first</span>
          </Link>
        </section>

        <div className="relative h-[540px]">
          <ProfileCard look={LOOKS[0]} className="left-[4%] top-[60px] -rotate-[9deg]" />
          <ProfileCard look={LOOKS[2]} className="right-[4%] top-[60px] rotate-[9deg]" />
          <ProfileCard look={LOOKS[1]} className="left-1/2 top-0 z-10 -translate-x-1/2 scale-[1.12] origin-top" />
        </div>
      </main>
    </div>
  );
}
