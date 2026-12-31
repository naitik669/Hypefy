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
  // Look B, 31 Dec 2026.
  it("sits where the web's does: bottom-3.5 right-2, gap-2", () => {
    expect(WEB).toContain(`className="absolute bottom-3.5 right-2 z-30 flex flex-col items-center gap-2`);
    expect(styleBlock(PHONE, "rail")).toMatch(/right: 8, bottom: 14,.*gap: 8, zIndex: 30 /);
    expect(WEB).toContain("flex w-12 flex-col items-center gap-1.5");
    expect(styleBlock(PHONE, "actions")).toMatch(/width: 48,.*gap: 6 /);
  });

  it("on a bright clip the buttons get the same dark case, which ends above the disc", () => {
    expect(WEB).toMatch(/\$\{tone\.bright \? "rounded-2xl bg-\[rgba\(10,10,10,0\.72\)\] py-1/);
    expect(REEL).toMatch(/style=\{\[styles\.actions, tone\.bright && styles\.case\]\}/);
    expect(styleBlock(PHONE, "case")).toMatch(/borderRadius: 16, paddingVertical: 4, backgroundColor: "rgba\(10, 10, 10, 0\.72\)"/);
    expect(REEL.slice(REEL.indexOf("styles.case"), REEL.indexOf("<SoundDisc"))).toMatch(/<\/HoldButton>\s*<\/View>\s*$/);
    expect(WEB.slice(WEB.indexOf("data-shot-case"), WEB.indexOf("<SoundBox"))).toMatch(/<\/button>\s*<\/div>\s*$/);
  });

  it("each button is the web's RailButton: min-h-11, 3px, a 13px bold count in the icon's own colour", () => {
    expect(WEB).toContain(`className="flex min-h-11 min-w-11 flex-col items-center justify-center gap-[3px]`);
    expect(WEB).toContain(`const RAIL_COUNT = "text-[13px] font-bold leading-[15px]`);
    expect(styleBlock(PHONE, "railItem")).toMatch(/minHeight: 44, minWidth: 44,.*gap: 3 /);
    expect(styleBlock(PHONE, "railCount")).toMatch(/fontFamily: family\.bold, fontSize: 13, lineHeight: 15,/);
    expect(WEB).toContain(`tint={hyped ? "text-hype" : undefined}`);
    expect(WEB).toContain(`tint={rehyped ? "text-accent" : undefined}`);
    expect(REEL).toContain("tint={hype.state.hyped ? palette.hype : undefined}");
    expect(REEL).toContain("tint={rehyped ? palette.accent : undefined}");
  });

  it("draws a count only when there is one, as the web's count > 0 ? … : undefined", () => {
    expect(WEB).toContain(`count={shows.hypes && hypeCount > 0 ? formatCount(hypeCount) : undefined}`);
    expect(PHONE).toMatch(/const shown = count && count > 0 \? formatCount\(count\) : null;/);
    expect(PHONE).toMatch(/\{shown \? <Text style=\{\[styles\.railCount, tint \? \{ color: tint \} : null\]\}>\{shown\}<\/Text> : null\}/);
  });

  it("counts shares unless the author hides them, and both clients ask for the number", () => {
    expect(WEB).toContain("{shows.shares && shareCount > 0 && <span");
    expect(REEL).toMatch(/const shares = shows\.shares && \(shot\.share_count \?\? 0\) > 0 \?/);
    expect(REEL).toMatch(/\{shares \? <Text style=\{styles\.railCount\}>\{shares\}<\/Text> : null\}/);
    for (const p of ["src/components/shots/ReelsFeed.tsx", "src/app/(app)/shots/page.tsx", "src/app/(app)/shots/[shotId]/page.tsx", "apps/mobile/src/shots/load.ts"])
      expect(code(p), p).toMatch(/repost_count, share_count, duration_secs/);
  });

  it("has the web's five actions in the web's order, at the web's sizes", () => {
    const web = WEB.slice(WEB.indexOf("data-shot-actions"), WEB.indexOf("<SoundBox"));
    const order = (src: string, marks: string[]) => marks.map((m) => src.indexOf(m));
    const webAt = order(web, ["<HypeIcon\n              size={29}", "<CommentIcon size={28}", "<ShareIcon size={27}", "<RehypeIcon size={28}", "<Bookmark\n            size={28}"]);
    expect(webAt.every((i) => i >= 0), String(webAt)).toBe(true);
    expect([...webAt].sort((a, b) => a - b)).toEqual(webAt);

    // 18 Dec 2026: the rail ends in the sound disc, as the web's, not a ⋯.
    const rail = REEL.slice(REEL.indexOf("<View style={[styles.rail, "), REEL.indexOf("<SoundCard"));
    const phoneAt = order(rail, ["<HypeStar size={29}", "<CommentIcon size={28}", "<ShareIcon size={27}", "<RehypeIcon size={28}", "<Bookmark size={28}", "<SoundDisc"]);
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
    expect(REEL).toMatch(/<HoldButton label=\{shares \? `Share, \$\{shares\}` : "Share"\}[^>]*\{\.\.\.quickShare\.press\}/);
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
  it("the clip is 9:16 from the top on both, over its own tone, with core's shade on it", () => {
    expect(WEB).toContain(`const CLIP_BOX = "inset-x-0 aspect-[9/16] h-auto max-h-full w-full"`);
    expect(REEL).toMatch(/const clip = clipHeight\(width, height\);/);
    expect(REEL).toMatch(/style=\{\[styles\.clip, \{ height: clip \}\]\}/);
    expect(REEL).toMatch(/backgroundColor: talking \? "#000000" : tone\.dark/);
    // The numbers have one home, so the two cannot drift.
    const shade = code("apps/mobile/src/shots/ShotShade.tsx");
    expect(shade).toMatch(/const \{ foot, top, side, melt \} = SHADE;/);
    for (const part of ["SHADE.melt", "SHADE.top.from", "SHADE.side.from", "SHADE.foot.stops", "SHADE.foot.openHeight"]) expect(WEB, part).toContain(part);
  });

  it("mute, and Back only on a Shot opened from somewhere: 40px dark squares", () => {
    const chip = "flex h-10 w-10 items-center justify-center rounded-[14px] bg-[rgba(10,10,10,0.52)]";
    expect(WEB).toContain(`absolute left-3 top-[calc(0.75rem+var(--sat))] z-20 ${chip}`);
    expect(WEB).toContain(`absolute right-3 top-[calc(0.75rem+var(--sat))] z-20 ${chip}`);
    expect(styleBlock(PHONE, "chip")).toMatch(/width: 40, height: 40, borderRadius: 14, backgroundColor: "rgba\(10, 10, 10, 0\.52\)"/);
    expect(REEL).toMatch(/style=\{\[styles\.chip, \{ left: 12, top: topInset \+ 12 \}\]\}/);
    expect(REEL).toMatch(/style=\{\[styles\.chip, \{ right: 12, top: topInset \+ 12 \}\]\}/);
    expect(WEB).toMatch(/onBack=\{remember \? undefined : \(\) => safeBack\(router\)\}/);
    expect(WEB).toMatch(/\{onBack && \(\s*<button\s*type="button"\s*onClick=\{onBack\}\s*aria-label="Go back"/);
    expect(PHONE).toMatch(/onBack=\{start \? goBack : undefined\}/);
    expect(REEL).toMatch(/\{onBack && \(\s*<Pressable\s*accessibilityRole="button"\s*accessibilityLabel="Go back"/);
  });

  it("sound is on to start and one switch serves the whole reel, as the web's", () => {
    expect(WEB).toMatch(/const \[muted, setMuted\] = useState\(false\);/);
    expect(PHONE).toMatch(/const \[muted, setMuted\] = useState\(false\);/);
    expect(PHONE).toMatch(/muted=\{muted\}/);
    // 18 Dec 2026: the switch now goes through the Shot's mix (shots/song), which mutes clip and song together.
    expect(REEL).toMatch(/shotMix\(shot, \{ onScreen: active, playing: running, muted \}\)/);
    expect(REEL).toMatch(/useEffect\(\(\) => \{\s*setSound\(player, mix\.clipMuted, mix\.clipVolume\);\s*\}, \[mix\.clipMuted, mix\.clipVolume, player\]\);/);
  });

  it("the words: a 36 avatar, a 15px handle, Follow beside it, then one line", () => {
    expect(WEB).toContain(`inset-x-0 bottom-0 z-[31] flex flex-col gap-1.5 pb-[18px] pl-4 pr-[72px]`);
    expect(WEB).toMatch(/<Avatar\s*name=\{name\}\s*hue=\{hue\}\s*size=\{36\}/);
    expect(styleBlock(PHONE, "words")).toMatch(/paddingLeft: 16, paddingRight: 72, paddingBottom: 18, gap: 6 /);
    expect(styleBlock(PHONE, "author")).toMatch(/gap: 10 /);
    expect(styleBlock(PHONE, "handle")).toMatch(/fontSize: 15,/);
    expect(REEL).toMatch(/<Avatar name=\{name\} hue=\{profile\?\.avatar_hue \?\? 200\} size=\{36\}/);
    expect(REEL).toMatch(/\{viewerId && !isOwner \? <ShotFollow me=\{viewerId\} authorId=\{shot\.user_id\} active=\{active\} \/> : null\}/);
    for (const [src, on] of [[WEB, "isActive"], [REEL, "active"]] as const)
      expect(src).toContain(`<ShotLine caption={caption} track={sound} active={${on}} open={captionOpen} onOpen={setCaptionOpen} />`);
  });

  it("on the web the words lie over the seek strip but take no presses themselves", () => {
    // `more` sat under the strip's 28px and could not be pressed at all.
    expect(WEB).toMatch(/data-shot-words\s*className="pointer-events-none absolute inset-x-0 bottom-0 z-\[31\]/);
    expect(WEB).toContain(`pointer-events-none absolute inset-x-0 z-30 lg:inset-x-7`);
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

  it("the progress line: 3px of accent on white/26 along the bottom", () => {
    expect(WEB).toMatch(/const PROGRESS_H = 3;/);
    expect(WEB).toContain(`scrubbing ? "bg-white/40" : "bg-white/[0.26]"`);
    // 25 Dec 2026: its own file now, since it can be dragged (tests/mobile-shot-play).
    const LINE = code("apps/mobile/src/shots/ReelLine.tsx");
    expect(LINE).toMatch(/const LINE = 3;/);
    expect(LINE).toMatch(/const height = held \? LINE \* 3 : LINE;/);
    expect(styleBlock(LINE, "track")).toMatch(/bottom: 0,.*backgroundColor: "rgba\(255, 255, 255, 0\.26\)"/);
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
