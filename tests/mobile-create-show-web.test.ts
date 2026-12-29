import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The phone's Show creator against the web's Show preview (ShotPreview in
 * show mode), 15 Dec parity pass. Only what cannot be run is read here:
 * the JSX's words and arrangement, and the styles' sizes.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "{}")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

const PHONE = code("apps/mobile/app/create-show.tsx");
const WEB_ALL = code("src/components/create/ShotPreview.tsx");
const WEB = WEB_ALL.slice(WEB_ALL.indexOf('if (mode === "show") {'), WEB_ALL.indexOf("const cover = ("));
const STYLES = PHONE.slice(PHONE.indexOf("const styles = StyleSheet.create"));
const style = (name: string) => {
  const m = STYLES.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`));
  if (!m) throw new Error(`style ${name} not found`);
  return m[1];
};
const PUBLISH = PHONE.slice(PHONE.indexOf("const publish = useCallback"), PHONE.indexOf("if (!picked)"));

describe("the Show preview is the web's", () => {
  it("the picture sits in a rounded frame on black, with a scrim at its foot", () => {
    expect(WEB).toMatch(/rounded-\[26px\] bg-neutral-900/);
    expect(style("frame")).toMatch(/borderRadius: 26, backgroundColor: "#171717"/);
    expect(style("screen")).toMatch(/backgroundColor: "#000", paddingHorizontal: 8/);
    expect(WEB).toMatch(/h-40 bg-gradient-to-t from-black\/70 to-transparent/);
    expect(style("scrim")).toMatch(/height: 160/);
    expect(PHONE).toMatch(/<Stop offset="0" stopColor="#000" stopOpacity=\{0\.7\} \/>/);
  });

  it("a back chevron, 28 at 2.6, over the picture", () => {
    expect(WEB).toMatch(/aria-label="Back to editing"/);
    expect(WEB).toMatch(/<ChevronLeft size=\{28\} strokeWidth=\{2\.6\} \/>/);
    expect(PHONE).toMatch(/accessibilityLabel="Back to editing"/);
    expect(PHONE).toMatch(/<ChevronLeft size=\{28\} strokeWidth=\{2\.6\}/);
  });

  it("the caption: the web's box, placeholder and 280 cap, with the tag limit shown over it", () => {
    expect(WEB_ALL).toMatch(/rounded-2xl border border-white\/15 bg-black\/50 px-4 py-3 text-sm/);
    expect(style("caption")).toMatch(/borderRadius: 16,\s*borderWidth: 1,\s*borderColor: "rgba\(255,255,255,0\.15\)",\s*backgroundColor: "rgba\(0,0,0,0\.5\)",\s*paddingHorizontal: 16,\s*paddingVertical: 12/);
    expect(WEB_ALL).toMatch(/"Say something… use #hashtags"/);
    expect(PHONE).toMatch(/placeholder="Say something… use #hashtags"/);
    expect(WEB_ALL).toMatch(/maxLength=\{280\}/);
    expect(PHONE).toMatch(/const MAX_CAPTION = 280;/);
    expect(PHONE).toMatch(/maxLength=\{MAX_CAPTION\}/);
    expect(WEB).toMatch(/\{TAG_LIMIT_MESSAGE\} \{tagCounter\(caption\)\}/);
    expect(PHONE).toMatch(/\{\(tagRefused \|\| !captionTagsOk\(caption\)\) && \(\s*<Text style=\{styles\.tagLimit\}>\s*\{TAG_LIMIT_MESSAGE\} \{tagCounter\(caption\)\}/);
  });

  it("a caption over the tag limit is stopped before anything posts, as the web's publish does", () => {
    expect(WEB_ALL).toMatch(/if \(!captionTagsOk\(caption\)\) \{\s*setTagRefused\(true\);\s*return;\s*\}/);
    expect(PUBLISH).toMatch(/if \(!captionTagsOk\(caption\)\) \{\s*setTagRefused\(true\);\s*return;\s*\}\s*setBusy\(room\);/);
  });

  it("the share buttons: 44 tall, 15 round, a dark 32 icon tile, 13px extrabold", () => {
    expect(WEB_ALL).toMatch(/flex h-11 items-center gap-2 rounded-\[15px\] pl-1\.5 pr-3\.5 text-\[13px\] font-extrabold text-black/);
    expect(style("shareButton")).toMatch(/gap: 8,\s*height: 44,\s*paddingLeft: 6,\s*paddingRight: 14,\s*borderRadius: 15/);
    expect(WEB_ALL).toMatch(/h-8 w-8 items-center justify-center rounded-\[11px\] bg-black/);
    expect(style("shareTile")).toMatch(/width: 32, height: 32, borderRadius: 11, backgroundColor: "#000"/);
    expect(style("shareText")).toMatch(/fontSize: 13, fontFamily: family\.extrabold/);
    // The lime button's icon is lime on its black tile; the white one's is white.
    expect(PHONE).toMatch(/<Globe size=\{15\} color="#fff" \/>/);
    expect(PHONE).toMatch(/<HypeIcon size=\{15\} color=\{palette\.accent\}/);
  });
});

describe("a video Show goes through the Shot editor, as the web's does", () => {
  const SCREEN = code("apps/mobile/app/create-show.tsx");
  const EDITOR_SRC = code("apps/mobile/src/create/ShotEditor.tsx");
  const WEB_CREATE = code("src/components/create/CreateScreen.tsx");

  it("the web passes the editor a Show's 30 seconds, and so does the phone", () => {
    expect(WEB_CREATE).toMatch(/maxSecs=\{mode === "show" \? MAX_SHOW_SECS : MAX_SHOT_SECS\}/);
    expect(SCREEN).toMatch(/<Editor[\s\S]*?maxSecs=\{MAX_SHOW_SECS\}\s*\/>/);
  });

  it("a clip opens in the editor; a photo does not", () => {
    expect(SCREEN).toMatch(/useState\(\(\) => !!handed && !handedProblem && handed\.isVideo\)/);
    expect(SCREEN).toMatch(/setEditing\(next\.isVideo\);/);
    expect(SCREEN).toMatch(/if \(picked\.isVideo && editing\) \{/);
  });

  it("the window starts as core's default for 30 seconds", () => {
    expect(SCREEN).toMatch(/defaultTrim\(handed\.duration, MAX_SHOW_SECS\)/);
    expect(SCREEN).toMatch(/defaultTrim\(next\.duration, MAX_SHOW_SECS\)/);
  });

  it("Next goes on only while the window fits", () => {
    expect(SCREEN).toMatch(/if \(trimProblem\(trim, MAX_SHOW_SECS\)\) return;\s*setTool\(null\);\s*setEditing\(false\);/);
  });

  it("back from the preview returns to the editor for a clip", () => {
    // 17 Dec 2026: and to the arranging step for a photo, now that a photo
    // Show is arranged before it is captioned (tests/mobile-show-arrange).
    expect(SCREEN).toContain("const backToEditing = () => (picked?.isVideo ? setEditing(true) : setArranged(null));");
    expect(SCREEN).toContain("onPress={backToEditing}");
  });

  it("the preview loops the chosen window", () => {
    expect(SCREEN).toMatch(/<ShowClip uri=\{picked\.uri\} trim=\{trim\} \/>/);
    expect(SCREEN).toMatch(/if \(player\.currentTime >= trim\.end \|\| player\.currentTime < trim\.start - 0\.25\) seek\(player, trim\.start\);/);
  });

  it("the drag clamps to the editor's limit", () => {
    expect(EDITOR_SRC).toMatch(/clampTrim\(d\.from\.start \+ \(dx \/ d\.width\) \* d\.duration, d\.from\.end, d\.duration, d\.maxSecs\)/);
    expect(EDITOR_SRC).toMatch(/clampTrim\(d\.from\.start, d\.from\.end \+ \(dx \/ d\.width\) \* d\.duration, d\.duration, d\.maxSecs\)/);
    expect(EDITOR_SRC).toMatch(/useDrag\(\{ trim, at: 0, width, duration, maxSecs \}\)/);
    expect(EDITOR_SRC).toMatch(/of up to \$\{fmtSecs\(maxSecs\)\}/);
  });
});
