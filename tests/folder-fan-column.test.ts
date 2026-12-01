import { describe, it, expect } from "vitest";
import { fanSpots, FAN_REACH } from "@/components/saved/FolderFan";

/**
 * Hold the bookmark and your folders come out of it in one straight column,
 * from the finger up — not round a quarter circle (Naitik, 1 Dec 2026).
 *
 * fanSpots takes its anchor and viewport as arguments, so these drive it.
 */

const PHONE = { width: 390, height: 844 };
/** The bookmark at the right edge of a feed card, low on the screen. */
const rect = (left: number, top: number, size = 40) =>
  ({ left, top, width: size, height: size, right: left + size, bottom: top + size, x: left, y: top }) as DOMRect;
const bookmark = rect(334, 600);
const centreX = 334 + 20;

describe("the folders stand in one straight column on the bookmark", () => {
  it("every tile shares the bookmark's x — a line, not an arc", () => {
    for (const count of [2, 3, 4, 5]) {
      const spots = fanSpots(bookmark, count, PHONE);
      expect(spots).toHaveLength(count);
      for (const s of spots) expect(s.x).toBe(centreX);
    }
  });

  it("starting just above the finger and climbing, evenly", () => {
    const spots = fanSpots(bookmark, 5, PHONE);
    // The first tile is the nearest one, and it is above the bookmark.
    expect(spots[0].y).toBeLessThan(bookmark.top);
    expect(bookmark.top - spots[0].y).toBeLessThan(60);
    const gaps = spots.slice(1).map((s, i) => spots[i].y - s.y);
    for (const g of gaps) {
      expect(g).toBeGreaterThan(0);
      expect(g).toBe(gaps[0]);
    }
  });

  it("with no gap a slide up the column could fall through", () => {
    // The hold picks the nearest tile within FAN_REACH. If half the spacing
    // were more than the reach, a thumb between two tiles would pick nothing.
    const spots = fanSpots(bookmark, 5, PHONE);
    expect((spots[0].y - spots[1].y) / 2).toBeLessThan(FAN_REACH);
  });

  it("squeezes to fit the room above rather than leaving the screen", () => {
    const mid = rect(334, 400);
    const roomy = fanSpots(bookmark, 5, PHONE);
    const spots = fanSpots(mid, 5, PHONE);
    for (const s of spots) expect(s.y - 25).toBeGreaterThanOrEqual(36);
    expect(spots[0].y).toBeLessThan(mid.top);
    // Tighter than with room to spare, but still a column going up.
    expect(spots[0].y - spots[1].y).toBeLessThan(roomy[0].y - roomy[1].y);
  });

  it("and hangs below the bookmark when it is held near the top", () => {
    const high = rect(334, 90);
    const spots = fanSpots(high, 5, PHONE);
    expect(spots[0].y).toBeGreaterThan(high.bottom);
    for (const s of spots) expect(s.x).toBe(centreX);
    const gaps = spots.slice(1).map((s, i) => s.y - spots[i].y);
    for (const g of gaps) expect(g).toBeGreaterThan(0);
  });

  it("kept off the screen's side edge", () => {
    const atEdge = rect(370, 600, 40);
    for (const s of fanSpots(atEdge, 3, PHONE)) expect(s.x).toBeLessThanOrEqual(PHONE.width - 36);
  });
});
