import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { boardCover } from "@/lib/showcase-cover";

const BASE = "https://x.supabase.co/storage/v1/object/public";

describe("a Showcase board's cover", () => {
  it("a photo Show is drawn as a picture, not a <video> of a JPEG", () => {
    // @naitik's "Kept" board on 3 Dec 2026: a Show made from a post photo.
    const photo = `${BASE}/post-images/u/1781008707759-1.jpg`;
    expect(boardCover(null, [{ position: 0, shows: { media_url: photo } }])).toEqual({
      cover: photo,
      coverIsVideo: false,
    });
  });

  it("an uploaded photo with no poster is a picture too", () => {
    const photo = `${BASE}/page-media/u/a.webp`;
    expect(boardCover(null, [{ position: 0, media_url: photo }]).coverIsVideo).toBe(false);
  });

  it("a video Show with no poster is still a video frame", () => {
    const clip = `${BASE}/show-media/u/a.mp4`;
    expect(boardCover(null, [{ position: 0, shows: { media_url: clip } }])).toEqual({
      cover: clip,
      coverIsVideo: true,
    });
  });

  it("prefers the board's own cover, then a poster, over the media", () => {
    const clip = `${BASE}/shot-media/u/a.mp4`;
    const poster = `${BASE}/shot-media/u/a-poster.jpg`;
    expect(boardCover("own.jpg", [{ position: 0, shots: { media_url: clip, poster_url: poster } }])).toEqual({
      cover: "own.jpg",
      coverIsVideo: false,
    });
    expect(boardCover(null, [{ position: 0, shots: { media_url: clip, poster_url: poster } }])).toEqual({
      cover: poster,
      coverIsVideo: false,
    });
  });

  it("uses the first item in board order", () => {
    const first = `${BASE}/show-media/u/first.jpg`;
    const second = `${BASE}/show-media/u/second.mp4`;
    expect(
      boardCover(null, [
        { position: 1, shows: { media_url: second } },
        { position: 0, shows: { media_url: first } },
      ]).cover,
    ).toBe(first);
  });

  it("an empty board has no cover", () => {
    expect(boardCover(null, [])).toEqual({ cover: null, coverIsVideo: false });
  });

  it("the profile rail and the board editor both judge a Show by its file, not by assuming video", () => {
    const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const rail = strip(readFileSync("src/components/showcase/ShowcaseRail.tsx", "utf8"));
    expect(rail).toMatch(/boardCover\(b\.cover_url/);
    const editor = strip(readFileSync("src/components/showcase/ShowcaseEditor.tsx", "utf8"));
    const showTile = editor.slice(editor.indexOf('kind: "show" as const'), editor.indexOf('kind: "show" as const') + 200);
    expect(showTile).toMatch(/isVideo: isVideoUrl\(s\.media_url\)/);
  });
});
