import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  NIGHT_COVER,
  NIGHT_COVERS,
  NIGHT_FOLD,
  NIGHT_HIDE,
  NIGHT_LINE,
  nightLabel,
  nightPhase,
  nightScrollFix,
} from "@hypefy/core/since-last-night";

/** "Since last night" getting out of the way (his note 6). */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const some = { closed: false, newCount: 3 };

describe("what the Shows do as you read past them", () => {
  it("the row itself at the top of the feed", () => {
    expect(nightPhase({ y: 0, down: false }, some)).toBe("open");
    expect(nightPhase({ y: 24, down: true }, some)).toBe("open");
  });

  it("folded into the line once you are past them", () => {
    expect(nightPhase({ y: 25, down: true }, some)).toBe("folded");
    expect(nightPhase({ y: 160, down: true }, some)).toBe("folded");
  });

  it("gone from the screen while you read on down", () => {
    expect(nightPhase({ y: 161, down: true }, some)).toBe("away");
    expect(nightPhase({ y: 4000, down: true }, some)).toBe("away");
  });

  it("and back the moment you scroll up, which is the half a plain hide misses", () => {
    expect(nightPhase({ y: 4000, down: false }, some)).toBe("folded");
    // All the way back to the top and it is the row again.
    expect(nightPhase({ y: 10, down: false }, some)).toBe("open");
  });

  it("closed is closed, wherever you then scroll", () => {
    for (const y of [0, 100, 900])
      for (const down of [true, false]) expect(nightPhase({ y, down }, { closed: true, newCount: 3 })).toBe("gone");
  });

  it("and nothing new is nothing to show, at the top as much as anywhere", () => {
    expect(nightPhase({ y: 0, down: false }, { closed: false, newCount: 0 })).toBe("gone");
  });

  it("the thresholds are the drawn ones", () => {
    expect([NIGHT_FOLD, NIGHT_HIDE, NIGHT_LINE, NIGHT_COVERS]).toEqual([24, 160, 60, 3]);
    expect(NIGHT_COVER).toEqual({ width: 34, height: 44 });
  });

  it("the line says how many and when", () => {
    expect(nightLabel(3)).toBe("3 new since last night");
    expect(nightLabel(1)).toBe("1 new since last night");
  });
});

describe("keeping the feed still", () => {
  it("the line leaving takes its height out, so the feed is moved back by it", () => {
    expect(nightScrollFix("folded", "away")).toBe(-60);
    expect(nightScrollFix("folded", "gone")).toBe(-60);
    expect(nightScrollFix("away", "folded")).toBe(60);
  });

  it("but folding at the top moves nothing, because nothing is above it", () => {
    expect(nightScrollFix("open", "folded")).toBe(0);
    expect(nightScrollFix("folded", "open")).toBe(0);
    expect(nightScrollFix("away", "away")).toBe(0);
  });
});

describe("the two clients", () => {
  const WEB = code("src/components/home/SinceLastNight.tsx");
  const PHONE = code("apps/mobile/src/shows/SinceLastNight.tsx");

  it("both decide what to show with the same function", () => {
    for (const src of [WEB, PHONE]) {
      expect(src).toContain('from "@hypefy/core/since-last-night"');
      expect(src).toContain("nightPhase(");
      expect(src).toContain("nightLabel(fresh.length)");
    }
  });

  it("the website swaps the row for the line and corrects the scroll", () => {
    expect(WEB).toContain("const fix = nightScrollFix(now.current.phase, next);");
    expect(WEB).toContain('window.scrollBy({ top: fix, behavior: "instant" as ScrollBehavior })');
    // The browser's own scroll anchoring would fight that correction.
    expect(WEB).toContain("[overflow-anchor:none]");
    expect(WEB).toContain('if (phase === "gone" || phase === "away") return null;');
  });

  it("the phone draws the line over the list instead, and says why in the file", () => {
    expect(PHONE).toContain("position: \"absolute\"");
    const why = readFileSync("apps/mobile/src/shows/SinceLastNight.tsx", "utf8");
    expect(why).toContain("Forced by the platform");
    expect(why).toMatch(/FlatList cannot have content removed/);
  });

  it("See takes you back to the Shows, and the close ends it", () => {
    expect(WEB).toContain('window.scrollTo({ top: 0, behavior: "smooth" })');
    expect(WEB).toContain("setClosed(true);");
    expect(code("apps/mobile/app/(tabs)/home.tsx")).toContain(
      "onSee={() => list.current?.scrollToOffset({ offset: 0, animated: true })}",
    );
    expect(code("apps/mobile/app/(tabs)/home.tsx")).toContain("onClose={night.close}");
  });

  it("only what is new is counted, by what this device has watched", () => {
    expect(WEB).toContain("shows.filter((s) => !s.seen && !seen.has(s.latestId))");
    expect(PHONE).toContain("bubbles.filter((b) => !b.seen && !watchedOnThisPhone(b.latestId))");
  });

  it("Home shows it in place of the plain row", () => {
    const home = code("src/app/(app)/home/page.tsx");
    expect(home).toContain("<SinceLastNight shows={shows}");
    expect(home).not.toContain("<ShowsRow");
    expect(code("apps/mobile/app/(tabs)/home.tsx")).toContain('night.phase === "folded" && (');
  });
});
