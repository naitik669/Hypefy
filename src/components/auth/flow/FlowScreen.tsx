import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { SIGNUP_STEPS, stepNumber, type SignupStep } from "@hypefy/core/signup-flow";
import { PhotoWall } from "./PhotoWall";

/**
 * The frame every sign-up and sign-in screen is drawn in.
 *
 * On a phone: one column, the button at the foot of the screen. From lg: a
 * picture on the left and the form on the right. That split is a
 * platform-forced difference under the parity rule, since a phone has no
 * room for it, and it is chosen in CSS so the server never guesses a width.
 *
 * The column scrolls as one block rather than being pinned to the screen: a
 * phone's keyboard shrinks the screen, and a pinned layout is clipped by it.
 */
export function FlowScreen({
  step,
  onBack,
  backHref,
  top,
  side,
  children,
  footer,
  pinned,
}: {
  /** Which of the six sign-up steps this is. Sign-in has no bar. */
  step?: SignupStep;
  onBack?: () => void;
  backHref?: string;
  /** A picture behind the top of the phone's screen. */
  top?: React.ReactNode;
  /** The desktop's left panel. Left out, it is the photo wall. */
  side?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Keep the footer on the screen when the page above it is long. Not for a page with a keyboard. */
  pinned?: boolean;
}) {
  return (
    <div className="flex min-h-dvh w-full bg-background text-foreground">
      <div data-flow-side className="sticky top-0 hidden h-dvh min-w-0 flex-1 overflow-hidden lg:block">
        {side ?? <SideWall />}
        <Wordmark className="absolute left-9 top-8 text-2xl [[data-flow-side]:has([data-picture=paper])_&]:text-[#1a1a1a]" />
      </div>
      <div className="relative mx-auto flex min-h-dvh w-full app-column flex-col overflow-x-clip lg:mx-0 lg:w-[460px] lg:shrink-0 lg:justify-center lg:px-7">
        {top && <div className="absolute inset-x-0 top-0 lg:hidden">{top}</div>}
        {/* The cookie card sits at the top of a phone, so a screen with words
            there starts below it until it is answered. A picture does not. */}
        <div
          className={`relative flex items-center gap-3.5 pl-4 pr-5 pt-[calc(0.875rem+var(--sat))] ${
            top ? "" : "max-lg:[body:has([data-consent-card])_&]:pt-[calc(10.25rem+var(--sat))]"
          }`}
        >
          <Back onBack={onBack} href={backHref} />
          {step && <StepBar step={step} />}
        </div>
        <div className="relative flex flex-1 flex-col gap-4 px-6 pt-5 lg:flex-none">{children}</div>
        {footer && <div className={`flex flex-col gap-1.5 px-6 pb-[calc(1.25rem+var(--sab))] pt-5 ${pinned ? "sticky bottom-0 z-10 bg-background" : "relative"}`}>{footer}</div>}
      </div>
    </div>
  );
}

const BACK = "flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-[#141414b3] text-foreground";

function Back({ onBack, href }: { onBack?: () => void; href?: string }) {
  if (onBack) {
    return (
      <button type="button" aria-label="Back" onClick={onBack} className={BACK}>
        <ChevronLeft size={22} />
      </button>
    );
  }
  // Holds its height when there is nowhere to go back to.
  if (!href) return <span className="h-11" />;
  return (
    <Link aria-label="Back" href={href} className={BACK}>
      <ChevronLeft size={22} />
    </Link>
  );
}

function StepBar({ step }: { step: SignupStep }) {
  const at = stepNumber(step);
  return (
    <div role="img" aria-label={`Step ${at} of ${SIGNUP_STEPS.length}`} className="flex flex-1 gap-[5px]">
      {SIGNUP_STEPS.map((s, i) => (
        <span key={s} className={`h-1 flex-1 rounded-full ${i < at ? "bg-white" : "bg-white/30"}`} />
      ))}
    </div>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-extrabold tracking-tight ${className}`}>
      Hypefy<span className="text-accent">.</span>
    </span>
  );
}

/** The desktop's left panel: the wall, and the name being claimed across its foot. */
export function SideWall({ name }: { name?: string }) {
  return (
    <>
      <PhotoWall scale={2.4} className="-left-[60px] -top-[160px] w-[max(1100px,115%)]" />
      <div aria-hidden className="absolute inset-0 bg-[#0a0a0a4d]" />
      {name && (
        <div aria-hidden className="absolute inset-x-9 bottom-9 truncate text-[96px] font-extrabold leading-[1.3] tracking-[-0.05em] text-accent">
          @{name}
        </div>
      )}
    </>
  );
}

export function Title({ children }: { children: React.ReactNode }) {
  return <h1 className="text-[32px] font-extrabold leading-[1.1] tracking-[-0.03em] lg:text-[40px]">{children}</h1>;
}

const BUTTON = "flex h-[54px] w-full shrink-0 items-center justify-center gap-2.5 rounded-2xl text-base font-bold transition active:scale-[0.99]";
/** The one way forward. Grey while something is missing. */
export const PRIMARY = `${BUTTON} bg-accent text-accent-ink disabled:bg-[#2a2a2a] disabled:text-[#a6a6a6]`;
export const PLAIN = `${BUTTON} bg-white text-[#0a0a0a] disabled:opacity-60`;
export const QUIET = `${BUTTON} bg-[#1e1e1e] text-foreground disabled:opacity-60`;
/** A line of text you can tap, a finger tall. */
export const TEXT_LINK = "flex h-11 items-center justify-center text-sm font-semibold";

/**
 * Phone | Username. Phone numbers cannot be used until codes can be sent, and
 * the tab says so rather than failing.
 */
export function WayTabs({ way, onChange, other }: { way: "phone" | "name"; onChange: (way: "phone" | "name") => void; other: string }) {
  const tab = (on: boolean) => `flex h-[46px] items-center justify-center gap-2 rounded-[13px] text-[15px] font-bold transition-colors ${on ? "bg-white text-[#0a0a0a]" : "text-foreground"}`;
  return (
    <div className="flex gap-1 rounded-[17px] bg-[#1a1a1a] p-1">
      <button type="button" aria-pressed={way === "phone"} onClick={() => onChange("phone")} className={`flex-1 ${tab(way === "phone")}`}>
        Phone
        <span className={`rounded-[7px] px-[7px] py-[3px] text-xs font-bold ${way === "phone" ? "bg-[#e4e4e4]" : "bg-[#333]"}`}>Soon</span>
      </button>
      <button type="button" aria-pressed={way === "name"} onClick={() => onChange("name")} className={`flex-[1.25] ${tab(way === "name")}`}>
        {other}
      </button>
    </div>
  );
}

export function PhoneSoon({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <p className="text-[13px] font-semibold text-[#b4b4b4]">Phone number</p>
        <div className="flex h-16 items-center gap-3 rounded-[18px] border-2 border-dashed border-[#3a3a3a] px-4 text-base font-semibold text-[#a0a0a0]">
          <span>+91</span>
          <span className="h-[22px] w-px bg-[#3a3a3a]" />
          <span>Not open yet</span>
        </div>
      </div>
      <div className="flex flex-col gap-1 rounded-[20px] bg-[#161616] p-4">
        <p className="text-base font-bold">Phone numbers are coming soon</p>
        <p className="text-sm leading-normal text-[#b4b4b4]">{children}</p>
      </div>
    </>
  );
}
