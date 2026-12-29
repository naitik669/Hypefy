"use client";

import Link from "next/link";
import { VerifiedStar } from "@/components/ui/VerifiedStar";
import { usePlanPurchase } from "@/components/billing/usePlanPurchase";
import { WallBuy, WallClose, WallLinks, WallManage, WallNote } from "@/components/billing/WallParts";
import { useFeature } from "@/lib/use-feature";
import { useWideShots } from "@/lib/wide-shots";
import { formatInr, PLANS } from "@/lib/billing/plans";
import { BADGE_HONESTY, BADGE_PITCH, wallTerms } from "@hypefy/core/billing/wall";

/**
 * The badge's payment wall, "See through it" (Naitik's pick, 29 Dec 2026):
 * one giant Verified Spark badge with the sun behind it. The spark is a hole
 * cut in the flower, so what you see through it is the photo itself.
 *
 * With a mouse and room it is a card, the photo beside the words. That is a
 * difference the screen forces: the Expo app has no desktop shape.
 */
export function BadgeWall({ configured, hasBadge }: { configured: boolean; hasBadge: boolean }) {
  const native = useFeature("purchase").state === "unavailable";
  const wide = useWideShots();
  const { busy, start } = usePlanPurchase();

  const buy = hasBadge ? (
    <WallManage title="You have the badge" />
  ) : native ? (
    <WallNote>The badge isn’t available in the app yet.</WallNote>
  ) : !configured ? (
    <div data-not-open>
      <WallNote>The badge opens soon. There is nothing to pay for yet.</WallNote>
    </div>
  ) : (
    <>
      <WallBuy
        terms={wallTerms(formatInr(PLANS.verified.pricePaise), null)}
        label="Get the badge"
        busy={busy === "verified"}
        onBuy={() => start("verified")}
      />
      <Link href="/premium" className="mt-1.5 flex min-h-11 items-center justify-center text-[15px] font-bold">
        Premium has the badge too, for {formatInr(PLANS.premium.pricePaise)} a month
      </Link>
    </>
  );

  const words = (
    <div className="flex flex-col gap-3">
      <h1 className={`font-extrabold leading-[1.06] tracking-tight ${wide ? "text-[40px]" : "text-[34px]"}`}>
        Get the Verified Spark
      </h1>
      <p className="text-base leading-normal text-[#b4b4b4] [text-wrap:pretty]">
        {BADGE_PITCH} {BADGE_HONESTY}
      </p>
    </div>
  );

  if (wide) {
    return (
      <div className="mx-auto flex min-h-dvh w-full app-column items-center justify-center px-8 py-10">
        <span hidden data-desktop-wide="" />
        <div className="relative grid min-h-[600px] w-full max-w-[940px] grid-cols-2 overflow-hidden rounded-[28px] bg-surface">
          <SunThroughSpark className="h-full" />
          <div className="flex flex-col justify-between gap-6 px-10 pb-5 pt-[76px]">
            {words}
            <div>
              {buy}
              <WallLinks />
            </div>
          </div>
          <div className="absolute right-4 top-4"><WallClose className="bg-[#2a2a2a]" /></div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative mx-auto flex min-h-[calc(100dvh-var(--nav-space))] w-full app-column flex-col">
      <SunThroughSpark className="h-[clamp(230px,calc(100dvh-404px),440px)] shrink-0" />
      <div className="absolute left-5 top-[calc(0.75rem+var(--sat))]"><WallClose className="bg-background/70" /></div>
      <div className="px-6 pt-6">{words}</div>
      <div className="min-h-4 flex-1" />
      <div className="px-5">
        {buy}
        <WallLinks />
      </div>
    </div>
  );
}

/**
 * The photo is placed by its sun, 28.3% across and 48.7% down the picture, so
 * the light lands in the spark whatever shape the box is: `left` puts the sun
 * on the box's centre line, and the photo is lifted by the sun's own height.
 * 180% wide is the least that still covers the box's left edge from there.
 */
function SunThroughSpark({ className }: { className: string }) {
  return (
    <div className={`relative overflow-hidden bg-background ${className}`} data-spark-hero>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/onboarding/jay-post.jpg"
        alt=""
        className="absolute max-w-none"
        style={{ width: "180%", left: "calc(50% - 180% * 0.283)", top: "51%", transform: "translateY(-48.7%)" }}
      />
      <div className="absolute left-1/2 top-[51%] aspect-square h-[66%] max-h-[320px] -translate-x-1/2 -translate-y-1/2">
        <VerifiedStar className="h-full w-full" />
      </div>
    </div>
  );
}
