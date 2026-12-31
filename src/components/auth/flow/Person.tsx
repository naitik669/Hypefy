import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import type { SignInPerson } from "@hypefy/core/sign-in-person";
import { Avatar } from "@/components/ui/Avatar";
import { SideWall, TEXT_LINK } from "./FlowScreen";
import { WallTop } from "./PhotoWall";

/** The banner behind the top of a phone, and the banner and photo on the desktop's left: FlowScreen's `top` and `side`. */
export function personPictures(person: SignInPerson | null): { top?: React.ReactNode; side?: React.ReactNode } {
  if (!person) return {};
  return {
    top: person.bannerUrl ? <Banner url={person.bannerUrl} className="h-[220px]" /> : <WallTop />,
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
    <div className="flex items-end justify-between pt-[60px] lg:hidden">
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
