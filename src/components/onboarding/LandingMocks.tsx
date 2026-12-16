import { Info, MessageCircle, Music2, Phone, Smile, ArrowUp, Heart, Play, Check } from "lucide-react";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { RehypeIcon } from "@/components/ui/RehypeIcon";

/**
 * Drawn pieces of the app for the desktop landing page (V6, picked 16 Dec):
 * a profile, a Shot, a Show, a chat and a sticker, made from the same photos
 * the phone's intro already ships (public/onboarding). They are pictures, not
 * the real components: the landing waits on nothing, and nobody's real
 * profile or messages end up on a marketing page.
 *
 * Every face is a squircle (rounded-[30%]) as everywhere in Hypefy, and every
 * icon is the app's own or lucide's, never a system emoji, which renders
 * differently on every computer.
 */

export const pic = (name: string) => `/onboarding/${name}`;

type Img = { src: string; pos?: string };

export function Photo({ src, pos, className = "", eager = false }: Img & { className?: string; eager?: boolean }) {
  return (
    // A static file from public/; next/image is unoptimized in this app, so a
    // plain img with lazy loading is the same request with less markup.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={pic(src)}
      alt=""
      draggable={false}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={`block h-full w-full object-cover ${className}`}
      style={pos ? { objectPosition: pos } : undefined}
    />
  );
}

export function Face({ src, pos = "50% 22%", size, ring, gap = "#111" }: Img & { size: number; ring: string; gap?: string }) {
  return (
    <span
      className="inline-block shrink-0 overflow-hidden rounded-[30%]"
      style={{ width: size, height: size, boxShadow: `0 0 0 3px ${ring}, 0 0 0 6px ${gap}` }}
    >
      <Photo src={src} pos={pos} />
    </span>
  );
}

export type Look = {
  banner: string | null;
  face: Img;
  name: string;
  handle: string;
  plate: string;
  ring: string;
  bio: string;
  tags: string[];
  grid: string[];
};

export const MAYA: Look = {
  banner: "disc3.webp",
  face: { src: "maya.webp", pos: "50% 18%" },
  name: "Maya",
  handle: "@maya",
  plate: "linear-gradient(90deg,#a3e635,#22d3ee)",
  ring: "#a3e635",
  bio: "film photos, late trains, loud playlists",
  tags: ["#film", "#fits", "Delhi"],
  grid: ["ada-post.webp", "nia-post.jpg", "jay-post.jpg", "leo-post.jpg", "disc5.webp", "disc7.webp"],
};

export const ADA: Look = {
  banner: "post-sample.jpg",
  face: { src: "ada-pfp.webp", pos: "50% 22%" },
  name: "Ada",
  handle: "@ada.draws",
  plate: "linear-gradient(90deg,#f472b6,#a78bfa)",
  ring: "#f472b6",
  bio: "drawing cats, mostly mine",
  tags: ["#art", "#cats", "Pune"],
  grid: ["disc4.jpg", "disc1.webp", "disc6.webp", "disc9.webp", "ada-post.webp", "disc3.webp"],
};

/** The same person with nothing chosen: no banner, a grey ring, a plain tag. */
export const PLAIN: Look = { ...MAYA, banner: null, plate: "#262626", ring: "#3f3f46" };

export function ProfileMock({ look, width }: { look: Look; width: number }) {
  const plain = look.banner === null;
  return (
    <div
      className="overflow-hidden rounded-[30px] border border-border bg-[#101010] shadow-[0_30px_80px_rgba(0,0,0,0.55)]"
      style={{ width }}
    >
      <div className="relative" style={{ height: Math.round(width * 0.36) }}>
        {look.banner ? <Photo src={look.banner} pos="center 40%" /> : <div className="h-full w-full bg-[#1c1c1c]" />}
        <span className="absolute inset-0 bg-gradient-to-b from-transparent from-50% to-[#101010]" />
      </div>
      <div className="relative -mt-[52px] px-[22px] pb-5">
        <div className="flex items-end justify-between">
          <Face src={look.face.src} pos={look.face.pos} size={96} ring={look.ring} gap="#101010" />
          <div className="flex gap-[18px] pb-1.5 text-center text-[13px]">
            <span><b className="text-base">128</b><br /><span className="text-muted">posts</span></span>
            <span><b className="text-base">4.2k</b><br /><span className="text-muted">hypers</span></span>
            {width >= 340 && <span><b className="text-base">310</b><br /><span className="text-muted">hyping</span></span>}
          </div>
        </div>
        <p className="mt-3.5 flex items-center gap-1.5 text-xl font-extrabold">
          {look.name} <Check size={16} strokeWidth={3} className="text-accent" />
        </p>
        <span
          className={`mt-2 inline-flex rounded-full px-4 py-1.5 text-[13px] font-extrabold ${plain ? "text-muted" : "text-[#0a0a0a]"}`}
          style={{ background: look.plate }}
        >
          {look.handle}
        </span>
        <p className="mt-2.5 text-[13.5px] text-muted">{look.bio}</p>
        <div className="mt-3 flex gap-1.5">
          {look.tags.map((t) => (
            <span key={t} className="rounded-full border border-border bg-[#1a1a1a] px-3 py-1 text-[11px] font-bold">{t}</span>
          ))}
        </div>
        <div className="mt-3.5 flex gap-2">
          <span className="flex h-[38px] flex-1 items-center justify-center rounded-[11px] bg-accent text-[13px] font-extrabold text-accent-ink">Follow</span>
          <span className="flex h-[38px] flex-1 items-center justify-center rounded-[11px] bg-[#1f1f1f] text-[13px] font-extrabold">Message</span>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-[3px]">
        {look.grid.map((g) => (
          <div key={g} className="aspect-[4/5]"><Photo src={g} /></div>
        ))}
      </div>
    </div>
  );
}

export type ShotLook = { clip: string; face: Img; user: string; caption: string; song: string };

export const NAP: ShotLook = {
  clip: "disc1.webp",
  face: { src: "jay-pfp.webp", pos: "50% 16%" },
  user: "@jay",
  caption: "sunday nap supervisor",
  song: "Golden hour · JVKE",
};

export const RECORDS: ShotLook = {
  clip: "disc5.webp",
  face: { src: "ada-pfp.webp", pos: "50% 22%" },
  user: "@ada.draws",
  caption: "record day",
  song: "Midnight city · M83",
};

export function ShotMock({ shot, width }: { shot: ShotLook; width: number }) {
  const height = Math.round((width * 16) / 9);
  return (
    <div className="relative overflow-hidden rounded-[34px] shadow-[0_40px_90px_rgba(0,0,0,0.7)]" style={{ width, height }}>
      <Photo src={shot.clip} />
      <span className="absolute inset-0 bg-[linear-gradient(#0006,#0000_25%,#0000_55%,#000c)]" />
      <div className="absolute inset-x-4 top-3.5 flex justify-between text-[13px] font-extrabold">
        <span>Shots</span><span className="text-white/60">For you</span>
      </div>
      <div className="absolute right-3 flex flex-col items-center gap-[18px] text-center text-[11px] font-extrabold" style={{ bottom: Math.round(height * 0.2) }}>
        <span className="flex flex-col items-center gap-1"><HypeIcon size={26} fill="currentColor" stroke="currentColor" className="landing-pulse text-accent" />2.4k</span>
        <span className="flex flex-col items-center gap-1"><MessageCircle size={24} />88</span>
        <span className="flex flex-col items-center gap-1"><RehypeIcon size={24} />31</span>
        <span className="landing-spin h-[34px] w-[34px] rounded-full border-[6px] border-[#111] bg-[conic-gradient(#a3e635,#22d3ee,#a3e635)]" />
      </div>
      <div className="absolute bottom-[18px] left-4 right-16">
        <div className="flex items-center gap-2">
          <Face src={shot.face.src} pos={shot.face.pos} size={32} ring="#a3e635" />
          <b className="text-[13px]">{shot.user}</b>
          <span className="rounded-lg border-[1.5px] border-white/60 px-2 py-0.5 text-[11px] font-extrabold">Follow</span>
        </div>
        <p className="mt-2.5 text-[13px]">{shot.caption}</p>
        <p className="mt-2 flex items-center gap-1.5 text-[11.5px] font-bold"><Music2 size={13} />{shot.song}</p>
      </div>
      <span className="absolute bottom-0 left-0 h-[3px] w-[42%] bg-white" />
    </div>
  );
}

export function ShowMock({ width }: { width: number }) {
  const height = Math.round((width * 16) / 9);
  return (
    <div className="relative overflow-hidden rounded-[30px] shadow-[0_40px_90px_rgba(0,0,0,0.7)]" style={{ width, height }}>
      <Photo src="jay-post.jpg" />
      <span className="absolute inset-0 bg-[linear-gradient(#0008,#0000_22%,#0000_75%,#0009)]" />
      <div className="absolute inset-x-3 top-2.5 flex gap-1">
        <span className="h-[3px] flex-1 rounded-sm bg-white" />
        <span className="h-[3px] flex-1 overflow-hidden rounded-sm bg-white/30"><span className="landing-bar block h-full bg-white" /></span>
        <span className="h-[3px] flex-1 rounded-sm bg-white/30" />
      </div>
      <div className="absolute left-3 top-[22px] flex items-center gap-2">
        <Face src="ada-pfp.webp" size={30} ring="#f472b6" />
        <b className="text-[12.5px]">ada</b><span className="text-[11.5px] text-white/80">2h</span>
      </div>
      <div className="absolute inset-x-3 bottom-3 flex items-center gap-2">
        <span className="flex h-[38px] flex-1 items-center rounded-full border-[1.5px] border-white/45 px-3.5 text-xs text-white/90">Reply to ada…</span>
        <Heart size={22} />
      </div>
    </div>
  );
}

/** A photo turned into a sticker: cut to a soft blob with a white edge. */
export function Sticker({ size, rotate = -8 }: { size: number; rotate?: number }) {
  return (
    <span
      className="inline-block shrink-0 overflow-hidden border-[5px] border-[#fafafa] shadow-[0_10px_24px_#0008]"
      style={{ width: size, height: size, borderRadius: "42% 58% 50% 50% / 52% 44% 56% 48%", transform: `rotate(${rotate}deg)` }}
    >
      <Photo src="disc6.webp" pos="50% 35%" />
    </span>
  );
}

function Mine({ children }: { children: React.ReactNode }) {
  return <div className="max-w-[72%] self-end rounded-[20px_20px_6px_20px] bg-accent px-3.5 py-2.5 text-sm font-semibold text-accent-ink">{children}</div>;
}
function Theirs({ children }: { children: React.ReactNode }) {
  return <div className="max-w-[72%] self-start rounded-[20px_20px_20px_6px] bg-[#232323] px-3.5 py-2.5 text-sm">{children}</div>;
}

export function ChatMock({ width, height }: { width: number; height?: number }) {
  return (
    <div
      className="flex flex-col overflow-hidden rounded-[30px] border border-border bg-[#0f0f0f] shadow-[0_30px_80px_rgba(0,0,0,0.55)]"
      style={{ width, height }}
    >
      <div className="flex items-center gap-2.5 border-b border-[#1f1f1f] px-[18px] py-4">
        <Face src="jay-pfp.webp" pos="50% 16%" size={38} ring="#a3e635" gap="#0f0f0f" />
        <div>
          <b className="text-sm">jay</b>
          <p className="flex items-center gap-1.5 text-[11.5px] text-accent"><span className="h-[7px] w-[7px] rounded-full bg-accent" />active now</p>
        </div>
        <span className="ml-auto flex gap-4 text-muted"><Phone size={19} /><Info size={19} /></span>
      </div>
      <div className="flex flex-1 flex-col justify-end gap-2 bg-[radial-gradient(circle_at_80%_0,#a3e63514,#0000_60%)] px-[18px] py-4">
        <Theirs>did you see my rooftop Shot</Theirs>
        <div className="relative h-[150px] w-[200px] self-start overflow-hidden rounded-[18px]">
          <Photo src="disc1.webp" />
          <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-[7px] bg-[#0a0a0acc] px-[7px] py-[3px] text-[10.5px] font-extrabold">
            <Play size={10} fill="currentColor" />Shot · @jay
          </span>
        </div>
        <Mine>obsessed. hyped it twice</Mine>
        <div className="mx-1.5 my-1 self-end"><Sticker size={96} /></div>
        <Theirs>ok same spot as last time?</Theirs>
        <Mine>come to the shoot sat?</Mine>
        <span className="self-end text-[10.5px] text-muted">Seen</span>
      </div>
      <div className="flex items-center gap-2.5 border-t border-[#1f1f1f] px-3.5 py-3">
        <span className="flex h-10 flex-1 items-center rounded-full bg-[#1a1a1a] px-4 text-[13px] text-muted">Message…</span>
        <Smile size={21} className="text-muted" />
        <span className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-accent text-accent-ink"><ArrowUp size={20} /></span>
      </div>
    </div>
  );
}
