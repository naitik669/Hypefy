import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { SHEEN_WEDGES, SPIN_MS, discGeometry, wedgePath } from "../apps/mobile/src/music/disc";

/**
 * The reel's sound disc and its card on the phone (18 Dec 2026): the web's
 * ShotSound/SoundBox and ShotSoundMenu. The disc's measures are driven
 * against the web's formulas; the card, the reel's wiring and Not
 * interested are read as text with comments stripped.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const WEB_BOX = code("src/components/music/SoundBox.tsx");
const DISC = code("apps/mobile/src/music/SoundDisc.tsx");
const CARD = code("apps/mobile/src/shots/SoundCard.tsx");
const REEL = code("apps/mobile/app/(tabs)/shots.tsx");
const SAFETY = code("apps/mobile/src/safety/SafetyMenu.tsx");

describe("the disc's measures are the web's", () => {
  it("at the rail's 44 and the card's 84", () => {
    expect(discGeometry(44)).toEqual({ radius: 13, inset: 3, disc: 38, hub: 14 });
    expect(discGeometry(84)).toEqual({ radius: 25, inset: 6, disc: 72, hub: 27 });
  });
  it("and never less than 2 of sleeve round a small disc", () => {
    expect(discGeometry(20).inset).toBe(2);
  });
  it("and the web still works them out that way", () => {
    expect(WEB_BOX).toContain("const radius = Math.round(size * 0.3);");
    expect(WEB_BOX).toContain("const inset = Math.max(2, Math.round(size * 0.07));");
    expect(WEB_BOX).toContain("const hub = Math.round((size - inset * 2) * 0.38);");
    expect(WEB_BOX).toContain("animate-[spin_3600ms_linear_infinite]");
    expect(SPIN_MS).toBe(3600);
  });
  it("the sheen falls where the web's conic bands do", () => {
    const start = 20 / 360;
    for (const w of SHEEN_WEDGES) {
      const a = w.from - start;
      const b = w.to - start;
      const inFirst = a >= 0.08 - 1e-9 && b <= 0.26 + 1e-9;
      const inSecond = a >= 0.5 - 1e-9 && b <= 0.74 + 1e-9;
      expect(inFirst || inSecond, `${a}-${b}`).toBe(true);
    }
    expect(WEB_BOX).toContain("conic-gradient(from 20deg, transparent 0 8%");
  });
  it("a wedge starts at the centre and sweeps clockwise from the top", () => {
    expect(wedgePath(22, 19, 0, 0.25)).toBe("M22 22 L22 3 A19 19 0 0 1 41 22 Z");
    expect(wedgePath(22, 19, 0, 0.75)).toContain(" 0 1 1 ");
  });
  it("the notch is core's, the web's own outline", () => {
    expect(DISC).toMatch(/import \{ notchPath, NOTCH_DOTS \} from "@hypefy\/core\/sound-disc";/);
    expect(DISC).toMatch(/\{notched \? <Path d=\{notchPath\(44\)\} \/> :/);
    expect(DISC).toMatch(/<AnimatedG rotation=\{rotation\} originX=\{c\} originY=\{c\}>/);
  });
  it("turns with the Shot, and not when motion is reduced", () => {
    expect(DISC).toMatch(/if \(!spinning \|\| still\) return;/);
  });
});

describe("the rail and the card", () => {
  it("the rail ends in the disc, which opens the card; there is no ⋯ left", () => {
    expect(REEL).toMatch(/<SoundDisc track=\{sound\} spinning=\{active && !paused\} onPress=\{openCard\} expanded=\{cardOpen\} \/>/);
    expect(REEL).not.toMatch(/MoreHorizontal/);
    expect(REEL).toMatch(/const sound = parseTrack\(shot\.track\) \?\? originalTrackFor\(shot\);/);
  });

  it("opening it asks whether the sound is kept; a refusal draws no bookmark", () => {
    expect(REEL).toMatch(/soundSaveState\(supabase as never, viewerId, sound\)\.then\(setSoundSaved, \(\) => setSoundSaved\(undefined\)\)/);
    expect(REEL).toMatch(/saved=\{viewerId \? soundSaved : undefined\}/);
    expect(CARD).toMatch(/\{saved !== undefined && actions\.onToggleSave && \(/);
  });

  it("a refused save puts the bookmark back", () => {
    expect(REEL).toMatch(/if \(!ok\) \{\s*setSoundSaved\(was\);\s*say\("Couldn't update that\. Try again\.", "error"\);/);
  });

  it("Open sound and the disc on the card go to the sound page", () => {
    expect(REEL).toMatch(/onOpenSound: \(\) => router\.push\(\{ pathname: "\/sound\/\[trackId\]", params: \{ trackId: sound\.id \} \}\)/);
    expect(CARD).toMatch(/<SoundDisc track=\{track\} size=\{84\} spinning notched=\{false\} onPress=\{run\(actions\.onOpenSound\)\} \/>/);
  });

  // 18 Dec 2026: the owner's rows are ported, so the second page opens on
  // Share and goes on to "Your Shot" (tests/mobile-shot-owner.test.ts).
  it("your own Shot: no Not interested, Mute or Report, and a second page that opens on Share", () => {
    expect(CARD).toMatch(/\{!isOwner && <MenuIcon icon=\{EyeOff\} label="Not interested"/);
    expect(CARD).toMatch(/\{!isOwner && \(\s*<>\s*<MenuIcon icon=\{UserMinus\}[\s\S]*?label="Report Shot"/);
    expect(CARD).toMatch(/\{isOwner \? \(\s*<>\s*<MoreGroup title="Share">/);
    expect(REEL).toMatch(/const isOwner = !!viewerId && viewerId === shot\.user_id;/);
  });

  it("someone else's: This Shot and the person, with the web's rows", () => {
    for (const row of ['label="Not interested"', 'label="Send in a chat"', 'label="Copy link"', 'label="Report Shot" danger', 'label="Mute" hint="They won\'t know"', 'label="Report account"', 'label="Block" danger']) {
      expect(CARD).toContain(row);
    }
    expect(CARD).toMatch(/<MoreGroup title="This Shot">/);
    expect(CARD).toMatch(/<MoreGroup title=\{who\} face=\{face\}>/);
  });

  // The bookmark is the one action that stays: it flips in place, as the web's.
  it("every row that leaves the card closes it first", () => {
    expect(CARD).toMatch(/const run = \(fn: \(\) => void\) => \(\) => \{\s*onClose\(\);\s*fn\(\);\s*\};/);
    const rows = [...CARD.matchAll(/onPress=\{([^}]*)\}/g)].map((m) => m[1]);
    // Not these: the bookmark stays in the card, and (18 Dec 2026) the
    // owner's Showcase and Archive are closed by the reel once they have
    // gone through, as the web's are (tests/mobile-shot-owner.test.ts).
    const stays = ["actions.onToggleSave", "actions.onToggleShowcase", "actions.onArchive"];
    const leaving = rows.filter((r) => r.includes("actions.") && !stays.includes(r));
    expect(leaving.length).toBeGreaterThan(8);
    for (const r of leaving) expect(r, r).toMatch(/^run\(actions\.\w+\)$/);
  });

  it("Report and Block open the safety sheet straight at their step", () => {
    expect(REEL).toMatch(/onReportAccount: \(\) => setSafety\(\{ start: "report", profile: true \}\)/);
    expect(REEL).toMatch(/startAt=\{safety\.start\}/);
    expect(SAFETY).toMatch(/const \[step, setStep\] = useState<Step>\(startAt\);/);
    expect(SAFETY).toMatch(/onClose\(\);\s*setStep\(startAt\);/);
  });

  it("Copy link copies the open /shots/ link; Mute takes their Shots off the reel", () => {
    expect(REEL).toMatch(/await Clipboard\.setStringAsync\(shotLink\(shot\.id\)\);/);
    expect(REEL).toMatch(/if \(await muteUser\(supabase as never, shot\.user_id\)\) \{\s*say\(QUIET_COPY\.muted\(who\), "success"\);\s*onBlocked\(shot\.user_id\);/);
  });
});

describe("Not interested (core shot-dismiss)", () => {
  it("off the reel now, the hide held for Undo's window and flushed when the screen goes", () => {
    expect(REEL).toMatch(/data=\{withoutDismissed\(startAt\(shots, start\), dismissed\)\}/);
    expect(REEL).toMatch(/hide: \(\) => hideContent\(supabase as never, "shot", id\)/);
    expect(REEL).toMatch(/unhide: \(\) => unhideContent\(supabase as never, viewerId, "shot", id\)/);
    expect(REEL).toMatch(/const h = undoable\(async \(\) => \{\s*held\.delete\(h\);\s*setUndo\(null\);\s*await commit\(\);/);
    expect(REEL).toMatch(/useEffect\(\(\) => \(\) => held\.forEach\(\(h\) => h\.flush\(\)\), \[held\]\);/);
  });
  it("the strip says the web's words and Undo puts it back", () => {
    // 18 Dec 2026: the strip carries Delete's words too, so its text is the Undo's own.
    expect(REEL).toMatch(/text: QUIET_COPY\.shotRemoved,/);
    expect(REEL).toMatch(/\{undo\.text\}/);
    expect(REEL).toMatch(/<Pressable accessibilityRole="button" hitSlop=\{8\} onPress=\{undo\.run\}>/);
    expect(REEL).toMatch(/failed: \(\) => say\(QUIET_COPY\.shotHideFailed, "error"\)/);
  });
});
