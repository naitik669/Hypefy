import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { shotSound, windowSeek } from "@hypefy/core/shot-playback";

/**
 * The caption screen is the preview of a Shot, so it has to play the way the
 * Shots feed plays it: only the trimmed window, and with a song, the song
 * instead of the clip's own sound. It looped the whole file with the clip's
 * sound and never played the song, so you only heard your Shot once it was
 * live.
 */

describe("shotSound: who is audible", () => {
  it("with a song, the song plays and the clip is silent", () => {
    expect(shotSound({ hasSong: true, muted: false })).toEqual({ clipMuted: true, songAudible: true });
  });

  it("without a song, the clip is heard", () => {
    expect(shotSound({ hasSong: false, muted: false })).toEqual({ clipMuted: false, songAudible: false });
  });

  it("muted silences both", () => {
    expect(shotSound({ hasSong: true, muted: true })).toEqual({ clipMuted: true, songAudible: false });
    expect(shotSound({ hasSong: false, muted: true })).toEqual({ clipMuted: true, songAudible: false });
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
    expect(src).toContain("const sound = shotSound({ hasSong: !!track, muted: previewMuted });");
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
