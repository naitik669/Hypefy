import { avatarFullUrl } from "@hypefy/core/avatar-variants";
import type { FirstPerson } from "@hypefy/core/first-people";
import { cardKind, linesWidth, nameLines, PAPER } from "@hypefy/core/signup-looks";
import { Avatar } from "@/components/ui/Avatar";
import { TagIcon } from "@/components/onboarding/signup-icons";

type Shown = { person: FirstPerson; name: string };

const hueOf = (p: FirstPerson) => p.avatar_hue ?? 280;
const hsl = (p: FirstPerson, [s, l]: readonly [number, number], alpha = 1) => `hsl(${hueOf(p)} ${s}% ${l}% / ${alpha})`;
export const paperInk = (p: FirstPerson) => hsl(p, PAPER.ink);

/** What fills the card: their photo, or their posts, or paper in their own colour. */
export function PersonPicture({ person }: { person: FirstPerson }) {
  const kind = cardKind(person);
  if (kind === "paper") {
    return (
      <div data-picture={kind} aria-hidden className="absolute inset-0 overflow-hidden" style={{ background: hsl(person, PAPER.sheet), color: paperInk(person) }}>
        <div className="absolute inset-0 bg-[url(/onboarding/paper.webp)] bg-[length:400px_640px]" />
        <TagIcon tag={person.profile_tags?.[0]} size={250} strokeWidth={1.5} className="absolute -right-9 -top-8 -rotate-[14deg] opacity-15" />
      </div>
    );
  }
  if (kind === "posts") {
    const [first, ...rest] = person.photos;
    return (
      <div data-picture={kind} className="absolute inset-0 bg-[#1a1a1a]">
        <div className="flex h-[66%] gap-1.5">
          <Post src={first} className="flex-[1.55]" />
          {rest.length > 0 && (
            <div className="flex flex-1 flex-col gap-1.5">
              {rest.map((src) => <Post key={src} src={src} className="flex-1" />)}
            </div>
          )}
        </div>
        <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-transparent from-45% to-[#1a1a1a] to-[66%]" />
      </div>
    );
  }
  const src = avatarFullUrl(person.avatar_url)!;
  return (
    <div data-picture={kind} className="absolute inset-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={src} src={src} alt="" className="h-full w-full object-cover" />
      <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-transparent from-35% to-[#0a0a0aeb] to-80%" />
    </div>
  );
}

function Post({ src, className }: { src: string; className: string }) {
  return (
    <div className={`min-h-0 min-w-0 overflow-hidden ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="h-full w-full object-cover" />
    </div>
  );
}

/** What they have in common with the new account. On paper it is in the paper's ink. */
export function Why({ person }: { person: FirstPerson }) {
  const paper = cardKind(person) === "paper";
  if (!person.why) return null;
  return (
    <p className={`w-fit rounded-[10px] px-3 py-1.5 text-[13px] font-bold ${paper ? "text-white" : "bg-accent text-accent-ink"}`} style={paper ? { background: paperInk(person) } : undefined}>
      {person.why}
    </p>
  );
}

/** At the top of a paper card: their profile picture, smaller on a short screen, and the why. */
export function PaperTop({ person, name }: Shown) {
  return (
    <div className="flex items-center gap-3">
      <div data-pfp aria-hidden className="[@media(max-height:739px)]:[zoom:0.5]"><Avatar name={name} hue={hueOf(person)} size={96} /></div>
      <Why person={person} />
    </div>
  );
}

/** Who they are. `wide` is the desktop's panel. */
export function PersonWords({ person, name, wide = false }: Shown & { wide?: boolean }) {
  const kind = cardKind(person);
  const handle = person.username ? `@${person.username}` : "";
  const tags = person.profile_tags ?? [];
  if (kind === "paper") {
    const lines = nameLines(name);
    const fits = `calc(100cqw / ${linesWidth(lines).toFixed(2)})`;
    return (
      <div className="flex flex-col gap-3.5 [container-type:inline-size]" style={{ color: paperInk(person) }}>
        {wide && <div aria-hidden><Avatar name={name} hue={hueOf(person)} size={132} /></div>}
        <p className="font-extrabold leading-[0.94] tracking-[-0.05em]" style={{ fontSize: `min(${wide ? "190px, 22dvh" : "92px, 10dvh"}, ${fits})` }}>
          {lines.map((l, i) => <span key={i} className="block whitespace-nowrap">{l}{" "}</span>)}
        </p>
        <p className={`line-clamp-2 font-semibold leading-snug ${wide ? "text-2xl" : "text-lg"}`}>{person.bio || handle}</p>
        {tags.length > 0 && (
          <p className="flex flex-wrap gap-2 overflow-hidden [@media(max-height:739px)]:max-h-9">
            {tags.map((t) => (
              <span key={t} className="flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-bold" style={{ background: hsl(person, PAPER.ink, 0.12) }}>
                <TagIcon tag={t} aria-hidden size={17} strokeWidth={2.2} />
                {t}
              </span>
            ))}
          </p>
        )}
      </div>
    );
  }
  const words = (
    <div className="min-w-0">
      <p className={`truncate font-extrabold leading-[1.15] ${wide ? "pb-1 text-[72px] tracking-[-0.045em]" : "pb-0.5 text-[34px] tracking-[-0.04em]"}`}>{name}</p>
      <p className={`line-clamp-2 ${wide ? "text-lg text-[#e0e0e0]" : "text-[15px] text-[#e4e4e4]"}`}>{tags.join(", ") || person.bio || handle}</p>
    </div>
  );
  if (kind === "photo") return words;
  return (
    <div className={`flex items-center ${wide ? "gap-6" : "gap-3.5"}`}>
      <Avatar name={name} hue={hueOf(person)} size={wide ? 112 : 64} />
      {words}
    </div>
  );
}
