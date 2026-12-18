import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { SOUND_WORDS, composerRouteFor, loadSoundPage } from "../apps/mobile/src/sounds/page";
import { soundFromParam } from "../apps/mobile/src/create/handoff";
import type { Sound } from "../packages/core/src/sound-lookup";
import type { Track } from "../packages/core/src/track";

/**
 * A song's page on the phone (18 Dec 2026): the web's /sound/[trackId].
 * What used the song is core's findSound, unchanged; the loader adds
 * whether it is in your Library. JSX is read as text with comments
 * stripped, and the words are checked against the web's own files.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const track = (over: Partial<Track> = {}): Track => ({ id: "t1", title: "Song", artist: "Band", artwork: "", preview: "https://p/1", ...over });
const sound = (over: Partial<Sound> = {}): Sound => ({
  track: track(),
  shots: [],
  posts: [],
  shotCount: 0,
  postCount: 0,
  canUse: true,
  original: null,
  ...over,
});

describe("loading the page", () => {
  it("nothing you can see uses it: gone, and the Library is not asked", async () => {
    let asked = false;
    const out = await loadSoundPage({}, "me", "x", async () => null, async () => {
      asked = true;
      return true;
    });
    expect(out).toBeNull();
    expect(asked).toBe(false);
  });

  it("asks the Library about the song found, for the viewer", async () => {
    const calls: unknown[][] = [];
    const out = await loadSoundPage({ db: 1 }, "me", "raw%20id", async (_db, raw) => {
      calls.push(["find", raw]);
      return sound({ track: track({ id: "found" }) });
    }, async (_db, user, id) => {
      calls.push(["saved", user, id]);
      return true;
    });
    expect(calls).toEqual([["find", "raw%20id"], ["saved", "me", "found"]]);
    expect(out?.saved).toBe(true);
    expect(out?.sound.track.id).toBe("found");
  });

  it("not in the Library reads as not saved", async () => {
    const out = await loadSoundPage({}, "me", "x", async () => sound(), async () => false);
    expect(out?.saved).toBe(false);
  });
});

describe("Use this sound", () => {
  it("opens the camera on Shot carrying the song itself", () => {
    const t = track({ appleUrl: "https://m/1" });
    const r = composerRouteFor(t);
    expect(r.pathname).toBe("/create");
    expect(r.params.mode).toBe("shot");
    expect(soundFromParam(r.params.sound)).toEqual(t);
  });
});

describe("the words are the web's", () => {
  const HERO = readFileSync("src/components/music/SoundHero.tsx", "utf8");
  const GONE = readFileSync("src/components/empty/GoneScreen.tsx", "utf8");
  it("the toasts and the locked note", () => {
    expect(HERO).toContain(`"${SOUND_WORDS.added}"`);
    expect(HERO).toContain(`"${SOUND_WORDS.removed}"`);
    expect(HERO).toContain(`"${SOUND_WORDS.failed}"`);
    expect(HERO).toContain("This sound can&rsquo;t be used for new Shots");
    expect(SOUND_WORDS.locked).toBe("This sound can\u2019t be used for new Shots");
  });
  it("and the gone screen's", () => {
    expect(GONE).toContain(`title: "${SOUND_WORDS.gone.title}"`);
    expect(GONE).toContain(`text: "${SOUND_WORDS.gone.text}"`);
  });
});

describe("the screens (JSX, read as text)", () => {
  const PAGE = code("apps/mobile/app/sound/[trackId].tsx");
  const LIB = code("apps/mobile/src/library/LibrarySounds.tsx");
  const SHEET = code("apps/mobile/src/library/SoundPlaylistSheet.tsx");
  const CAMERA = code("apps/mobile/app/create/index.tsx");

  it("Use, or the reason it can't be used", () => {
    expect(PAGE).toMatch(/\{canUse \? \([\s\S]*?router\.push\(composerRouteFor\(track\)\)[\s\S]*?Use this sound[\s\S]*?\) : \([\s\S]*?\{SOUND_WORDS\.locked\}/);
  });

  it("keep and file only a sound that may be used", () => {
    expect(PAGE).toMatch(/\{canUse && \(\s*<Pressable[\s\S]*?onPress=\{\(\) => void toggleSave\(\)\}/);
    expect(PAGE).toMatch(/\{canUse && \(\s*<Pressable[^>]*accessibilityLabel="Add this sound to a playlist"/);
  });

  it("a refused save puts the bookmark back", () => {
    expect(PAGE).toMatch(/if \(!ok\) \{\s*setSaved\(was\);\s*say\(SOUND_WORDS\.failed, "error"\);/);
  });

  it("filing it keeps it in the Library, so the bookmark fills", () => {
    expect(PAGE).toMatch(/onClose=\{\(changed\) => \{\s*setFiling\(false\);\s*if \(changed\) setSaved\(true\);/);
    expect(SHEET).toMatch(/if \(!ok\) \{\s*say\("Couldn't update playlists"\);\s*return;\s*\}[\s\S]*?onClose\(true\);/);
    expect(SHEET).toMatch(/onClose=\{\(\) => onClose\(false\)\}/);
  });

  it("the sections and the cap", () => {
    expect(PAGE).toMatch(/<Heading>Shots<\/Heading>/);
    expect(PAGE).toMatch(/<Heading>Posts<\/Heading>/);
    expect(PAGE).toMatch(/\(shotCount > SOUND_PAGE_SIZE \|\| postCount > SOUND_PAGE_SIZE\) &&/);
  });

  it("the Library's Use, and the camera taking the song it is handed", () => {
    expect(LIB).toMatch(/onPress=\{\(\) => router\.push\(composerRouteFor\(t\)\)\}[^>]*>\s*<Text style=\{styles\.useText\}>Use<\/Text>/);
    expect(CAMERA).toMatch(/useState<Track \| null>\(\(\) => soundFromParam\(params\.sound\)\)/);
  });
});
