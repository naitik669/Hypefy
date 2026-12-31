"use client";

import { useSyncExternalStore } from "react";
import { Check } from "lucide-react";
import { fitName } from "@hypefy/core/name-width";
import { CODE_LENGTH, POSTCARD_ROOM } from "@hypefy/core/signup-flow";
import { Photo } from "@/components/onboarding/LandingMocks";
import "./postcard.css";

/**
 * The email, drawn: a photo postcard in a frosted envelope (design D, picked
 * 29 Dec 2026). It slides out, ticks a box for every digit, and is stamped
 * once the code is right. A picture only: the code itself is in CodeBoxes.
 *
 * It sits above the boxes, and shrinks while the keyboard is up. Below them,
 * at one size, the keyboard covered it for as long as anyone was typing.
 */
export function Postcard({ name, digits, done }: { name: string; digits: number; done: boolean }) {
  const small = useSyncExternalStore(onRoom, tight, () => false);
  return (
    <div aria-hidden data-postcard data-small={small || undefined} className="postcard">
      <div className="postcard-glow"><Photo src="jay-post.jpg" pos="50% 60%" eager /></div>
      <div className={`postcard-env ${done ? "postcard-thud" : ""}`}>
        <div className="postcard-flap" />
        <div className="postcard-back" />
        <div className="postcard-window">
          <div className="postcard-bob">
            <div className="postcard-card">
              <Photo src="jay-post.jpg" pos="50% 60%" eager className="absolute inset-0" />
              <div className="postcard-shade" />
              <div className="postcard-stamp"><Photo src="disc7.webp" pos="50% 32%" eager /></div>
              <p className="relative text-sm font-extrabold leading-[18px]">
                Hypefy
                <span className={`block font-semibold ${done ? "invisible" : ""}`}>Your code is inside</span>
              </p>
              <p className="relative mt-[26px] text-sm font-semibold">{name ? "Saved for you" : "On its way to"}</p>
              <p className="relative truncate font-extrabold leading-[42px] tracking-[-0.04em]" style={{ fontSize: fit(name || "you") }}>
                {name ? `@${name}` : "you"}
              </p>
              <div className="relative mt-[11px] flex gap-1.5">
                {Array.from({ length: CODE_LENGTH }, (_, i) => (
                  <span key={i} className="postcard-slot">
                    {i < digits && <Check size={18} strokeWidth={3.4} className="postcard-tick" />}
                  </span>
                ))}
              </div>
              {done && <span className="postcard-yours">{name ? "Yours" : "Done"}</span>}
            </div>
          </div>
        </div>
        <svg className="postcard-front" width="300" height="130" viewBox="0 0 300 130" fill="none">
          <path d="M0 1L138 71a26 26 0 0 0 24 0L300 1" stroke="rgba(255,255,255,.38)" strokeWidth="1.5" />
          <path d="M6 122L118 62M294 122L182 62" stroke="rgba(255,255,255,.12)" strokeWidth="1.5" />
        </svg>
      </div>
    </div>
  );
}

/** What is left of the screen above the keyboard. Only the visual viewport knows. */
const tight = () => (window.visualViewport?.height ?? window.innerHeight) < POSTCARD_ROOM;
function onRoom(changed: () => void) {
  const view = window.visualViewport ?? window;
  view.addEventListener("resize", changed);
  return () => view.removeEventListener("resize", changed);
}

/** 35px, or smaller for a wide name so all of it shows. */
function fit(name: string): number {
  return fitName(`@${name}`, 222, 35);
}
