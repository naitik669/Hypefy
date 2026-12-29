"use client";

import { Avatar } from "@/components/ui/Avatar";
import { AvatarFrame } from "@/components/ui/AvatarFrame";
import { withGlowRoom } from "@/components/ui/DisplayName";
import { NameplateRow } from "@/components/ui/Nameplate";
import { VerifiedStar } from "@/components/ui/VerifiedStar";
import { ChatThemeDecor } from "@/components/messages/ChatThemeDecor";
import { ProfileBanner } from "@/components/profile/ProfileBanner";
import { nameStyle } from "@/lib/cosmetics";
import { findBubbleStyle } from "@/lib/bubble-styles";
import { bubbleCss } from "@/lib/chat-themes";

export type LookMe = {
  name: string;
  username: string | null;
  avatarUrl: string | null;
  hue: number;
  bannerUrl: string | null;
  isPremium: boolean;
};

/** One of each thing you can wear, or nothing in that place. */
export type Look = {
  frame: string | null;
  font: string | null;
  glow: string | null;
  plate: string | null;
  bubble: string | null;
};

/** Your profile, your row in someone's Messages, and one message from you. */
export function LookStage({
  me,
  look,
  wide,
  compact = false,
  label,
  verified,
}: {
  me: LookMe;
  look: Look;
  wide: boolean;
  /** Give up most of the banner on a short phone, for what is below. */
  compact?: boolean;
  /** What the whole picture is, for a screen reader. */
  label: string;
  verified: boolean;
}) {
  const bubble = findBubbleStyle(look.bubble);
  // With no style chosen, the plain bubble every chat starts with.
  const css = bubble ? bubbleCss(bubble.bubble) : null;
  return (
    <section aria-label={label} className="overflow-hidden rounded-[20px] bg-surface">
      {/* A slice of the banner on a phone, so the choices under this card are
          on screen when the wall opens: tapping them is the whole idea. */}
      <div className={wide ? "" : `flex h-[72px] flex-col justify-center overflow-hidden ${compact ? "[@media(max-height:740px)]:h-10" : ""}`}>
        <ProfileBanner bannerUrl={me.bannerUrl} isPremium={me.isPremium} className="shrink-0" />
      </div>
      <div className={`flex flex-col px-4 ${wide ? "gap-3.5 pb-4" : "gap-2.5 pb-3"}`}>
        {/* Positioned, or the banner (which is) paints over the name's glow. */}
        <div className="relative -mt-6 flex items-end gap-5">
          <AvatarFrame id={look.frame} size={78}>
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
              {verified && <VerifiedStar className="relative h-5 w-5 shrink-0" />}
            </p>
            {me.username && <p className="truncate text-sm text-[#a0a0a0]">@{me.username}</p>}
          </div>
        </div>
        <NameplateRow id={look.plate} name={me.name} avatarUrl={me.avatarUrl} hue={me.hue} />
        <span
          data-wall-bubble
          className={`relative mt-1 self-end rounded-2xl rounded-br-md px-3.5 py-2 text-[15px] font-semibold ${css?.className ?? "bg-accent text-accent-ink"}`}
          style={css?.style}
        >
          {bubble?.decor && <ChatThemeDecor decor={bubble.decor} mine />}
          see you at eight
        </span>
      </div>
    </section>
  );
}
