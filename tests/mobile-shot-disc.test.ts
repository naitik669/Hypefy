import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { NOTCH_DOTS } from "../packages/core/src/sound-disc";
import { SPIN_MS, discGeometry, notchSlices, restOfTurn } from "../apps/mobile/src/music/disc";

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
  // 25 Dec 2026: the sheen was hand-made SVG wedges in flat colour. It is now a
  // picture of the web's own gradient, so it is read pixel by pixel here.
  it("the sheen picture is the web's conic gradient, stop for stop", async () => {
    expect(WEB_BOX).toContain(
      "conic-gradient(from 20deg, transparent 0 8%, rgba(150,255,230,0.42) 13%, rgba(255,160,240,0.42) 19%, transparent 26% 50%, rgba(150,210,255,0.38) 60%, rgba(255,240,160,0.38) 67%, transparent 74%)",
    );
    const { data, info: png } = await sharp("apps/mobile/assets/shots/disc-sheen.png").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (turn: number, r = 0.7) => {
      const a = (turn + 20 / 360) * 2 * Math.PI;
      const x = Math.floor(png.width / 2 + Math.sin(a) * r * (png.width / 2));
      const y = Math.floor(png.height / 2 - Math.cos(a) * r * (png.height / 2));
      const i = (y * png.width + x) * 4;
      return [...data.subarray(i, i + 4)];
    };
    const near = (turn: number, want: number[]) =>
      at(turn).forEach((v, i) => expect(Math.abs(v - want[i]), `${turn}: ${at(turn)}`).toBeLessThan(14));
    near(0.13, [150, 255, 230, 107]);
    near(0.19, [255, 160, 240, 107]);
    near(0.6, [150, 210, 255, 97]);
    near(0.67, [255, 240, 160, 97]);
    for (const clear of [0.04, 0.3, 0.45, 0.8, 0.95]) expect(at(clear)[3], String(clear)).toBe(0);
  });
  it("a pause is carried on from, at the same speed, then whole turns", () => {
    expect(restOfTurn(0)).toEqual({ from: 0, ms: 3600 });
    expect(restOfTurn(0.75)).toEqual({ from: 0.75, ms: 900 });
    expect(restOfTurn(1)).toEqual({ from: 0, ms: 3600 });
    expect(DISC).toMatch(/duration: rest\.ms/);
    expect(DISC).not.toMatch(/useNativeDriver: false/);
  });
  it("the art shows everywhere on the sleeve but the notch, with no overlap", () => {
    const s = notchSlices(44);
    const over = (x: number, y: number) =>
      s.filter((r) => x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height).length;
    for (let x = 0.5; x < 44; x++)
      for (let y = 0.5; y < 44; y++) expect(over(x, y), `${x},${y}`).toBe(y > 34 && x > 12 && x < 32 ? 0 : 1);
    for (const x of NOTCH_DOTS) expect(over(x, 39.5)).toBe(0);
    expect(notchSlices(88)[0]).toEqual({ left: 0, top: 0, width: 88, height: 68 });
  });
  it("the notch is core's, the web's own outline", () => {
    expect(DISC).toMatch(/import \{ notchPath, NOTCH_DOTS \} from "@hypefy\/core\/sound-disc";/);
    expect(DISC).toMatch(/\{notched \? <Path d=\{notchPath\(size\)\} \/> :/);
  });
  it("turns with the Shot, and not when motion is reduced", () => {
    expect(DISC).toMatch(/if \(!spinning \|\| still\) return;/);
  });
});

describe("the rail and the card", () => {
  it("the rail ends in the disc, which opens the card; there is no ⋯ left", () => {
    // 25 Dec 2026: inside SoundRoll now, which unrolls the song's name beside it (web ShotSound).
    expect(REEL).toMatch(/<SoundRoll track=\{sound\} playing=\{running\} active=\{active\} onPress=\{openCard\} expanded=\{cardOpen\} \/>/);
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
    // 25 Dec 2026: through the reel's slides, which add the two cards (tests/mobile-shot-ends).
    expect(REEL).toMatch(/items: startAt\(shots, start\)/);
    expect(REEL).toMatch(/withoutDismissed\(order\.items, dismissed\)/);
    expect(REEL).toMatch(/reelSlides\(shown, [\s\S]*data=\{slides\}/);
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
