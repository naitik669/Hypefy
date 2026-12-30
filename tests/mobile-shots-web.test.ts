import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { reelProgress } from "../apps/mobile/src/shots/load";

/*
 * The phone's Shots reel, held to the web's ReelCard (src/components/shots/
 * ReelsFeed.tsx) value by value, 14 Dec 2026. Naitik's first device report
 * was that the app looks "extremely different" from the web; this is the
 * Shots screen's half of answering that.
 *
 * JSX and styles cannot be run here, so those are read as text with
 * comments stripped. reelProgress can be run, so it is.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function styleBlock(src: string, key: string): string {
  const m = src.match(new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`));
  return m ? m[1] : "";
}

const WEB = code("src/components/shots/ReelsFeed.tsx");
const PHONE = code("apps/mobile/app/(tabs)/shots.tsx");
/** Only the Reel, so a value elsewhere in the file cannot satisfy a check. */
const REEL = PHONE.slice(PHONE.indexOf("function Reel({"), PHONE.indexOf("function RailButton({"));

describe("the action rail", () => {
  it("sits where the web's does: bottom-6 right-3, gap-2", () => {
    expect(WEB).toContain(`className="absolute bottom-6 right-3 z-30 flex flex-col items-center gap-2`);
    const rail = styleBlock(PHONE, "rail");
    expect(rail).toMatch(/right: 12,/);
    expect(rail).toMatch(/bottom: 24,/);
    expect(rail).toMatch(/gap: 8, zIndex: 30 /);
  });

  it("each button is the web's RailButton: min-h-11, gap-0.5, an 11px bold count", () => {
    expect(WEB).toContain(`className="flex min-h-11 flex-col items-center justify-center gap-0.5`);
    expect(WEB).toContain(`<span className="text-[11px] font-bold tabular-nums leading-none text-white drop-shadow">`);
    expect(styleBlock(PHONE, "railItem")).toMatch(/minHeight: 44,.*gap: 2 /);
    const count = styleBlock(PHONE, "railCount");
    expect(count).toMatch(/fontFamily: family\.bold, fontSize: 11, lineHeight: 11,/);
  });

  it("draws a count only when there is one, as the web's count > 0 ? … : undefined", () => {
    expect(WEB).toContain(`count={shows.hypes && hypeCount > 0 ? formatCount(hypeCount) : undefined}`);
    expect(PHONE).toMatch(/const shown = count && count > 0 \? formatCount\(count\) : null;/);
    expect(PHONE).toMatch(/\{shown \? <Text style=\{styles\.railCount\}>\{shown\}<\/Text> : null\}/);
  });

  it("has the web's five actions in the web's order, at the web's sizes", () => {
    const web = WEB.slice(WEB.indexOf("data-shot-actions"), WEB.indexOf("<ShotSound"));
    const order = (src: string, marks: string[]) => marks.map((m) => src.indexOf(m));
    const webAt = order(web, ["<HypeIcon\n              size={29}", "<CommentIcon size={28}", "<ShareIcon size={27}", "<RehypeIcon size={28}", "<Bookmark\n            size={28}"]);
    expect(webAt.every((i) => i >= 0), String(webAt)).toBe(true);
    expect([...webAt].sort((a, b) => a - b)).toEqual(webAt);

    // 18 Dec 2026: the rail ends in the sound disc, as the web's (ShotSound), not a ⋯.
    const rail = REEL.slice(REEL.indexOf("<View style={[styles.rail, "), REEL.indexOf("<SoundCard"));
    const phoneAt = order(rail, ["<HypeStar size={29}", "<CommentIcon size={28}", "<ShareIcon size={27}", "<RehypeIcon size={28}", "<Bookmark size={28}", "<SoundRoll"]);
    expect(phoneAt.every((i) => i >= 0), String(phoneAt)).toBe(true);
    expect([...phoneAt].sort((a, b) => a - b)).toEqual(phoneAt);
  });

  it("a saved Shot's bookmark is the accent, filled; a hyped Shot's star is the hype colour, filled", () => {
    expect(WEB).toMatch(/className=\{saved \? "text-accent" : "text-white"\}\s*fill=\{saved \? "currentColor" : "none"\}/);
    expect(REEL).toMatch(/<Bookmark size=\{28\} color=\{saved \? palette\.accent : "#ffffff"\} fill=\{saved \? palette\.accent : "none"\} \/>/);
    expect(REEL).toMatch(/<HypeStar size=\{29\} hyped=\{hype\.state\.hyped\} color="#ffffff" fx=\{fx\} \/>/);
    expect(code("apps/mobile/src/feed/HypeFx.tsx")).toMatch(/color=\{hyped \? palette\.hype : color\} fill=\{hyped \? palette\.hype : "none"\}/);
  });
});

describe("the writes behind the new buttons", () => {
  it("rehype writes a Shot rehype, with the web's rollback", () => {
    expect(WEB).toMatch(/setRehype\(supabase as never, currentUserId, "shot", reel\.id, !prev,/);
    const body = REEL.slice(REEL.indexOf("async function toggleRehype"), REEL.indexOf("async function persistSave"));
    // The person whose rehype brought it into the reel is credited, as on the web.
    expect(WEB).toMatch(/!prev, prev \? null : \(reel\._rehypedById \?\? null\)\)/);
    expect(body).toMatch(
      /setRehype\(\s*supabase as never,\s*viewerId,\s*"shot",\s*shot\.id,\s*!prev,(?:\s*\/\/[^\n]*)?\s*prev \? null : \(shot\._rehypedById \?\? null\),?\s*\)/,
    );
    expect(body).toMatch(/setRehypedState\(prev\);\s*setRehypeCount\(prevCount\);/);
  });

  it("save writes saved_shots through setShotSaved and puts the mark back when refused", () => {
    const body = REEL.slice(REEL.indexOf("async function persistSave"), REEL.indexOf("const profile = shot.profiles"));
    expect(body).toMatch(/const ok = await setShotSaved\(supabase as never, viewerId, shot\.id, next\);/);
    expect(body).toMatch(/if \(!ok\) \{\s*setSavedState\(!next\);\s*say\(/);
  });

  // 15 Dec 2026: Share opens the web's Send to sheet now, not the system
  // sheet straight away; the system sheet is its "More" (mobile-share-sheet).
  it("share opens the Send to sheet for this Shot", () => {
    // 25 Dec 2026: from a tap; a hold raises the row of faces (mobile-shot-holds).
    expect(REEL).toMatch(/<HoldButton label="Share"[^>]*\{\.\.\.quickShare\.press\}/);
    expect(REEL).toMatch(/onOpenSheet: \(\) => setShareOpen\(true\)/);
    expect(REEL).toMatch(/\{shareOpen && <ShareSheet open=\{shareOpen\} onClose=\{\(\) => setShareOpen\(false\)\} kind="shot" id=\{shot\.id\} \/>\}/);
  });

  it("the reel hands each Shot what you had already saved and rehyped", () => {
    expect(PHONE).toMatch(/savedAtFirst=\{viewer\.saved\.has\(item\.id\)\}/);
    expect(PHONE).toMatch(/rehypedAtFirst=\{viewer\.rehyped\.has\(item\.id\)\}/);
    expect(REEL).toMatch(/useState\(savedAtFirst\)/);
    expect(REEL).toMatch(/useState\(rehypedAtFirst\)/);
  });
});

describe("the rest of the card", () => {
  it("the scrim: the bottom two thirds, black 70% to 10% to clear", () => {
    expect(WEB).toContain(`absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/70 via-black/10 to-transparent`);
    expect(styleBlock(PHONE, "scrim")).toMatch(/bottom: 0, height: "66\.67%"/);
    expect(REEL).toMatch(/<Stop offset="0" stopColor="#000000" stopOpacity=\{0\.7\} \/>\s*<Stop offset="0\.5" stopColor="#000000" stopOpacity=\{0\.1\} \/>\s*<Stop offset="1" stopColor="#000000" stopOpacity=\{0\} \/>/);
  });

  it("back at the top left and mute at the top right: 36px black/40 circles, 1rem under the notch", () => {
    expect(WEB).toContain(`className="absolute left-3 top-[calc(1rem+var(--sat))] z-20 flex h-9 w-9 items-center justify-center rounded-full bg-black/40`);
    expect(WEB).toContain(`className="absolute right-3 top-[calc(1rem+var(--sat))] z-20 flex h-9 w-9 items-center justify-center rounded-full bg-black/40`);
    expect(styleBlock(PHONE, "roundButton")).toMatch(/width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba\(0, 0, 0, 0\.4\)"/);
    expect(REEL).toMatch(/style=\{\[styles\.roundButton, \{ left: 12, top: topInset \+ 16 \}\]\}/);
    expect(REEL).toMatch(/style=\{\[styles\.roundButton, \{ right: 12, top: topInset \+ 16 \}\]\}/);
    expect(REEL).toMatch(/<ChevronLeft size=\{22\}/);
    expect(REEL).toMatch(/\{muted \? <VolumeX size=\{18\} color="#ffffff" \/> : <Volume2 size=\{18\} color="#ffffff" \/>\}/);
  });

  it("sound is on to start and one switch serves the whole reel, as the web's", () => {
    expect(WEB).toMatch(/const \[muted, setMuted\] = useState\(false\);/);
    expect(PHONE).toMatch(/const \[muted, setMuted\] = useState\(false\);/);
    expect(PHONE).toMatch(/muted=\{muted\}/);
    // 18 Dec 2026: the switch now goes through the Shot's mix (shots/song), which mutes clip and song together.
    expect(REEL).toMatch(/shotMix\(shot, \{ onScreen: active, playing: running, muted \}\)/);
    expect(REEL).toMatch(/useEffect\(\(\) => \{\s*setSound\(player, mix\.clipMuted, mix\.clipVolume\);\s*\}, \[mix\.clipMuted, mix\.clipVolume, player\]\);/);
  });

  it("the words: p-4 pr-16 gap-2, a 38 avatar gap-2.5 from the @handle, a one-line caption", () => {
    expect(WEB).toContain(`className="absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 p-4 pr-16`);
    expect(WEB).toMatch(/className="flex items-center gap-2\.5"\s*>\s*<Avatar\s*name=\{name\}\s*hue=\{hue\}\s*size=\{38\}/);
    expect(WEB).toContain(`clampClass="line-clamp-1"`);
    expect(styleBlock(PHONE, "words")).toMatch(/padding: 16, paddingRight: 64, gap: 8 /);
    expect(styleBlock(PHONE, "author")).toMatch(/gap: 10,/);
    expect(REEL).toMatch(/<Avatar name=\{name\} hue=\{profile\?\.avatar_hue \?\? 200\} size=\{38\}/);
    expect(REEL).toMatch(/numberOfLines=\{captionOpen \? undefined : 1\}/);
    expect(REEL).toMatch(/\{captionOpen \? "less" : "more"\}/);
  });

  it("a tap pauses or plays, and the glyph shows for 1.2s then fades over 0.5s", () => {
    expect(WEB).toMatch(/setIconShown\(false\);\s*iconTimer\.current = null;\s*\}, 1200\);/);
    expect(WEB).toContain(`flex h-16 w-16 items-center justify-center rounded-full bg-black/40`);
    expect(REEL).toMatch(/Animated\.timing\(icon, \{ toValue: 0, delay: 1200, duration: 500,/);
    expect(styleBlock(PHONE, "playMark")).toMatch(/width: 64, height: 64, borderRadius: 32, backgroundColor: "rgba\(0, 0, 0, 0\.4\)"/);
    expect(PHONE).toMatch(/onTogglePause=\{\(\) => setPausedId\(\(p\) => \(p === item\.id \? null : item\.id\)\)\}/);
  });

  it("a swipe to another Shot clears the pause, so the next one plays", () => {
    expect(PHONE).toMatch(/setCurrent\(first\.index\);\s*setPausedId\(null\);/);
  });

  it("the progress line: 3px of accent on white/15 along the bottom", () => {
    expect(WEB).toMatch(/const PROGRESS_H = 3;/);
    expect(WEB).toContain(`scrubbing ? "bg-white/30" : "bg-white/15"`);
    // 25 Dec 2026: its own file now, since it can be dragged (tests/mobile-shot-play).
    const LINE = code("apps/mobile/src/shots/ReelLine.tsx");
    expect(LINE).toMatch(/const LINE = 3;/);
    expect(LINE).toMatch(/const height = held \? LINE \* 3 : LINE;/);
    expect(styleBlock(LINE, "track")).toMatch(/bottom: 0,.*backgroundColor: "rgba\(255, 255, 255, 0\.15\)"/);
    expect(styleBlock(LINE, "fill")).toMatch(/backgroundColor: palette\.accent/);
    expect(LINE).toMatch(/const p = reelProgress\(player\.currentTime, start, to\);\s*at\.setValue\(p\);/);
  });
});

describe("reelProgress", () => {
  it("is the share of the trim window played", () => {
    expect(reelProgress(5, 0, 10)).toBe(0.5);
    expect(reelProgress(4, 2, 6)).toBe(0.5);
  });
  it("is held between 0 and 1", () => {
    expect(reelProgress(1, 2, 6)).toBe(0);
    expect(reelProgress(9, 2, 6)).toBe(1);
  });
  it("is 0 before the length is known", () => {
    expect(reelProgress(3, 0, 0)).toBe(0);
    expect(reelProgress(3, 0, NaN)).toBe(0);
  });
});
