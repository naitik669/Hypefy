import type { Metadata } from "next";
import { cache } from "react";
import { headers } from "next/headers";
import Link from "next/link";
import { attemptAllowed } from "@/lib/api-guard";
import { BoardingPass } from "@/components/growth/BoardingPass";
import { inviteHeadline, invitePreview, type InvitePreview } from "@/lib/invite-preview";

/** Views of invite pages from one address, per window. */
const VIEW_TRIES = 60;
const VIEW_WINDOW_SECONDS = 15 * 60;

/**
 * What a friend opens (0236): the pass, who sent it, and Join. It is also
 * what a chat app reads for the link preview, signed out, which is why /i/
 * is open past the invite wall and the picture is opengraph-image.tsx here.
 *
 * This page says whose a code is, so it is limited per address like the
 * Join route: guessing codes here is as slow as guessing them there.
 */
const lookup = cache(async (raw: string): Promise<InvitePreview | null> => {
  const req = new Request("https://app.hypefy.chat/i", { headers: await headers() });
  if (!(await attemptAllowed(req, "invite-view", VIEW_TRIES, VIEW_WINDOW_SECONDS))) return null;
  return invitePreview(raw);
});

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  const p = await lookup(code);
  const title = inviteHeadline(p);
  const description = p?.open
    ? "Tap to join Hypefy, where your profile is yours to dress."
    : "Hypefy is invite only for now.";
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, siteName: "Hypefy" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await lookup(code);

  return (
    <div className="relative min-h-dvh w-full bg-background">
      <div className="relative z-10 flex min-h-dvh w-full flex-col items-center px-5 py-12">
        <div className="my-auto w-full max-w-[360px]">
          <span className="text-[15px] font-extrabold tracking-tight text-foreground/60">
            Hypefy<span className="text-accent">.</span>
          </span>
          <h1 className="mb-6 mt-5 text-[26px] font-extrabold leading-tight tracking-tight">
            {inviteHeadline(p)}
          </h1>

          {p?.open ? (
            <>
              <BoardingPass
                code={p.code}
                kind={p.kind}
                name={p.name}
                username={p.username}
                avatarUrl={p.avatarUrl}
                hue={p.hue}
                left={p.left}
                max={p.max}
              />
              {/* A plain link, not next/link: /join is a route that sets
                  cookies and redirects, so it needs a full request. */}
              <a
                href={`/i/${encodeURIComponent(p.code)}/join`}
                className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-white text-sm font-bold text-black active:scale-[0.99]"
              >
                Join Hypefy
              </a>
              <p className="mt-3 text-center text-xs text-muted">
                Where your profile is yours to dress.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-muted">
                This invite has been used up or no longer works. Ask whoever sent it for a new one, or enter a code.
              </p>
              <Link
                href="/gate"
                className="mt-5 flex h-12 w-full items-center justify-center rounded-xl border border-white/15 text-sm font-semibold"
              >
                Enter a code
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
