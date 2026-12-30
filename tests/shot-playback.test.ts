import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULT_CLIP_UNDER_SONG, clipVolumeToStore, shotSound, windowSeek } from "@hypefy/core/shot-playback";

/**
 * The caption screen is the preview of a Shot, so it has to play the way the
 * Shots feed plays it: only the trimmed window, and with a song, the song
 * instead of the clip's own sound. It looped the whole file with the clip's
 * sound and never played the song, so you only heard your Shot once it was
 * live.
 */

describe("shotSound: who is audible, and how loud the clip is", () => {
  // Changed 3 Dec: a song used to silence the clip outright. Now the clip
  // plays under the song at its stored level; a Shot with none stored was
  // made before the mix and keeps the old rule.
  it("with a song and a level, both play: the clip at that level", () => {
    expect(shotSound({ hasSong: true, muted: false, clipVolume: 0.5 })).toEqual({ clipMuted: false, songAudible: true, clipVolume: 0.5 });
  });

  it("with a song and no level (a Shot from before the mix), the clip is silent as it was", () => {
    expect(shotSound({ hasSong: true, muted: false })).toEqual({ clipMuted: true, songAudible: true, clipVolume: 0 });
    expect(shotSound({ hasSong: true, muted: false, clipVolume: null })).toEqual({ clipMuted: true, songAudible: true, clipVolume: 0 });
  });

  it("a level of 0 is song only", () => {
    expect(shotSound({ hasSong: true, muted: false, clipVolume: 0 }).clipMuted).toBe(true);
  });

  it("a level out of range or of the wrong kind is no level, never a louder clip", () => {
    expect(shotSound({ hasSong: true, muted: false, clipVolume: 3 }).clipVolume).toBe(0);
    expect(shotSound({ hasSong: true, muted: false, clipVolume: "0.5" }).clipVolume).toBe(0);
  });

  it("without a song, the clip is heard at full whatever is stored", () => {
    expect(shotSound({ hasSong: false, muted: false })).toEqual({ clipMuted: false, songAudible: false, clipVolume: 1 });
    expect(shotSound({ hasSong: false, muted: false, clipVolume: 0.2 }).clipVolume).toBe(1);
  });

  it("muted silences both", () => {
    expect(shotSound({ hasSong: true, muted: true, clipVolume: 0.5 })).toMatchObject({ clipMuted: true, songAudible: false });
    expect(shotSound({ hasSong: false, muted: true })).toMatchObject({ clipMuted: true, songAudible: false });
  });
});

describe("what is stored is what was previewed", () => {
  it("a new Shot with a song stores its level, and the feed reads back exactly what the caption screen played", () => {
    for (const chosen of [0, 0.05, 0.35, DEFAULT_CLIP_UNDER_SONG, 0.8, 1]) {
      const previewed = shotSound({ hasSong: true, muted: false, clipVolume: chosen });
      const stored = clipVolumeToStore(true, chosen);
      const played = shotSound({ hasSong: true, muted: false, clipVolume: stored });
      expect(played, `level ${chosen}`).toEqual(previewed);
    }
  });

  it("the default mix keeps both audible", () => {
    expect(DEFAULT_CLIP_UNDER_SONG).toBeGreaterThan(0);
    expect(DEFAULT_CLIP_UNDER_SONG).toBeLessThan(1);
    expect(clipVolumeToStore(true, undefined)).toBe(DEFAULT_CLIP_UNDER_SONG);
  });

  it("a Shot without a song stores nothing, so its insert is unchanged", () => {
    expect(clipVolumeToStore(false, 0.5)).toBeNull();
  });
});

describe("windowSeek: the trimmed window loops", () => {
  const win = { start: 4, end: 9 };

  it("leaves the playhead alone inside the window", () => {
    expect(windowSeek(4, win)).toBeNull();
    expect(windowSeek(8.9, win)).toBeNull();
  });

  it("goes back to the start at the end of the window", () => {
    expect(windowSeek(9, win)).toBe(4);
    expect(windowSeek(12, win)).toBe(4);
  });

  it("moves a playhead before the start up to it, with a quarter second of slack", () => {
    expect(windowSeek(0, win)).toBe(4);
    expect(windowSeek(3.7, win)).toBe(4);
    expect(windowSeek(3.8, win)).toBeNull();
  });

  it("an untrimmed clip has no end, so nothing pulls it back", () => {
    expect(windowSeek(60, { start: 0, end: null })).toBeNull();
  });
});

/** Source with comments and imports removed, so neither can satisfy a check. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");
}

describe("the caption screen follows those rules", () => {
  const src = code("src/components/create/ShotPreview.tsx");
  // The Shot's own preview. The other <video> in this file is a Show's.
  const videos = src.match(/<video[\s\S]*?\/>/g) ?? [];
  const shotVideo = videos.filter((v) => v.includes("object-contain"));

  it("has exactly one Shot preview player", () => {
    expect(shotVideo).toHaveLength(1);
  });

  it("silences the clip by the shared rule, not by the mute button alone", () => {
    expect(shotVideo[0]).toContain("muted={sound.clipMuted}");
    expect(src).toContain("const sound = shotSound({ hasSong: !!track, muted: previewMuted, clipVolume: mixLevel });");
  });

  it("plays the clip at the level it will post, and posts that same level", () => {
    expect(src).toContain("const mixLevel = clipVolume ?? DEFAULT_CLIP_UNDER_SONG;");
    expect(shotVideo[0]).toContain("ref={clipRef}");
    expect(src).toContain("useEffect(() => setClipVolume(clipRef.current, sound.clipVolume), [sound.clipVolume]);");
    expect(shotVideo[0]).toContain("setClipVolume(e.currentTarget, sound.clipVolume);");
    const call = src.slice(src.indexOf("uploadShot({"));
    expect(call.slice(0, call.indexOf("});"))).toContain("clipVolume: mixLevel,");
  });

  it("has no slider of its own: the mix is set in the editor's Sound row (4 Dec)", () => {
    expect(src).not.toContain('aria-label="Clip sound under the song"');
  });

  it("and the editor's slider moves that one level, heard by the same rule", () => {
    const ed = code("src/components/create/ShotEditor.tsx");
    const at = ed.indexOf('aria-label="Clip sound under the song"');
    expect(at).toBeGreaterThan(-1);
    const input = ed.slice(ed.lastIndexOf("<input", at), ed.indexOf("/>", at));
    expect(input).toContain("value={Math.round(mixLevel * 100)}");
    expect(input).toContain("onChange={(e) => onClipVolume(Number(e.target.value) / 100)}");
    expect(ed).toContain("const mixLevel = clipVolume ?? DEFAULT_CLIP_UNDER_SONG;");
    expect(ed).toContain("const sound = shotSound({ hasSong: !!track, muted: !listening, clipVolume: mixLevel });");
    expect(ed).toContain("useEffect(() => setClipVolume(video.current, sound.clipVolume), [sound.clipVolume]);");
    const player = ed.slice(ed.indexOf("<video"), ed.indexOf("/>", ed.indexOf("<video")));
    expect(player).toContain("muted={sound.clipMuted}");
  });

  it("and the Create screen keeps what the slider set and hands it to both", () => {
    const screen = code("src/components/create/CreateScreen.tsx");
    expect(screen).toContain("const [clipVolume, setClipVolume] = useState(DEFAULT_CLIP_UNDER_SONG);");
    const preview = screen.slice(screen.indexOf("<ShotPreview"));
    expect(preview.slice(0, preview.indexOf("/>"))).toContain("clipVolume={clipVolume}");
    const editor = screen.slice(screen.indexOf("<ShotEditor"));
    expect(editor.slice(0, editor.indexOf("/>"))).toContain("clipVolume, onClipVolume: setClipVolume");
  });

  it("plays only the trimmed window the author chose", () => {
    expect(src).toMatch(/const playWindow = edit\s*\?\s*playbackWindow\(trimToStore\(edit\.trim, edit\.duration\)\)/);
    expect(shotVideo[0]).toContain("loop={playWindow.end === null}");
    expect(shotVideo[0]).toContain("const to = windowSeek(e.currentTarget.currentTime, playWindow);");
    expect(shotVideo[0]).toContain("if (to !== null) e.currentTarget.currentTime = to;");
    expect(shotVideo[0]).toContain("if (playWindow.start > 0) e.currentTarget.currentTime = playWindow.start;");
  });

  it("plays the song when it is audible, and only then", () => {
    expect(src).toContain("if (mode !== \"shot\" || !track || !sound.songAudible) return;");
    expect(src).toContain("return claimPreview(track, { loop: true, audible: true });");
  });
});

describe("the feeds play the stored mix by the same rule", () => {
  it("the Shots player", () => {
    const reels = code("src/components/shots/ReelsFeed.tsx");
    expect(reels).toContain("const mix = shotSound({ hasSong: !!track, muted, clipVolume: reel.clip_volume });");
    expect(reels).toContain("useEffect(() => setClipVolume(videoRef.current, mix.clipVolume), [mix.clipVolume]);");
    expect(reels).toContain("muted={mix.clipMuted}");
    expect(reels).not.toContain("muted={muted || !!track}");
  });

  it("the Shot card on Home, which asks for clip_volume", () => {
    const card = code("src/components/feed/ShotFeedCard.tsx");
    expect(card).toContain("const sound = shotSound({ hasSong: hasTrack, muted, clipVolume: shot.clip_volume });");
    expect(card).toContain("useEffect(() => setClipVolume(videoRef.current, sound.clipVolume), [sound.clipVolume]);");
    expect(card).toContain("const wantSound = !clipMuted;");
    expect(card).toContain("muted={clipMuted}");
    expect(code("src/app/(app)/home/page.tsx")).toContain("repost_count, track, clip_volume, hide_hype_count, hide_share_count, allow_rehype, profiles!shots_user_id_fkey(");
  });

  it("and a new Shot sends its level with both inserts", () => {
    const up = code("src/components/upload/UploadProvider.tsx");
    expect(up.match(/\.\.\.mixOf\(a\),/g) ?? []).toHaveLength(2);
    const fn = up.slice(up.indexOf("function mixOf("));
    expect(fn.slice(0, 300)).toContain("const v = clipVolumeToStore(!!a.track, a.clipVolume);");
    expect(fn.slice(0, 300)).toContain("return v === null ? {} : { clip_volume: v };");
  });
});

describe("setClipVolume", () => {
  it("sets the level, kept inside 0 to 1", async () => {
    const { setClipVolume } = await import("@/lib/clip-volume");
    const el = { volume: 1 } as HTMLMediaElement;
    setClipVolume(el, 0.35);
    expect(el.volume).toBe(0.35);
    setClipVolume(el, 4);
    expect(el.volume).toBe(1);
    setClipVolume(null, 0.5);
  });
});
