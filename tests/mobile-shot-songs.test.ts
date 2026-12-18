import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { makePreview, type AudioLike } from "../apps/mobile/src/music/player";
import { mixAfterDrag, shotMix } from "../apps/mobile/src/shots/song";
import { soundFromParam, soundToParam } from "../apps/mobile/src/create/handoff";
import { publishShot, type ShotClient, type UploadVideo } from "../apps/mobile/src/create/shot";
import { SHOT_COLUMNS } from "../apps/mobile/src/shots/load";
import { DEFAULT_CLIP_UNDER_SONG } from "../packages/core/src/shot-playback";
import type { Track } from "../packages/core/src/track";

/**
 * Songs on phone Shots (18 Dec 2026): a Shot's song plays in the reel and
 * the Home card at its author's mix, and the Shot editor can add one. The
 * modules are driven; JSX is read as text with comments stripped.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const song = (over: Partial<Track> = {}): Track => ({ id: "1", title: "Song", artist: "Band", artwork: "a.jpg", preview: "https://p/1.m4a", ...over });

describe("claiming the one player (the web's claimPreview)", () => {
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
    return { p: makePreview(() => a), log };
  }

  it("a claim plays, and releasing the only claim pauses it", () => {
    const f = fakeAudio();
    const release = f.p.claim(song(), { loop: true });
    expect(f.p.playingId()).toBe("1");
    release();
    expect(f.log.at(-1)).toEqual(["pause"]);
    expect(f.p.playingId()).toBeNull();
  });

  it("the newest claim plays; releasing it hands the song back to the one underneath", () => {
    const f = fakeAudio();
    f.p.claim(song({ id: "a", preview: "https://p/a" }));
    const top = f.p.claim(song({ id: "b", preview: "https://p/b" }));
    expect(f.p.playingId()).toBe("b");
    top();
    expect(f.p.playingId()).toBe("a");
    expect(f.log.at(-1)).toEqual(["play"]);
  });

  it("a claim released late does not stop the song of the one that replaced it", () => {
    const f = fakeAudio();
    const old = f.p.claim(song({ id: "a", preview: "https://p/a" }));
    f.p.claim(song({ id: "b", preview: "https://p/b" }));
    const before = f.log.length;
    old();
    expect(f.p.playingId()).toBe("b");
    expect(f.log.length).toBe(before);
  });

  it("releasing one under the top changes nothing, even when another song has taken over", () => {
    const f = fakeAudio();
    const under = f.p.claim(song({ id: "a", preview: "https://p/a" }));
    f.p.claim(song({ id: "b", preview: "https://p/b" }));
    f.p.playPreview(song({ id: "z", preview: "https://p/z" }));
    const before = f.log.length;
    under();
    expect(f.p.playingId()).toBe("z");
    expect(f.log.length).toBe(before);
  });

  it("releasing twice is harmless", () => {
    const f = fakeAudio();
    const release = f.p.claim(song());
    release();
    const before = f.log.length;
    release();
    expect(f.log.length).toBe(before);
  });

  it("releasing does not pause a song somebody else started since", () => {
    const f = fakeAudio();
    const release = f.p.claim(song({ id: "a", preview: "https://p/a" }));
    f.p.playPreview(song({ id: "z", preview: "https://p/z" }));
    const before = f.log.length;
    release();
    expect(f.p.playingId()).toBe("z");
    expect(f.log.length).toBe(before);
  });
});

describe("a Shot's mix (the web's shotSound, as the reel uses it)", () => {
  const on = { onScreen: true, playing: true, muted: false };
  const withSong = { track: song(), clip_volume: 0.3 };

  it("no song: the clip at full, nothing to claim", () => {
    expect(shotMix({ track: null }, on)).toEqual({ song: null, clipMuted: false, clipVolume: 1 });
  });

  it("a song on screen, playing and heard is claimed, with the clip at its stored level", () => {
    const m = shotMix(withSong, on);
    expect(m.song?.id).toBe("1");
    expect(m.clipVolume).toBe(0.3);
    expect(m.clipMuted).toBe(false);
  });

  it("muted, off screen or paused, no song is claimed", () => {
    expect(shotMix(withSong, { ...on, muted: true }).song).toBeNull();
    expect(shotMix(withSong, { ...on, muted: true }).clipMuted).toBe(true);
    expect(shotMix(withSong, { ...on, onScreen: false }).song).toBeNull();
    expect(shotMix(withSong, { ...on, playing: false }).song).toBeNull();
  });

  it("a song with no level stored is a Shot from before the mix: song only, clip silent", () => {
    const m = shotMix({ track: song() }, on);
    expect(m.clipVolume).toBe(0);
    expect(m.clipMuted).toBe(true);
  });

  it("a stored song that is not a song is no song", () => {
    expect(shotMix({ track: { id: "x" } }, on).song).toBeNull();
  });

  it("the reel asks for the song and its level", () => {
    for (const c of ["track", "clip_volume"]) expect(SHOT_COLUMNS).toMatch(new RegExp(`(^|[ ,])${c}[,\\s]`));
  });
});

describe("the Clip sound slider", () => {
  it("moves in fives across the bar's width", () => {
    expect(mixAfterDrag(0.5, 30, 300)).toBe(0.6);
    expect(mixAfterDrag(0.5, 4, 300)).toBe(0.5);
    expect(mixAfterDrag(0.5, 11, 300)).toBe(0.55);
  });
  it("stops at 0 and 100%", () => {
    expect(mixAfterDrag(0.9, 300, 300)).toBe(1);
    expect(mixAfterDrag(0.1, -300, 300)).toBe(0);
  });
  it("an unmeasured bar leaves it where it was", () => {
    expect(mixAfterDrag(0.4, 50, 0)).toBe(0.4);
  });
});

describe("the song handed from the create screen", () => {
  it("goes over and comes back as the same song", () => {
    const t = song({ start: 12, appleUrl: "https://m/1" });
    expect(soundFromParam(soundToParam(t))).toEqual(t);
  });
  it("no song is an empty param, and an empty param is no song", () => {
    expect(soundToParam(null)).toBe("");
    expect(soundFromParam("")).toBeNull();
    expect(soundFromParam(undefined)).toBeNull();
  });
  it("a param that is not a song is no song", () => {
    expect(soundFromParam("{nope")).toBeNull();
    expect(soundFromParam(JSON.stringify({ id: "1" }))).toBeNull();
  });
});

describe("posting a Shot with a song", () => {
  function fake() {
    const rows: Record<string, unknown>[] = [];
    const client: ShotClient = {
      async rpc() {
        return { data: null, error: null };
      },
      storage: {
        from() {
          return {
            async createSignedUploadUrl(path: string) {
              return { data: { signedUrl: `https://signed/${path}` }, error: null };
            },
            async upload() {
              return { error: null };
            },
            getPublicUrl(path: string) {
              return { data: { publicUrl: `https://cdn/${path}` } };
            },
          };
        },
      },
      from: () => ({
        insert(row) {
          rows.push(row);
          return { select: () => ({ single: async () => ({ data: { id: "s" }, error: null }) }) };
        },
      }),
    };
    return { client, rows };
  }
  const upload: UploadVideo = async () => ({ ok: true });
  const base = {
    userId: "me",
    video: { uri: "file:///c.mp4", mime: "video/mp4", size: 1024, duration: 20 },
    poster: null,
    caption: "",
    trim: { start: 0, end: 20 },
    audience: "everyone" as const,
    upload,
  };

  it("the song and the chosen level go in the row", async () => {
    const f = fake();
    await publishShot(f.client, { ...base, track: song(), clipVolume: 0.25 });
    expect(f.rows[0].track).toEqual(song());
    expect(f.rows[0].clip_volume).toBe(0.25);
  });

  it("a song with no level chosen stores the web's default", async () => {
    const f = fake();
    await publishShot(f.client, { ...base, track: song() });
    expect(f.rows[0].clip_volume).toBe(DEFAULT_CLIP_UNDER_SONG);
  });

  it("no song sends the row it always did: no track, no level", async () => {
    const f = fake();
    await publishShot(f.client, { ...base, clipVolume: 0.25 });
    expect(f.rows[0].track).toBeNull();
    expect("clip_volume" in f.rows[0]).toBe(false);
  });
});

describe("the screens (JSX, read as text)", () => {
  const REEL = code("apps/mobile/app/(tabs)/shots.tsx");
  const CARD = code("apps/mobile/src/feed/ShotFeedCard.tsx");
  const EDITOR = code("apps/mobile/src/create/ShotEditor.tsx");
  const CREATE_SHOT = code("apps/mobile/app/create-shot.tsx");
  const CAMERA = code("apps/mobile/app/create/index.tsx");

  it("the reel and the Home card claim the Shot's song and set the clip's level", () => {
    for (const [name, src, onScreen] of [
      ["reel", REEL, "active"],
      ["card", CARD, "active"],
    ] as const) {
      expect(src, name).toMatch(new RegExp(`shotMix\\(shot, \\{ onScreen: ${onScreen},`));
      expect(src, name).toMatch(/return preview\.claim\(song, \{ loop: true \}\)/);
      expect(src, name).toMatch(/setSound\(player, mix\.clipMuted, mix\.clipVolume\)/);
      expect(src, name).toMatch(/player\.volume = volume/);
    }
  });

  it("the editor's rail has Sound, and the row under the clip has the web's controls", () => {
    expect(EDITOR).toMatch(/label=\{track \? "Sound" : "Add sound"\}/);
    expect(EDITOR).toMatch(/accessibilityLabel="Remove sound"/);
    expect(EDITOR).toMatch(/<MixBar level=\{mixLevel\} onChange=\{onClipVolume\} \/>/);
    expect(EDITOR).toMatch(/return preview\.claim\(track, \{ loop: true \}\)/);
  });

  it("the Shot creator opens the picker, and posts the song with its level", () => {
    expect(CREATE_SHOT).toMatch(/onPickSound=\{\(\) => setSongsOpen\(true\)\}/);
    expect(CREATE_SHOT).toMatch(/<TrackPicker[\s\S]*?setTrack\(t\)/);
    expect(CREATE_SHOT).toMatch(/publishShot\([\s\S]*?track,\s*clipVolume,\s*\}\)/);
    expect(CREATE_SHOT).toMatch(/useState<Track \| null>\(\(\) => soundFromParam\(params\.sound\)\)/);
  });

  it("the create screen hands its song to the Shot editor", () => {
    expect(CAMERA).toMatch(/pathname: "\/create-shot", params: \{ \.\.\.toParams\(h\), \.\.\.\(track \? \{ sound: soundToParam\(track\) \} : \) \}/);
    expect(CAMERA).toMatch(/accessibilityLabel=\{track \? `Sound: \$\{track\.title\}` : "Add sound"\}/);
  });
});
