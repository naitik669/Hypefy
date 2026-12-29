import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { newPost, PHOTO_BUCKET } from "../apps/mobile/src/create/post";
import { DESTINATIONS } from "../packages/core/src/navigation";
import { extractHashtags, extractMentions } from "../packages/core/src/content-utils";

/**
 * Taking a photo and posting it.
 *
 * The row this writes is read by the website, by the feed, by every
 * grid and share card — so the shape matters more than the screen does,
 * and it is what most of this tests.
 */

const WEB_UPLOAD = "src/components/upload/UploadProvider.tsx";
const POST = "apps/mobile/src/create/post.ts";
const SCREEN = "apps/mobile/app/create/post.tsx";
const PREP = "apps/mobile/src/create/photo-prep.ts";
const RENDER = "apps/mobile/src/create/render.ts";
const LAYOUT = "apps/mobile/app/(tabs)/_layout.tsx";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function body(path: string): string {
  return read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

function code(path: string): string {
  return read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("the row a phone post writes is the row the website writes", () => {
  it("image_urls is the photos, and never null", () => {
    /*
     * A NOT NULL column with a `[]` default. Sending null breaks a
     * text-only post, which is the web's own note.
     */
    expect(newPost({ userId: "u", caption: "hi", urls: ["a.jpg"] }).image_urls).toEqual([
      "a.jpg",
    ]);
    expect(newPost({ userId: "u", caption: "hi", urls: [] }).image_urls).toEqual([]);
  });

  it("media is null for a post with no photo, not an empty array", () => {
    // "Nothing to describe" and "describes nothing" are different, and a
    // reader checking `media` for truthiness sees the difference.
    expect(newPost({ userId: "u", caption: "hi", urls: [] }).media).toBeNull();
    expect(newPost({ userId: "u", caption: "hi", urls: ["a.jpg"] }).media).toEqual([
      { kind: "image", url: "a.jpg", alt: null },
    ]);
  });

  it("image_url is the cover, decided by core rather than taken as the first", () => {
    /*
     * For a photo post they are the same. They are not for a post that
     * opens with a clip — which would otherwise have no thumbnail
     * anywhere a grid or a share card looks — and taking `urls[0]` here
     * would be right today and wrong the moment video capture lands.
     */
    expect(newPost({ userId: "u", caption: "", urls: ["a.jpg", "b.jpg"] }).image_url).toBe(
      "a.jpg",
    );
    expect(newPost({ userId: "u", caption: "words only", urls: [] }).image_url).toBeNull();
    expect(body(POST)).toMatch(/image_url: coverOf\(slots\)/);
    expect(body(POST), "the cover is being guessed rather than asked for").not.toMatch(
      /image_url: args\.urls\[0\]/,
    );
  });

  it("hashtags and mentions come from core, so a caption indexes the same", () => {
    const caption = "golden hour with @maya #art #photography";
    const row = newPost({ userId: "u", caption, urls: [] });
    expect(row.hashtags).toEqual(extractHashtags(caption));
    expect(row.mentions).toEqual(extractMentions(caption));
    expect(row.hashtags.length).toBeGreaterThan(0);
    expect(row.mentions.length).toBeGreaterThan(0);
  });

  it("the caption is trimmed, and what is indexed is what is stored", () => {
    const row = newPost({ userId: "u", caption: "  #art  ", urls: [] });
    expect(row.caption).toBe("#art");
    expect(row.hashtags).toEqual(extractHashtags("#art"));
  });

  it("and the website writes the same four fields the same way", () => {
    const web = code(WEB_UPLOAD);
    expect(web).toMatch(/image_url: coverOf\(slots\)/);
    expect(web).toMatch(/image_urls: urls/);
    expect(web).toMatch(/media: slots\.length \? slots : null/);
  });
});

describe("where a photo goes", () => {
  it("the website's bucket", () => {
    expect(PHOTO_BUCKET).toBe("post-images");
    // Through bucketFor since uploads moved to putObject (lib/storage-put),
    // which reports bytes and can be stopped; same bucket name.
    expect(code(WEB_UPLOAD)).toMatch(/bucketFor\("post-images"/);
  });

  // Where each photo goes under the author's id, and that nothing is
  // overwritten, is driven in mobile-create-photos.test.ts
  // (uploadPreparedPhoto), which replaced photoPath on 14 Dec.
});

describe("the upload failure that would be invisible", () => {
  it("bytes are read from the rendered photo, not handed over as a file object", () => {
    /*
     * supabase-js cannot take a React Native file object: it uploads zero
     * bytes and reports success, so the post appears with a broken
     * picture and nothing anywhere says why.
     *
     * 14 Dec: the composer renders through the shared renderWithManipulator
     * (src/create/render.ts) rather than its own copy, so that is read.
     */
    const render = body(RENDER);
    expect(render).toMatch(/await fetch\(saved\.uri\)/);
    expect(render).toMatch(/return res\.arrayBuffer\(\)/);
    expect(body(PREP)).toMatch(/body: ArrayBuffer/);
    expect(body(SCREEN)).toMatch(/await preparePhoto\(p\.shown, renderWithManipulator\)/);
  });

  it("and the reason is written where someone might simplify it away", () => {
    expect(read(RENDER)).toMatch(/zero bytes/);
    expect(read(PREP)).toMatch(/zero bytes/);
  });

  it("posting goes through publishPost, which writes no post after a failed upload", () => {
    // That ordering is driven in mobile-create-photos.test.ts; this pins
    // that the screen uses it rather than uploading and inserting itself.
    const src = body(SCREEN);
    const post = src.slice(src.indexOf("const post = useCallback"), src.indexOf("const onHeroScroll"));
    expect(post).toMatch(/await publishPost\(/);
    expect(post, "the screen writes posts itself").not.toMatch(/\.from\("posts"\)|\.upload\(/);
  });

  it("and every failure keeps the photos and words, so nothing is lost", () => {
    // 14 Dec: there is no review stage to return to any more (the composer
    // is two pages, as the web's); a failure leaves everything where it was
    // and lets Post be pressed again.
    const src = body(SCREEN);
    const post = src.slice(src.indexOf("const post = useCallback"), src.indexOf("const onHeroScroll"));
    const errorPath = post.slice(post.indexOf('if ("error" in result)'), post.indexOf('router.replace("/home")'));
    expect(errorPath).toMatch(/setError\(result\.error\)/);
    expect(errorPath).toMatch(/setSubmitted\(false\)/);
    const catchPath = post.slice(post.indexOf("} catch (e)"));
    expect(catchPath).toMatch(/setSubmitted\(false\)/);
    expect(post, "a failure throws the photos away").not.toMatch(/setPics\(/);
  });

  it("a seventh hashtag is refused as it is typed, as on the web", () => {
    // 14 Dec: caption and body count together, as the web's editCaption.
    const src = body(SCREEN);
    const edit = src.slice(src.indexOf("const editCaption"), src.indexOf("const back = useCallback"));
    expect(edit).toMatch(/acceptCaptionEdit\(caption \+ " " \+ body, next \+ " " \+ body\)/);
    expect(edit).toMatch(/acceptCaptionEdit\(caption \+ " " \+ body, caption \+ " " \+ next\)/);
    expect(src).toMatch(/onChangeText=\{\(t\) => editCaption\(t\.slice\(0, MAX_CAPTION\)\)\}/);
    expect(src).toMatch(/TAG_LIMIT_MESSAGE/);
  });

  it("the gallery picks several photos, in order, and only as many as are left", () => {
    const src = body(SCREEN);
    const pick = src.slice(src.indexOf("const pick = useCallback"), src.indexOf("const changeShape = useCallback"));
    expect(pick).toMatch(/launchImageLibraryAsync\(/);
    expect(pick).toMatch(/allowsMultipleSelection: true/);
    expect(pick).toMatch(/selectionLimit: room/);
    expect(pick).toMatch(/orderedSelection: true/);
    expect(pick).toMatch(/mediaTypes: \["images"\]/);
    expect(pick).toMatch(/mergePicks\(\s*pics\.map\(\(p\) => p\.orig\)/);
  });
});

describe("the composer has no camera, as the web's has none", () => {
  it("photos come from the gallery; the camera is the Create screen's", () => {
    /*
     * 14 Dec: this screen was a camera that took one photo. The web's
     * composer is a picker, and its camera lives on the Create screen, so
     * this one is too (app/create/index.tsx asks for the camera there).
     */
    expect(body(SCREEN)).not.toMatch(/useCameraPermissions|CameraView|takePictureAsync/);
    expect(body("apps/mobile/app/create/index.tsx")).toMatch(/useCameraPermissions\(\)/);
    expect(body("apps/mobile/app/_layout.tsx"), "permission is asked at launch").not.toMatch(
      /useCameraPermissions/,
    );
  });

  it("and the manifest carries the strings a store review reads", () => {
    /*
     * **The microphone rationale is gone, and its absence is the
     * assertion now.** It was set up here in preparation for video
     * capture, which was then deliberately left out — so the app was
     * declaring a microphone permission, and a reason for it, for a
     * feature it does not have. Play wants a demonstrable in-app use, and
     * a social app asking for the microphone with no voice feature is a
     * review risk as well as a trust problem.
     *
     * The pairing lives in tests/mobile-permissions.test.ts, which fails
     * both ways: when a permission is requested without its feature, and
     * when the feature arrives without the permission. So the day video
     * capture lands, that is what says to put this back.
     */
    const app = JSON.parse(read("apps/mobile/app.json"));
    const camera = app.expo.plugins.find(
      (p: unknown) => Array.isArray(p) && p[0] === "expo-camera",
    );
    expect(camera, "expo-camera is not configured as a plugin").toBeTruthy();
    expect(camera[1].cameraPermission).toMatch(/Hypefy/);
    // 14 Dec: declared ahead of the recorder, for the one 1.3.0 build; the
    // ratchet that keeps that honest is DECLARED_AHEAD in mobile-permissions.
    expect(camera[1].microphonePermission).toMatch(/voice notes/);
  });
});

describe("the screen can be reached, and what it does not do", () => {
  it("a create button in the bar, as the web has", () => {
    /*
     * Creating is an ACTION, not a place — it is deliberately not in
     * core's DESTINATIONS, and the web renders a button between its nav
     * items for the same reason.
     */
    expect(DESTINATIONS.some((d) => d.href === "/create"), "create became a destination").toBe(
      false,
    );
    // 14 Dec 2026: the bar is BottomBar, the web's BottomNav, and the
    // button lives there (tests/mobile-bottom-bar.test.ts pins its place).
    const bar = body("apps/mobile/src/nav/BottomBar.tsx");
    expect(bar).toMatch(/accessibilityLabel="Create"\s*onPress=\{\(\) => router\.push\("\/create"\)\}/);
    expect(body(LAYOUT)).toMatch(/tabBar=\{\(props\) => <BottomBar \{\.\.\.props\} \/>\}/);
    expect(existsSync(SCREEN)).toBe(true);
  });

  it("the slot it hangs on redirects rather than showing a blank tab", () => {
    const slot = body("apps/mobile/app/(tabs)/create-slot.tsx");
    expect(slot).toMatch(/<Redirect href="\/create" \/>/);
  });

  it("the composer has a way out, which asks before anything is lost", () => {
    const src = body(SCREEN);
    const back = src.slice(src.indexOf("const back = useCallback"), src.indexOf("const post = useCallback"));
    expect(back).toMatch(/if \(step !== 0\) return setStep\(0\)/);
    expect(back).toMatch(/if \(hasWork\(pics\.length, caption, body, pollOptions\)\) return setLeaving\(true\)/);
    expect(back).toMatch(/router\.back\(\)/);
  });

  it("posting goes to Home rather than back to a loaded composer", () => {
    // Going back to a composer still holding a posted photo is a way to
    // post it twice.
    const src = body(SCREEN);
    expect(src).toMatch(/router\.replace\("\/home"\)/);
  });

  it("and what else the web does is written down", () => {
    const src = read(POST);
    for (const absent of ["Video, songs, scheduling and drafts", "background upload queue", "failed half-way"]) {
      expect(src, `${absent} is no longer recorded as absent`).toContain(absent);
    }
  });
});
