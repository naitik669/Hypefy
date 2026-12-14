import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";

/**
 * The app asks for nothing it does not use.
 *
 * Not a tidiness rule. Play requires a sensitive permission to have a
 * demonstrable in-app use, and a social app asking for the microphone with
 * no voice feature anywhere is both a review risk and the kind of thing
 * that loses a person's trust before they have posted anything. The
 * permission is shown on the store listing and in Android's own settings,
 * where there is nothing to point at as the reason.
 *
 * Three were being shipped for features this app does not have:
 *
 *  - **RECORD_AUDIO**, because `expo-camera`'s `recordAudioAndroid` was
 *    set true in preparation for video capture — which was then
 *    deliberately left out (a Shot needs a trim, a poster frame and an
 *    upload that survives backgrounding). The permission stayed.
 *  - **NSMicrophoneUsageDescription** on iOS, from the same plugin's
 *    `microphonePermission` string. Apple is stricter about an unused
 *    usage description than Google is about an unused permission.
 *  - **The barcode scanner**, which defaults ON and pulls in Google's ML
 *    Kit barcode dependency. Nothing in this app scans anything.
 *
 * **Each assertion below is a PAIRING, not a value.** It fails when a
 * permission is requested without the feature that needs it, and equally
 * when the feature arrives without the permission — so the day video
 * capture lands, this test is what says to turn the microphone back on,
 * rather than someone discovering it at the camera screen.
 */

const appJson = () =>
  JSON.parse(readFileSync("apps/mobile/app.json", "utf8")) as {
    expo: { plugins: (string | [string, Record<string, unknown>])[] };
  };

function cameraOptions(): Record<string, unknown> {
  const entry = appJson().expo.plugins.find(
    (p): p is [string, Record<string, unknown>] => Array.isArray(p) && p[0] === "expo-camera",
  );
  expect(entry, "expo-camera is no longer configured").toBeTruthy();
  return entry![1];
}

/** Every source file in the app, so a feature cannot hide in a new folder. */
function appSources(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = `${dir}/${name}`;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(path)) out.push(path);
    }
  };
  walk("apps/mobile/src");
  walk("apps/mobile/app");
  return out;
}

/** Code only: a doc comment explaining an absence must not read as the feature. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

function appUses(pattern: RegExp): string[] {
  return appSources().filter((p) => pattern.test(code(p)));
}

/**
 * 14 Dec 2026: the microphone is declared AHEAD of its feature, once, on
 * purpose. Native permissions are baked into a build, each build costs an
 * hour of queue and an install, and voice notes and Shot recording are the
 * next things the phone gets. So the 1.3.0 build carries RECORD_AUDIO
 * before any code records.
 *
 * That is only acceptable on an internal build, and the ratchet below keeps
 * it honest both ways: while nothing records, the microphone must be listed
 * in DECLARED_AHEAD (so the debt is written down, not forgotten); the day a
 * recorder lands, the list must drop it. Before a PRODUCTION build goes to
 * Play, DECLARED_AHEAD must be empty: either a recorder exists, or the
 * microphone comes back out.
 */
// Emptied 14 Dec 2026: the create screen records Shots (app/create/index.tsx,
// recordAsync), so the microphone is used, not declared ahead.
const DECLARED_AHEAD: string[] = [];

describe("the microphone: declared for voice notes and Shot sound", () => {
  const recorders = () => appUses(/recordAsync|useAudioRecorder|AudioRecorder|requestRecordingPermissionsAsync/);

  it("declared ahead of its feature only while it is written down as such, and never after", () => {
    if (recorders().length === 0) {
      expect(DECLARED_AHEAD, "the microphone is declared with nothing recording and nobody said so").toContain(
        "microphone",
      );
    } else {
      expect(DECLARED_AHEAD, "a recorder exists now: take the microphone off DECLARED_AHEAD").not.toContain(
        "microphone",
      );
    }
  });

  it("Android asks for RECORD_AUDIO through the camera, for Shots with sound", () => {
    expect(cameraOptions().recordAudioAndroid).toBe(true);
  });

  it("and every rationale names what it is for", () => {
    const app = appJson();
    const options = (name: string) =>
      (app.expo.plugins.find((p) => Array.isArray(p) && p[0] === name) as [string, Record<string, unknown>])[1];
    for (const name of ["expo-camera", "expo-image-picker", "expo-audio"]) {
      expect(String(options(name).microphonePermission), name).toMatch(/voice notes/);
    }
    expect(String(options("expo-image-picker").photosPermission)).toMatch(/photo/);
  });

  it("no background audio, so no foreground service Play would ask about", () => {
    const app = appJson();
    const audio = (app.expo.plugins.find((p) => Array.isArray(p) && p[0] === "expo-audio") as [
      string,
      Record<string, unknown>,
    ])[1];
    // Both default to declaring FOREGROUND_SERVICE(_MEDIA_PLAYBACK), which
    // needs a Play foreground-service declaration. Measured on a local
    // prebuild, 14 Dec: with these false, neither is in the manifest.
    expect(audio.enableBackgroundPlayback).toBe(false);
    expect(audio.enableBackgroundRecording).toBe(false);
  });

  it("the camera rationale describes what the app actually does", () => {
    /*
     * It said "to record Shots and take photos". Recording is not
     * implemented, and a rationale that names a feature the app does not
     * have is the same problem as the permission itself: Play reads it,
     * and so does the person deciding whether to allow it.
     */
    // 14 Dec: it names Shots again, which the 1.3.0 build is for; see
    // DECLARED_AHEAD above for the same honesty rule applied to the mic.
    const reason = String(cameraOptions().cameraPermission ?? "");
    expect(reason).toMatch(/photo/i);
    expect(reason).toMatch(/Shots/);
  });
});

describe("the barcode scanner is not shipped, because nothing scans", () => {
  it("nothing in the app scans a code", () => {
    expect(appUses(/onBarcodeScanned|barcodeScannerSettings|BarCodeScanner/)).toEqual([]);
  });

  it("so it is switched off rather than left at its default", () => {
    // It defaults to TRUE, which is why this has to be stated: leaving it
    // out ships Google's ML Kit barcode dependency for nothing.
    expect(cameraOptions().barcodeScannerEnabled).toBe(false);
  });
});

describe("what the app does request, it uses", () => {
  it("the camera, which the create screen opens", () => {
    /*
     * Both halves, separately. Written as one alternation it said only
     * that EITHER appeared, so dropping the permission request while
     * keeping the view — the exact shape of "we declare a permission
     * nothing asks for" — stayed green. An `||` in an assertion is the
     * scope error wearing a different hat.
     */
    expect(appUses(/useCameraPermissions/), "nothing requests camera permission").not.toEqual([]);
    expect(appUses(/CameraView/), "nothing renders a camera").not.toEqual([]);
    expect(cameraOptions().cameraPermission).toBeTruthy();
  });

  it("notifications, which the push nudge asks for", () => {
    expect(appUses(/requestPermissionsAsync/).length).toBeGreaterThan(0);
    const plugins = appJson().expo.plugins.map((p) => (Array.isArray(p) ? p[0] : p));
    expect(plugins).toContain("expo-notifications");
  });

  it("and video, which is playback and needs no permission at all", () => {
    /*
     * Worth pinning: playing sound requires nothing, and it would be easy
     * to add a permission for it by mistake while reasoning about audio.
     * expo-notifications contributes RECEIVE_BOOT_COMPLETED and
     * POST_NOTIFICATIONS and nothing else — in particular no
     * SCHEDULE_EXACT_ALARM, which Play scrutinises hardest and which a
     * local-notification feature would pull in.
     */
    const manifest = readFileSync(
      "node_modules/expo-notifications/android/src/main/AndroidManifest.xml",
      "utf8",
    );
    expect(manifest).toMatch(/POST_NOTIFICATIONS/);
    expect(manifest).toMatch(/RECEIVE_BOOT_COMPLETED/);
    expect(manifest, "an exact-alarm permission would need its own Play declaration").not.toMatch(
      /SCHEDULE_EXACT_ALARM/,
    );
  });
});
