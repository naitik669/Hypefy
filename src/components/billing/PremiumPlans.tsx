"use client";

import { useState } from "react";
import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";
import { AvatarFrame } from "@/components/ui/AvatarFrame";
import { withGlowRoom } from "@/components/ui/DisplayName";
import { Nameplate, NameplateRow } from "@/components/ui/Nameplate";
import { VerifiedStar } from "@/components/ui/VerifiedStar";
import { ChatThemeDecor } from "@/components/messages/ChatThemeDecor";
import { ProfileBanner } from "@/components/profile/ProfileBanner";
import { usePlanPurchase } from "@/components/billing/usePlanPurchase";
import { WALL_LINK, WallBuy, WallClose, WallLinks, WallManage, WallNote } from "@/components/billing/WallParts";
import { findFont, findGlow, nameStyle } from "@/lib/cosmetics";
import { findBubbleStyle } from "@/lib/bubble-styles";
import { bubbleCss } from "@/lib/chat-themes";
import { findNameplate } from "@/lib/nameplates";
import { useFeature } from "@/lib/use-feature";
import { useWideShots } from "@/lib/wide-shots";
import { formatInr, PLANS, TRIAL_DAYS } from "@/lib/billing/plans";
import {
  PREMIUM_ALSO,
  premiumCta,
  WALL_FRAME,
  WALL_START,
  WALL_STYLES,
  WALL_TABS,
  wallTerms,
  type WallLook,
  type WallTab,
} from "@hypefy/core/billing/wall";

export type WallMe = {
  name: string;
  username: string | null;
  avatarUrl: string | null;
  hue: number;
  bannerUrl: string | null;
  isPremium: boolean;
};

/**
 * The Premium payment wall, "Try it on" (Naitik's pick, 29 Dec 2026): your
 * own profile at the top, restyled as you tap through what Premium gives
 * you. Nothing is saved; it is a mirror, not the style editor.
 *
 * Inside the old Android app nothing can be bought (Play only allows its own
 * billing for digital items), so it says so where the button would be.
 *
 * With a mouse and room it is two columns, your profile beside the choices.
 * That is a difference the screen forces: the Expo app has no desktop shape.
 */
export function PremiumPlans({
  configured,
  trialEligible,
  hasPremium,
  hasVerified,
  me,
}: {
  configured: boolean;
  trialEligible: boolean;
  hasPremium: boolean;
  hasVerified: boolean;
  me: WallMe;
}) {
  // The purchase rule, not a platform check: the registry answers for every
  // client at once.
  const native = useFeature("purchase").state === "unavailable";
  const wide = useWideShots();
  const { busy, start } = usePlanPurchase();
  const [tab, setTab] = useState<WallTab>("font");
  const [look, setLook] = useState<WallLook>(WALL_START);

  const trialDays = trialEligible ? TRIAL_DAYS : null;
  const canBuy = !hasPremium && !native && configured;

  const stage = <Stage me={me} look={look} wide={wide} />;
  const choices = (
    <>
      <div className="flex gap-1.5 rounded-[14px] bg-surface p-1">
        {WALL_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`h-11 flex-auto rounded-[11px] px-2 text-sm font-bold transition-colors ${
              tab === t.id ? "bg-[#333333] text-foreground" : "text-[#a0a0a0]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className={`grid gap-2 ${tab === "plate" ? "grid-cols-2" : "grid-cols-3"}`}>
        {WALL_STYLES[tab].map((id) => (
          <Choice
            key={id}
            tab={tab}
            id={id}
            name={me.name}
            on={look[tab] === id}
            onPick={() => setLook((l) => ({ ...l, [tab]: id }))}
          />
        ))}
      </div>
    </>
  );

  const buy = hasPremium ? (
    <WallManage title="You’re Premium" />
  ) : native ? (
    <WallNote>Premium isn’t available in the app yet.</WallNote>
  ) : !configured ? (
    // No way to pay on this deployment. Said here, in place of a button
    // that looked live and answered "coming soon" when tapped.
    <div data-not-open>
      <WallNote>Premium opens soon. There is nothing to pay for yet.</WallNote>
    </div>
  ) : (
    <WallBuy
      terms={wallTerms(formatInr(PLANS.premium.pricePaise), trialDays)}
      label={premiumCta(trialDays)}
      busy={busy === "premium"}
      onBuy={() => start("premium")}
    />
  );

  const links = (
    <WallLinks>
      {canBuy && !hasVerified && (
        <Link href="/premium/badge" className={WALL_LINK}>Just the badge</Link>
      )}
    </WallLinks>
  );

  if (wide) {
    return (
      <div className="relative mx-auto flex min-h-dvh w-full app-column items-center justify-center px-8 py-10">
        <span hidden data-desktop-wide="" />
        <div className="absolute right-6 top-6"><WallClose /></div>
        <div className="grid w-full max-w-[1000px] grid-cols-2 items-center gap-14">
          <div className="min-w-0">{stage}</div>
          <div className="flex min-w-0 flex-col gap-5">
            <h1 className="text-[44px] font-extrabold leading-[1.05] tracking-tight">Try Premium on</h1>
            <p className="text-base leading-normal text-[#b4b4b4] [text-wrap:pretty]">
              Pick a look and see it on your own profile. Premium also gives you {PREMIUM_ALSO}.
            </p>
            {choices}
            <div>
              {buy}
              {links}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-var(--nav-space))] w-full app-column flex-col px-5 pt-[calc(0.75rem+var(--sat))]">
      <div className="flex items-center gap-3">
        <WallClose />
        <h1 className="text-2xl font-extrabold tracking-tight">Try Premium on</h1>
      </div>
      <div className="mt-2.5 flex flex-col gap-3">
        {stage}
        {choices}
        <p className="text-sm leading-snug text-[#b4b4b4] [text-wrap:pretty]">Also yours: {PREMIUM_ALSO}.</p>
      </div>
      <div className="min-h-2 flex-1" />
      {/* Held above the nav bar: with a browser's own bars on screen the
          whole wall is taller than the phone, and the price and the button
          are the two things that must never be the part you cannot see. */}
      <div className="sticky bottom-[var(--nav-edge)] z-10 -mx-5 bg-background px-5 pb-1 pt-3">{buy}</div>
      {links}
    </div>
  );
}

/** Your profile, your row in someone's Messages, and one message from you. */
function Stage({ me, look, wide }: { me: WallMe; look: WallLook; wide: boolean }) {
  const bubble = findBubbleStyle(look.bubble);
  const css = bubble ? bubbleCss(bubble.bubble) : null;
  return (
    <section aria-label="Your profile with Premium" className="overflow-hidden rounded-[20px] bg-surface">
      {/* A slice of the banner on a phone, so the choices under this card are
          on screen when the wall opens: tapping them is the whole idea. */}
      <div className={wide ? "" : "flex h-[72px] flex-col justify-center overflow-hidden"}>
        <ProfileBanner bannerUrl={me.bannerUrl} isPremium={me.isPremium} className="shrink-0" />
      </div>
      <div className={`flex flex-col px-4 ${wide ? "gap-3.5 pb-4" : "gap-2.5 pb-3"}`}>
        {/* Positioned, or the banner (which is) paints over the name's glow. */}
        <div className="relative -mt-6 flex items-end gap-5">
          <AvatarFrame id={WALL_FRAME} size={78}>
            <Avatar name={me.name} hue={me.hue} size={78} src={me.avatarUrl ?? undefined} className="rounded-[24px]" />
          </AvatarFrame>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[25px] font-bold leading-tight">
              <span
                data-wall-name
                className="min-w-0 truncate"
                style={withGlowRoom(nameStyle({ name_font: look.font, name_glow: look.glow, is_premium: true }))}
              >
                {me.name}
              </span>
              <VerifiedStar className="relative h-5 w-5 shrink-0" />
            </p>
            {me.username && <p className="truncate text-sm text-[#a0a0a0]">@{me.username}</p>}
          </div>
        </div>
        <NameplateRow id={look.plate} name={me.name} avatarUrl={me.avatarUrl} hue={me.hue} />
        <span
          data-wall-bubble
          className={`relative mt-1 self-end rounded-2xl rounded-br-md px-3.5 py-2 text-[15px] font-semibold ${css?.className ?? ""}`}
          style={css?.style}
        >
          {bubble?.decor && <ChatThemeDecor decor={bubble.decor} mine />}
          see you at eight
        </span>
      </div>
    </section>
  );
}

function Choice({
  tab,
  id,
  name,
  on,
  onPick,
}: {
  tab: WallTab;
  id: string;
  name: string;
  on: boolean;
  onPick: () => void;
}) {
  const label =
    tab === "font" ? findFont(id)?.label
    : tab === "glow" ? findGlow(id)?.label
    : tab === "plate" ? findNameplate(id)?.label
    : findBubbleStyle(id)?.label;
  const bubble = tab === "bubble" ? findBubbleStyle(id) : null;
  const css = bubble ? bubbleCss(bubble.bubble) : null;
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      onClick={onPick}
      className="relative flex h-[60px] min-w-0 items-center justify-center overflow-hidden rounded-[14px] bg-surface px-2 transition active:scale-[0.98]"
    >
      {/* Room above and below: a clipped line cuts the loops off Script. */}
      {tab === "font" && (
        <span className="max-w-full truncate px-1.5 py-2 text-lg" style={nameStyle({ name_font: id, is_premium: true })}>
          {name.split(" ")[0] || "You"}
        </span>
      )}
      {tab === "glow" && (
        <span className="text-lg font-extrabold" style={nameStyle({ name_glow: id, is_premium: true })}>{label}</span>
      )}
      {tab === "plate" && (
        <>
          <Nameplate id={id} className="inset-0" />
          <span className="relative w-full truncate pl-1.5 text-left text-sm font-bold">{label}</span>
        </>
      )}
      {css && (
        <span
          className={`max-w-full truncate rounded-2xl rounded-br-md px-3 py-1.5 text-[13px] font-semibold ${css.className}`}
          style={css.style}
        >
          {label}
        </span>
      )}
      {/* Over the art, so a nameplate does not paint across its own ring. */}
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-0 rounded-[14px] border-2 ${on ? "border-foreground" : "border-border"}`}
      />
    </button>
  );
}
