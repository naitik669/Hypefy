import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import type { SignInPerson } from "@hypefy/core/sign-in-person";
import { Avatar } from "@/components/ui/Avatar";
import { SideWall, TEXT_LINK } from "./FlowScreen";

/** The banner behind the top of a phone, and the banner and photo on the desktop's left: FlowScreen's `top` and `side`. */
export function personPictures(person: SignInPerson | null): { top?: React.ReactNode; side?: React.ReactNode } {
  if (!person) return {};
  return {
    top: person.bannerUrl ? <Banner url={person.bannerUrl} className="h-[220px]" /> : undefined,
    side: (
      <>
        {person.bannerUrl ? <Banner url={person.bannerUrl} className="h-full" /> : <SideWall />}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="rounded-[80px] bg-background p-2">
            <Avatar name={person.name} hue={person.avatarHue} src={avatarFullUrl(person.avatarUrl) ?? undefined} size={240} />
          </div>
        </div>
      </>
    ),
  };
}

/** The photo on a phone, with the way out beside it. The desktop has the photo on its left. */
export function PersonPhoto({ person, onLeave }: { person: SignInPerson; onLeave: () => void }) {
  return (
    <div className={`flex items-end justify-between lg:hidden ${person.bannerUrl ? "pt-[60px]" : ""}`}>
      <div className="-ml-[5px] rounded-[39px] bg-background p-[5px]">
        <Avatar name={person.name} hue={person.avatarHue} src={person.avatarUrl ?? undefined} size={112} />
      </div>
      <button type="button" onClick={onLeave} className={TEXT_LINK}>Not you?</button>
    </div>
  );
}

export function PersonName({ children }: { children: React.ReactNode }) {
  return <h1 className="truncate text-4xl font-extrabold leading-[1.1] tracking-[-0.04em] lg:text-[52px]">{children}</h1>;
}

/** Whose password it is: their banner, photo and name, with the way out. */
export function PersonCard({ person, onLeave }: { person: SignInPerson; onLeave: () => void }) {
  return (
    <div data-person className="relative overflow-hidden rounded-[24px] bg-[#1a1a1a]">
      <div className="h-[92px]" style={{ background: `linear-gradient(145deg, hsl(${person.avatarHue} 45% 46%), hsl(${(person.avatarHue + 36) % 360} 45% 34%))` }}>
        {person.bannerUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={person.bannerUrl} alt="" className="h-full w-full object-cover" />
        )}
      </div>
      <div className="flex h-14 items-center gap-3.5 pl-4 pr-2">
        <div className="-mt-[34px] shrink-0 rounded-[26px] bg-[#1a1a1a] p-1">
          <Avatar name={person.name} hue={person.avatarHue} src={person.avatarUrl ?? undefined} size={72} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-extrabold leading-[22px]">{person.name}</p>
          <p className="truncate text-sm leading-5 text-[#b4b4b4]">@{person.username}</p>
        </div>
        <button type="button" onClick={onLeave} className={`${TEXT_LINK} shrink-0 px-3 font-bold`}>Not you?</button>
      </div>
    </div>
  );
}

/** Their banner filling a whole card, zoomed in and fading to dark under the words. Nothing without one. */
export function PersonBackdrop({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <div className="absolute inset-0 overflow-hidden">
      {/* A banner is three times as wide as it is tall, so filling a tall card zooms in on its middle. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="h-full w-full object-cover" />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(10,10,10,.05)_0%,rgba(10,10,10,.4)_30%,rgba(10,10,10,.84)_58%,rgba(10,10,10,.96)_100%)]" />
    </div>
  );
}

function Banner({ url, className }: { url: string; className: string }) {
  return (
    <div className={`relative w-full overflow-hidden ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-b from-black/35 to-transparent to-30%" />
    </div>
  );
}
