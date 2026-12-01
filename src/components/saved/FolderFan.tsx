"use client";

import { Check, MoreHorizontal, Plus } from "lucide-react";
import { FolderArt } from "@/components/saved/FolderArt";
import type { Folder } from "@/lib/folders";

/** What the fan holds: some folders, More when there are too many, and New. */
export type FanItem = { kind: "folder"; folder: Folder } | { kind: "more" } | { kind: "new" };

/** The fan fits this many folders; with more, it shows one fewer and a More. */
const FAN_FOLDERS = 4;
const TILE = 50;
/** Centre to centre up the column: a tile and its name, with room between. */
const SPACING = 74;
/** Never tighter than this, or a name runs into the tile above it. */
const MIN_SPACING = 64;
/** The first tile's centre sits this far above the top of the bookmark, so
 *  its name clears the button the finger is on. */
const FIRST = 48;
/** Kept this far from the screen's edges. */
const EDGE = 36;
/** How close the finger must come to a tile to pick it. */
export const FAN_REACH = 40;

export function fanItems(folders: Folder[]): FanItem[] {
  const many = folders.length > FAN_FOLDERS;
  const shown = folders.slice(0, many ? FAN_FOLDERS - 1 : FAN_FOLDERS);
  return [
    ...shown.map((folder) => ({ kind: "folder" as const, folder })),
    ...(many ? [{ kind: "more" as const }] : []),
    { kind: "new" as const },
  ];
}

/**
 * Where each tile sits, in screen space: one straight column standing on the
 * bookmark, the first tile just above the finger and the rest climbing from
 * it. Sliding the thumb straight up runs through every one of them.
 *
 * It was a quarter circle up and to the left of the bookmark. Naitik asked
 * (1 Dec 2026) for it straight: from the finger to above the Save button.
 *
 * Squeezed (down to MIN_SPACING) to fit the room above the bookmark; if even
 * that does not fit — the bookmark held near the top of the screen — the
 * column hangs below it instead, the same way. Kept clear of the screen's
 * side edges, since the bookmark sits at the right edge of both the feed card
 * and the Shots rail.
 */
export function fanSpots(
  anchor: DOMRect,
  count: number,
  viewport: { width: number; height: number } = typeof window === "undefined"
    ? { width: Infinity, height: Infinity }
    : { width: window.innerWidth, height: window.innerHeight },
): { x: number; y: number }[] {
  const x = Math.min(Math.max(anchor.left + anchor.width / 2, EDGE), viewport.width - EDGE);
  /** Room for `count` tiles, from the first one's centre to the last one's top. */
  const fits = (room: number) => Math.min(SPACING, (room - TILE / 2) / Math.max(count - 1, 1));
  const upRoom = anchor.top - FIRST - EDGE;
  const downRoom = viewport.height - anchor.bottom - FIRST - EDGE;
  const up = count <= 1 || fits(upRoom) >= MIN_SPACING || upRoom >= downRoom;
  const step = Math.max(MIN_SPACING, count <= 1 ? SPACING : fits(up ? upRoom : downRoom));
  const first = up ? anchor.top - FIRST : anchor.bottom + FIRST;
  return Array.from({ length: count }, (_, i) => ({ x, y: up ? first - i * step : first + i * step }));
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
