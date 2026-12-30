import { LOOK_PERSON, LOOKS } from "@hypefy/core/signup-looks";
import { Photo } from "@/components/onboarding/LandingMocks";
import { AvatarFrame } from "@/components/ui/AvatarFrame";
import { nameStyle } from "@/lib/cosmetics";
import "./look.css";

/** One made-up profile in front of the wall, wearing one look after another (Welcome B, his pick 30 Dec 2026). */
export function LookCard() {
  return (
    <div aria-hidden className="look-room pointer-events-none relative flex min-h-[150px] flex-1 items-center justify-center">
      <div className="look-card absolute overflow-hidden rounded-[24px] bg-[#1e1e1e] shadow-[0_18px_34px_rgba(0,0,0,0.6)]">
        {LOOKS.map((look) => (
          <div key={look.font} className="look bg-[#1e1e1e]">
            <div className="h-[118px]"><Photo src={look.banner} pos="50% 60%" eager /></div>
            <div className="relative -mt-[51px] px-3.5">
              <AvatarFrame id={look.bolt ? "deco-bolt" : null} size={92}>
                <span className="block h-[92px] w-[92px] overflow-hidden rounded-[30%] shadow-[0_0_0_5px_#1e1e1e]">
                  <Photo src={LOOK_PERSON.photo} pos="50% 20%" eager />
                </span>
              </AvatarFrame>
              <p className="h-14 text-[32px] font-bold" style={{ ...nameStyle({ name_font: look.font, is_premium: true }), lineHeight: "46px" }}>
                {LOOK_PERSON.name}
              </p>
              <p className="text-sm font-semibold text-[#cfcfcf]">{LOOK_PERSON.handle}</p>
              <p className="mt-1.5 text-[15px] leading-[21px] text-[#e4e4e4]">{LOOK_PERSON.bio}</p>
              <p className="mt-2 flex gap-1.5">
                {LOOK_PERSON.tags.map((t) => (
                  <span key={t} className="rounded-[10px] bg-[#3a3a3a] px-2.5 py-1 text-[13px] font-bold">{t}</span>
                ))}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
