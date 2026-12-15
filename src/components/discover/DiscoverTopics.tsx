"use client";

import { Hash } from "@phosphor-icons/react";
import { BROWSE, TOPIC_ICONS } from "@/components/discover/DiscoverFilter";

/**
 * Discover's topics as a list down the left on a desktop (his pick DX3,
 * 15 Dec: "topics down the side, a four-column grid right, search on top").
 *
 * The same choices as the phone's filter menu (DiscoverFilter): Browse, then
 * the topics carved from the posts. On a phone they stay behind that one
 * button; this is only drawn where the window is wide and the pointer fine
 * (useWideShots in DiscoverView). Web only, a platform-forced difference
 * under the parity rule: the Expo app has no desktop shape.
 */
export function DiscoverTopics({
  value,
  topics,
  onChange,
}: {
  value: string;
  topics: string[];
  onChange: (next: string) => void;
}) {
  const rows = [
    ...BROWSE.map((b) => ({ id: b.id, Glyph: b.icon })),
    ...topics.map((t) => ({ id: t, Glyph: TOPIC_ICONS[t] ?? Hash })),
  ];
  return (
    <nav
      aria-label="Discover topics"
      data-discover-topics
      className="sticky top-4 flex w-[200px] shrink-0 flex-col gap-0.5 pt-1"
    >
      {rows.map(({ id, Glyph }, i) => {
        const on = value === id;
        return (
          <div key={id}>
            {/* One quiet rule between Browse and the topics. */}
            {i === BROWSE.length && <div aria-hidden className="mx-3 my-2 h-px bg-border/70" />}
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onChange(id)}
              className={`flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-bold transition-colors ${
                on ? "bg-elevated text-foreground" : "text-muted hover:bg-white/[0.04] hover:text-foreground"
              }`}
            >
              <Glyph size={18} weight={on ? "fill" : "regular"} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">{id}</span>
            </button>
          </div>
        );
      })}
    </nav>
  );
}
