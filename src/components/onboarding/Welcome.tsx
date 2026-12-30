import Link from "next/link";
import { PRIMARY, QUIET, TEXT_LINK, Wordmark } from "@/components/auth/flow/FlowScreen";
import { PhotoWall } from "@/components/auth/flow/PhotoWall";
import { LookCard } from "@/components/onboarding/LookCard";
import { GoogleGlyph } from "@/components/ui/GoogleGlyph";

/**
 * The first screen on a phone: who we are and the ways in. It replaced five
 * swiped slides and a sixth screen that asked for the sign-up (23 Dec 2026).
 * A desktop shows DesktopLanding instead.
 */
export function Welcome() {
  return (
    <main className="relative mx-auto flex min-h-dvh w-full app-column flex-col overflow-hidden bg-background">
      <PhotoWall scale={1.1} className="-left-[50px] -top-[70px] w-[calc(100%+100px)] opacity-45" />
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_bottom,#0a0a0a1a,#0a0a0a26_30%,#0a0a0a_64%)]" />
      <div className="flex flex-1 pt-[var(--sat)]"><LookCard /></div>
      <div className="relative flex flex-col gap-3 px-6 pb-[calc(1.25rem+var(--sab))]">
        <Wordmark className="text-xl" />
        <h1 className="text-[50px] font-extrabold leading-[1.1] tracking-[-0.03em]">
          Show up
          <br />
          as you.
        </h1>
        <p className="text-[15px] leading-normal text-[#b4b4b4]">
          Posts, short videos and a profile that looks like nobody else&apos;s.
        </p>
        <p className="mb-1 flex min-h-11 flex-wrap items-center gap-x-1.5 text-[15px] font-semibold text-foreground">
          Invite only for now. No code?
          <a href="https://hypefy.chat" className="flex h-11 items-center underline underline-offset-4">Join the waitlist</a>
        </p>
        <Link href="/signup" className={PRIMARY}>Create your account</Link>
        {/* Google needs the birthday and the terms first, and those are asked
            in sign-up, so this goes there rather than straight to Google. */}
        <Link href="/signup?via=google" className={QUIET}>
          <GoogleGlyph className="h-[18px] w-[18px]" />
          Continue with Google
        </Link>
        <Link href="/signin" className={`-mt-1 ${TEXT_LINK} text-[#b4b4b4]`}>
          <span>Have an account? <span className="font-bold text-foreground">Sign in</span></span>
        </Link>
      </div>
    </main>
  );
}
