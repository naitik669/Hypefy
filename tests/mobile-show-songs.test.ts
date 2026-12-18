import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { MIN_QUERY, SEARCH_PAUSE_MS, playable, searchSongs, type SongFetch } from "../apps/mobile/src/music/search";
import { makePreview, type AudioLike } from "../apps/mobile/src/music/player";
import { grabOffset, songPayload, startAt, tunedTrack } from "../apps/mobile/src/music/tune";
import { opensAs, placeSongIn } from "../apps/mobile/src/create/arrange";
import { toReelShow } from "../apps/mobile/src/shows/reel";
import { MAX_LAYERS, SONG_SPAN, type MusicPayload, type ShowLayer } from "../packages/core/src/show-layers";
import type { Track } from "../packages/core/src/track";
import { isOpenPath } from "@/lib/invite-gate";

/**
 * Songs on a phone Show (18 Dec 2026): searching (/api/music with the
 * phone's token), the one preview player, the tuner's finger arithmetic,
 * placing a song, and the viewer playing it. The modules take their
 * dependencies as arguments and are driven; JSX is read as text with
 * comments stripped, against the web's own files.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const song = (over: Partial<Track> = {}): Track => ({ id: "1", title: "Song", artist: "Band", artwork: "a.jpg", preview: "https://p/1.m4a", ...over });

describe("searching", () => {
  function fakeFetch(answer: { ok: boolean; body?: unknown } | "throw") {
    const asked: [string, Record<string, string>][] = [];
    const fetch: SongFetch = async (url, init) => {
      asked.push([url, init.headers]);
      if (answer === "throw") throw new Error("offline");
      return { ok: answer.ok, json: async () => answer.body };
    };
    return { fetch, asked };
  }

  it("asks the site with the phone's token, and keeps only playable rows", async () => {
    const f = fakeFetch({ ok: true, body: { tracks: [song(), { id: "2", title: "No preview" }, song({ id: "3" })] } });
    expect(await searchSongs({ fetch: f.fetch, origin: "https://s", token: "t", query: " doja cat " })).toEqual([song(), song({ id: "3" })]);
    expect(f.asked).toEqual([["https://s/api/music?q=doja%20cat", { authorization: "Bearer t" }]]);
  });

  it("one letter is not a search, and nothing is asked", async () => {
    const f = fakeFetch({ ok: true, body: { tracks: [song()] } });
    expect(await searchSongs({ fetch: f.fetch, origin: "https://s", token: "t", query: " d " })).toEqual([]);
    expect(f.asked).toHaveLength(0);
  });

  it("no token, a refusal, or no network is a failed search, not an empty one", async () => {
    const f = fakeFetch({ ok: true, body: { tracks: [song()] } });
    expect(await searchSongs({ fetch: f.fetch, origin: "https://s", token: null, query: "doja" })).toBeNull();
    expect(f.asked).toHaveLength(0);
    expect(await searchSongs({ fetch: fakeFetch({ ok: false }).fetch, origin: "https://s", token: "t", query: "doja" })).toBeNull();
    expect(await searchSongs({ fetch: fakeFetch("throw").fetch, origin: "https://s", token: "t", query: "doja" })).toBeNull();
  });

  it("a Spotify-only song can't play on the phone", () => {
    expect(playable(song())).toBe(true);
    expect(playable(song({ preview: "", uri: "spotify:track:x" }))).toBe(false);
  });

  it("the web's pause and minimum", () => {
    const web = code("src/components/music/TrackPicker.tsx");
    expect(web).toContain(`}, ${SEARCH_PAUSE_MS});`);
    expect(web).toContain(`if (q.length < ${MIN_QUERY}) {`);
  });

  it("the site lets the phone ask: the gate opens /api/music and the route reads the token", () => {
    expect(isOpenPath("/api/music")).toBe(true);
    expect(code("src/app/api/music/route.ts")).toContain('guardApi("music", req)');
  });
});

describe("the one preview player", () => {
  function fakeAudio() {
    const log: (string | number)[][] = [];
    const a = {
      playing: false as boolean,
      replace: (s: { uri: string }) => log.push(["replace", s.uri]),
      play: () => {
        a.playing = true;
        log.push(["play"]);
      },
      pause: () => {
        a.playing = false;
        log.push(["pause"]);
      },
      seekTo: (n: number) => {
        log.push(["seek", n]);
      },
    } satisfies AudioLike;
    let made = 0;
    const p = makePreview(() => {
      made++;
      return a;
    });
    return { p, a, log, made: () => made };
  }

  it("makes no native player until something plays", () => {
    const f = fakeAudio();
    f.p.pause();
    f.p.stop();
    expect(f.made()).toBe(0);
  });

  it("a tap plays, a second tap on the same song pauses", () => {
    const f = fakeAudio();
    f.p.playPreview(song());
    expect(f.log).toEqual([["replace", "https://p/1.m4a"], ["seek", 0], ["play"]]);
    expect(f.p.playingId()).toBe("1");
    f.p.playPreview(song());
    expect(f.log.at(-1)).toEqual(["pause"]);
    expect(f.p.playingId()).toBeNull();
  });

  it("starting another song swaps the source: one at a time", () => {
    const f = fakeAudio();
    f.p.playPreview(song());
    f.p.playPreview(song({ id: "2", preview: "https://p/2.m4a" }));
    expect(f.log.filter((l) => l[0] === "replace")).toEqual([["replace", "https://p/1.m4a"], ["replace", "https://p/2.m4a"]]);
    expect(f.p.playingId()).toBe("2");
  });

  it("ensurePlaying leaves a song that is already going alone, unless told to restart", () => {
    const f = fakeAudio();
    f.p.ensurePlaying(song({ start: 8 }));
    const n = f.log.length;
    f.p.ensurePlaying(song({ start: 8 }));
    expect(f.log.length).toBe(n);
    f.p.ensurePlaying(song({ start: 8 }), { restart: true });
    expect(f.log.slice(n)).toEqual([["seek", 8], ["play"]]);
  });

  it("after a pause it resumes where it was, not from the part's start", () => {
    const f = fakeAudio();
    f.p.ensurePlaying(song({ start: 8 }));
    f.p.pause();
    const n = f.log.length;
    f.p.ensurePlaying(song({ start: 8 }));
    expect(f.log.slice(n)).toEqual([["play"]]);
  });

  it("a Show's song goes round its part: `length` seconds from `start`", () => {
    const f = fakeAudio();
    f.p.ensurePlaying(song({ start: 5, length: 10 }), { loop: true });
    const n = f.log.length;
    f.p.onTick({ currentTime: 14.9, didJustFinish: false });
    expect(f.log.length).toBe(n);
    f.p.onTick({ currentTime: 15, didJustFinish: false });
    expect(f.log.slice(n)).toEqual([["seek", 5]]);
    f.p.onTick({ currentTime: 30, didJustFinish: true });
    expect(f.log.slice(n + 1)).toEqual([["seek", 5], ["play"]]);
    expect(f.p.playingId()).toBe("1");
  });

  it("without a loop, the end of the preview is the end", () => {
    const f = fakeAudio();
    f.p.playPreview(song({ length: 10 }));
    f.p.onTick({ currentTime: 12, didJustFinish: false });
    expect(f.log.at(-1)).toEqual(["play"]);
    f.p.onTick({ currentTime: 30, didJustFinish: true });
    expect(f.p.playingId()).toBeNull();
  });

  it("stop forgets the loop; a listener hears every change", () => {
    const f = fakeAudio();
    let heard = 0;
    const off = f.p.subscribe(() => heard++);
    f.p.ensurePlaying(song({ start: 5, length: 10 }), { loop: true });
    f.p.stop();
    expect(f.p.playingId()).toBeNull();
    expect(heard).toBe(2);
    off();
    f.p.ensurePlaying(song());
    expect(heard).toBe(2);
  });

  it("a song with nothing to play does nothing", () => {
    const f = fakeAudio();
    f.p.playPreview(song({ preview: "" }));
    f.p.ensurePlaying(song({ preview: "" }));
    expect(f.made()).toBe(0);
  });
});

describe("the tuner's finger", () => {
  const W = 300; // 10px a second
  it("a press inside the window holds it where it was grabbed", () => {
    expect(grabOffset(60, 5, 10, W)).toBe(10);
    expect(startAt(160, 10, 10, W)).toBe(15);
  });

  it("a press outside centres the window there", () => {
    const off = grabOffset(250, 0, 10, W);
    expect(off).toBe(50);
    expect(startAt(250, off, 10, W)).toBe(20);
  });

  it("the window stays inside the song, on half seconds", () => {
    expect(startAt(-40, 0, 10, W)).toBe(0);
    expect(startAt(999, 0, 10, W)).toBe(SONG_SPAN - 10);
    expect(startAt(123, 0, 5, W)).toBe(12.5);
  });

  it("what the tuner plays is the sticker's part, kept in the song", () => {
    const m: MusicPayload = { id: "1", title: "S", artist: "B", artwork: null, preview: "https://p/1.m4a", start: 28, length: 10 };
    expect(tunedTrack(m)).toMatchObject({ id: "1", preview: "https://p/1.m4a", start: 20, length: 10 });
    expect(tunedTrack({ ...m, preview: null, uri: undefined })).toBeNull();
  });
});

describe("placing a song", () => {
  it("a picked song becomes the web's payload: 15 seconds, its start if it had one", () => {
    expect(songPayload(song())).toEqual({ id: "1", title: "Song", artist: "Band", artwork: "a.jpg", preview: "https://p/1.m4a", length: 15 });
    expect(songPayload(song({ artwork: "", start: 4, uri: "spotify:track:x" }))).toEqual({
      id: "1",
      title: "Song",
      artist: "Band",
      artwork: null,
      preview: "https://p/1.m4a",
      uri: "spotify:track:x",
      start: 4,
      length: 15,
    });
  });

  it("it lands as a music layer, and Cancel in its tuner has the as-placed layer to go back to", () => {
    const placed = placeSongIn([], songPayload(song()), "n")!;
    expect(placed.next.map((l) => [l.id, l.type])).toEqual([["n", "music"]]);
    expect(placed.before).toBe(placed.next[0]);
    const full = Array.from({ length: MAX_LAYERS }, (_, i) => ({ id: `t${i}`, type: "text", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload: { text: "a" } }) as ShowLayer);
    expect(placeSongIn(full, songPayload(song()), "n")).toBeNull();
  });

  it("a tap on a selected song opens its tuner", () => {
    expect(opensAs({ type: "music" })).toBe("music");
  });
});

describe("the viewer plays it", () => {
  it("a Show's song: picked with Add sound, or its first music sticker", () => {
    const base = { id: "s", user_id: "a", media_url: "m", profiles: [{ username: "a" }] };
    expect(toReelShow({ ...base, track: song() }).song).toMatchObject({ id: "1" });
    const sticker = { id: "l", type: "music", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload: { id: "9", title: "T", artist: "A", artwork: null, preview: "https://p/9.m4a", start: 3, length: 10 } };
    expect(toReelShow({ ...base, layers: [sticker] }).song).toMatchObject({ id: "9", start: 3, length: 10 });
    expect(toReelShow(base).song).toBeNull();
  });

  const VIEWER = code("apps/mobile/app/shows/[showId].tsx");
  it("plays while up, pauses with the clock, stops on close", () => {
    expect(VIEWER).toMatch(/if \(paused\) preview\.pause\(\);\s*else preview\.ensurePlaying\(song, song\.length \? \{ loop: true \} : undefined\);/);
    expect(VIEWER).toContain("useEffect(() => () => preview.stop(), []);");
  });

  it("a Showcase board plays its songs too", () => {
    expect(code("apps/mobile/src/showcase/boards.ts")).toContain("song: showSong(e.track, layers),");
  });
});

describe("the screens (JSX, read as text)", () => {
  const WEB_PICKER = code("src/components/music/TrackPicker.tsx");
  const PICKER = code("apps/mobile/src/music/TrackPicker.tsx");
  const WEB_TUNER = code("src/components/shows/MusicEditor.tsx");
  const TUNER = code("apps/mobile/src/create/ShowMusicEditor.tsx");
  const ARRANGE = code("apps/mobile/src/create/ShowArrange.tsx");

  it("the picker speaks the web's words", () => {
    for (const words of [
      'title="Add a song"',
      "Search songs or artists…",
      '"For you"',
      '"Saved"',
      ">Browse<",
      '"Trending now"',
      '"Show less" : "See more"',
      '"No songs found"',
      '"Try a different title or artist."',
      '"Nothing saved yet"',
      '"Save a sound from a Shot and it waits here."',
      "30-second previews provided by Apple Music",
      "Search for a song to attach",
    ]) {
      expect(WEB_PICKER, words).toContain(words);
    }
    for (const words of [
      "Add a song",
      "Search songs or artists…",
      '"For you"',
      '"Saved"',
      ">Browse<",
      '"Trending now"',
      '"Show less" : "See more"',
      '"No songs found"',
      '"Try a different title or artist."',
      '"Nothing saved yet"',
      '"Save a sound from a Shot and it waits here."',
      "30-second previews provided by Apple Music",
      "Search for a song to attach",
    ]) {
      expect(PICKER, words).toContain(words);
    }
  });

  it("For you shows the web's count before See more", () => {
    const n = (src: string) => src.match(/const FOR_YOU_SHOWN = (\d+);/)?.[1];
    expect(n(WEB_PICKER)).toBeTruthy();
    expect(n(PICKER)).toBe(n(WEB_PICKER));
  });

  it("the tuner's styles are the web's, named and ordered the same", () => {
    const order = (src: string) => src.match(/ORDER: MusicStyle\[\] = (\[[^\]]*\])/)?.[1];
    expect(order(TUNER)).toBe(order(WEB_TUNER));
    const names = (src: string) => [...(src.match(/Record<MusicStyle, string> = \{([\s\S]*?)\};/)?.[1] ?? "").matchAll(/(\w+): "([^"]+)"/g)].map((m) => `${m[1]}=${m[2]}`);
    expect(names(TUNER)).toHaveLength(6);
    expect(names(TUNER)).toEqual(names(WEB_TUNER));
    expect(WEB_TUNER).toContain("soundGraph(music.id, 52)");
    expect(TUNER).toContain("export const GRAPH_BARS = 52;");
    expect(TUNER).toContain('label="Music sticker style"');
    expect(TUNER).toContain("set({ length: n, start: clampStart(start, n) });");
  });

  it("Add music sits after Add something on the rail and opens the sheet", () => {
    const something = ARRANGE.indexOf('label="Add something"');
    const music = ARRANGE.indexOf('label="Add music"');
    expect(something).toBeGreaterThan(-1);
    expect(music).toBeGreaterThan(something);
    expect(ARRANGE).toContain('<RailButton label="Add music" disabled={full} onPress={() => setSongs(true)}>');
  });

  it("a picked song is placed and goes straight to its tuner; Cancel puts it back", () => {
    expect(ARRANGE).toMatch(/const placed = placeSongIn\(layers, songPayload\(track\), freshId\(\)\);/);
    expect(ARRANGE).toMatch(/setTuning\(\{ id: placed\.before\.id, before: placed\.before \}\);/);
    expect(ARRANGE).toMatch(/as === "music" && layer\) setTuning\(\{ id: end\.id, before: layer \}\)/);
    expect(ARRANGE).toMatch(/setLayers\(\(l\) => restoreIn\(l, tuning\.before\)\);\s*setTuning\(null\);/);
  });
});
