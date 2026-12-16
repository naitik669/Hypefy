"use client";

import { useState } from "react";
import { MAYA, PLAIN, ProfileMock } from "@/components/onboarding/LandingMocks";

/**
 * The same profile plain on the left of a line and dressed on the right
 * (V6's "Try it" section). On its own the line sweeps back and forth; once
 * the mouse is over the card it follows the mouse, and lets go when the
 * mouse leaves.
 */
export function LandingCompare({ width = 380 }: { width?: number }) {
  const [at, setAt] = useState<number | null>(null);
  return (
    <div style={{ width }}>
    <div
      data-landing-compare
      className="relative cursor-ew-resize select-none"
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        setAt(Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100)));
      }}
      onPointerLeave={() => setAt(null)}
    >
      <ProfileMock look={MAYA} width={width} />
      <div
        className={`absolute inset-y-0 left-0 overflow-hidden ${at === null ? "landing-sweep" : ""}`}
        style={at === null ? undefined : { width: `${at}%` }}
      >
        <div style={{ width }}>
          <ProfileMock look={PLAIN} width={width} />
        </div>
        <span className="absolute inset-y-0 right-0 w-[3px] bg-foreground" />
      </div>
    </div>
      <div className="mt-3 flex justify-between text-xs font-bold text-muted">
        <span>Plain</span>
        <span>Dressed</span>
      </div>
    </div>
  );
}
