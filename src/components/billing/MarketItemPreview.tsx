"use client";

import { Avatar } from "@/components/ui/Avatar";
import { AvatarFrame } from "@/components/ui/AvatarFrame";
import { ChatThemeDecor } from "@/components/messages/ChatThemeDecor";
import { bubbleCss } from "@/lib/chat-themes";
import { findBubbleStyle } from "@/lib/bubble-styles";
import { findFont, findGlow, nameStyle } from "@/lib/cosmetics";
import { withGlowRoom } from "@/components/ui/DisplayName";
import { Nameplate, NameplateRow } from "@/components/ui/Nameplate";
import type { MarketItem } from "@/lib/marketplace";

export type Me = { name: string; avatarUrl: string | null; hue: number; username?: string | null };

/**
 * The item, shown on you: frames on your own photo, fonts on your own name,
 * bubbles saying something. Fills its box; `large` is the sheet's version.
 *
 * The small one is a tile's picture (his pick "Quiet shelves", 29 Dec): the
 * thing alone, in the middle, as big as the tile allows. The large one puts
 * it back among its neighbours, where it will really be seen.
 */
export function MarketItemPreview({
  item,
  me,
  large = false,
  banner = false,
}: {
  item: MarketItem;
  me: Me;
  large?: boolean;
  /** The featured strip on the desktop front: a nameplate filling it, big. */
  banner?: boolean;
}) {
  switch (item.category) {
    case "frame": {
      const size = large ? 120 : 84;
      return (
        <Stage glow="radial-gradient(60% 60% at 50% 45%, rgba(255,255,255,0.07), transparent 70%)">
          <AvatarFrame id={item.id} size={size}>
            <Avatar name={me.name} hue={me.hue} size={size} src={me.avatarUrl ?? undefined} />
          </AvatarFrame>
        </Stage>
      );
    }
    case "bubble": {
      const b = findBubbleStyle(item.id);
      if (!b) return <Stage />;
      const mine = (
        <span
          className={`relative rounded-2xl rounded-br-md px-3.5 py-2 text-[15px] font-medium ${bubbleCss(b.bubble).className}`}
          style={bubbleCss(b.bubble).style}
        >
          {b.decor && <ChatThemeDecor decor={b.decor} mine />}
          being iconic
        </span>
      );
      if (!large) return <Stage>{mine}</Stage>;
      return (
        <Stage>
          <span className="flex w-full flex-col gap-4 px-8">
            <span className="self-start rounded-2xl rounded-bl-md bg-elevated px-3.5 py-2 text-[15px] text-foreground/80">wyd</span>
            <span className="flex justify-end">{mine}</span>
          </span>
        </Stage>
      );
    }
    case "name": {
      const font = findFont(item.id);
      const glow = findGlow(item.id);
      const style = withGlowRoom(nameStyle({ name_font: font?.id ?? null, name_glow: glow?.id ?? null, is_premium: true }));
      const first = me.name.split(" ")[0] || "You";
      return (
        <Stage>
          <span className={`max-w-full truncate px-3 py-3 font-bold ${large ? "text-4xl" : "text-[28px]"}`} style={style}>
            {first}
          </span>
        </Stage>
      );
    }
    case "nameplate":
      if (banner) {
        return (
          <span className="relative flex h-full w-full items-center gap-5 overflow-hidden bg-elevated px-6">
            <Nameplate id={item.id} className="inset-0" />
            <Avatar name={me.name} hue={me.hue} size={64} src={me.avatarUrl ?? undefined} className="relative" />
            <span className="relative min-w-0">
              <span className="block truncate text-xl font-bold">{me.name}</span>
              <span className="block text-[15px] text-foreground/70">sent a photo</span>
            </span>
          </span>
        );
      }
      if (!large) {
        return (
          <Stage>
            <span className="relative flex w-full items-center gap-2.5 overflow-hidden bg-white/[0.04] px-3 py-4">
              <Nameplate id={item.id} className="inset-0" />
              <Avatar name={me.name} hue={me.hue} size={36} src={me.avatarUrl ?? undefined} className="relative" />
              <span className="relative min-w-0 truncate text-sm font-bold">{me.name.split(" ")[0] || "You"}</span>
            </span>
          </Stage>
        );
      }
      return (
        <Stage>
          <span className="flex w-full flex-col gap-2 px-6">
            <Neighbour />
            <NameplateRow id={item.id} name={me.name} avatarUrl={me.avatarUrl} hue={me.hue} />
            <Neighbour />
          </span>
        </Stage>
      );
  }
}

/** Somebody else's row, either side of yours: a shape, not a person. */
function Neighbour() {
  return (
    <span className="flex items-center gap-3 rounded-2xl bg-white/[0.02] px-3 py-2.5">
      <span className="h-11 w-11 shrink-0 rounded-[30%] bg-white/[0.05]" />
      <span className="flex flex-col gap-2">
        <span className="h-2.5 w-20 rounded-full bg-white/[0.06]" />
        <span className="h-2 w-28 rounded-full bg-white/[0.04]" />
      </span>
    </span>
  );
}

function Stage({ children, glow }: { children?: React.ReactNode; glow?: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#131315]" style={glow ? { backgroundImage: glow } : undefined}>
      {children}
    </div>
  );
}
