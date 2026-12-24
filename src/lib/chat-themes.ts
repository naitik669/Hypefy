import type { CSSProperties } from "react";
import type { BubbleStyle } from "@hypefy/core/chat-looks";

export * from "@hypefy/core/chat-looks";

/** The inline style and class that draw a bubble. */
export function bubbleCss(b: BubbleStyle): { style: CSSProperties; className: string } {
  return {
    style: {
      background: b.background,
      color: b.color,
      border: b.border,
      boxShadow: b.boxShadow,
      fontFamily: b.fontFamily,
    },
    className: b.motion ? `hy-anim hy-${b.motion}` : "",
  };
}
