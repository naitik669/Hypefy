"use client";

import { Check, MoreHorizontal, Plus } from "lucide-react";
import { FolderArt } from "@/components/saved/FolderArt";
import { FAN_REACH, FAN_TILE as TILE, fanItems, fanSpots as spotsOf, type FanItem } from "@hypefy/core/folder-fan";

export { FAN_REACH, fanItems, type FanItem };

/** The fan on this screen. Tests pass a viewport of their own. */
export function fanSpots(anchor: DOMRect, count: number, viewport?: { width: number; height: number }) {
  return spotsOf(anchor, count, viewport ?? { width: window.innerWidth, height: window.innerHeight });
}

/**
 * The fan a hold on the bookmark opens (D3): your folders rise out of it —
 * slide to one and let go to file it there, the same move as reacting to a
 * page. More opens the full list; New makes a folder.
 */
export function FolderFan({
  anchor,
  items,
  inside,
  active,
  detached,
  onChoose,
}: {
  anchor: DOMRect;
  items: FanItem[];
  inside: Set<string>;
  /** The tile under the finger. */
  active: number | null;
  /** Opened by a right-click or a hold let go in place: chosen by tapping. */
  detached: boolean;
  onChoose: (i: number) => void;
}) {
  const spots = fanSpots(anchor, items.length);
  const cx = anchor.left + anchor.width / 2;
  const cy = anchor.top + anchor.height / 2;
  return (
    <div role="menu" aria-label="Add to a playlist" className="pointer-events-none fixed inset-0 z-[151]">
      {items.map((item, i) => {
        const s = spots[i];
        const on = i === active;
        const filed = item.kind === "folder" && inside.has(item.folder.id);
        const label = item.kind === "folder" ? item.folder.name : item.kind === "more" ? "More" : "New";
        return (
          <button
            key={item.kind === "folder" ? item.folder.id : item.kind}
            type="button"
            role="menuitem"
            tabIndex={detached ? 0 : -1}
            aria-label={item.kind === "folder" ? `Save to ${item.folder.name}` : item.kind === "more" ? "All playlists" : "New playlist"}
            onClick={(e) => {
              e.stopPropagation();
              onChoose(i);
            }}
            className="absolute flex w-[64px] flex-col items-center"
            style={
              {
                left: s.x - 32,
                top: s.y - TILE / 2,
                pointerEvents: detached ? "auto" : "none",
                // Each flies out of the bookmark along its own line.
                ["--dx" as string]: `${cx - s.x}px`,
                ["--dy" as string]: `${cy - s.y}px`,
                animation: `fan-out 0.34s cubic-bezier(0.2,1.25,0.4,1) ${i * 0.04}s both`,
              } as React.CSSProperties
            }
          >
            <span
              className={`relative block transition-transform duration-200 ease-[cubic-bezier(0.34,1.8,0.5,1)] ${
                on ? "-translate-y-1.5 scale-[1.18]" : ""
              }`}
            >
              {item.kind === "folder" ? (
                <FolderArt
                  folder={item.folder}
                  variant="chip"
                  className={`w-[50px] shadow-[0_10px_22px_-8px_rgba(0,0,0,0.8)] ${filed ? "ring-2 ring-accent" : ""} rounded-[14px]`}
                />
              ) : (
                <span
                  className={`flex h-[50px] w-[50px] items-center justify-center rounded-[16px] ${
                    item.kind === "new" ? "border-2 border-dashed border-white/25 bg-black/60 text-accent" : "bg-elevated text-foreground"
                  }`}
                >
                  {item.kind === "new" ? <Plus size={20} strokeWidth={2.6} /> : <MoreHorizontal size={20} />}
                </span>
              )}
              {filed && (
                <span className="absolute -right-1 -top-1 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-accent text-accent-ink">
                  <Check size={11} strokeWidth={3.2} />
                </span>
              )}
            </span>
            <span
              className={`mt-1 max-w-full truncate text-[10.5px] font-bold drop-shadow ${
                item.kind === "new" ? "text-accent" : on ? "text-white" : "text-white/80"
              }`}
            >
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
