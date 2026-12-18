import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { DURATIONS, fromAsset, fromParams, nextDuration, toParams } from "../apps/mobile/src/create/handoff";

/*
 * The phone's create screen, held to the web's CreateScreen
 * (src/components/create/CreateScreen.tsx), 14 Dec 2026. Until now the
 * bar's (+) opened a photo camera, where the web's opens the Shot creator
 * with nothing recording.
 *
 * The handoff to the editors is run; JSX and styles are read as text,
 * comments stripped.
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

const WEB = code("src/components/create/CreateScreen.tsx");
const WEB_NOTE = code("src/components/create/CreateExtras.tsx");
const PHONE = code("apps/mobile/app/create/index.tsx");
const SHOT = code("apps/mobile/app/create-shot.tsx");
const SHOW = code("apps/mobile/app/create-show.tsx");

describe("handing the pick to the editor", () => {
  const clip = { uri: "file:///c.mp4", mime: "video/mp4", size: 1234, duration: 7.5, isVideo: true, width: 1080, height: 1920 };

  it("reads back what was sent", () => {
    expect(fromParams(toParams(clip))).toEqual(clip);
    const photo = { ...clip, mime: null, size: null, duration: 0, isVideo: false };
    expect(fromParams(toParams(photo))).toEqual(photo);
  });

  it("nothing handed over, or nothing usable, is null: the editor opens the gallery", () => {
    expect(fromParams({})).toBeNull();
    expect(fromParams({ ...toParams(clip), uri: "" })).toBeNull();
    expect(fromParams({ ...toParams(clip), duration: "soon" })).toBeNull();
    expect(fromParams({ ...toParams(clip), duration: "-1" })).toBeNull();
  });

  it("a size that does not read is unknown, not zero", () => {
    expect(fromParams({ ...toParams(clip), size: "lots" })?.size).toBeNull();
  });

  it("takes the first of a repeated param", () => {
    expect(fromParams({ ...toParams(clip), uri: ["file:///a.mp4", "file:///b.mp4"] })?.uri).toBe("file:///a.mp4");
  });

  it("a picker asset's milliseconds become seconds, and its type says video", () => {
    expect(fromAsset({ uri: "u", duration: 4500, type: "video", width: 1, height: 2 })).toEqual({
      uri: "u", mime: null, size: null, duration: 4.5, isVideo: true, width: 1, height: 2,
    });
    expect(fromAsset({ uri: "u", type: "image", width: 1, height: 2 }).isVideo).toBe(false);
  });

  it("both editors take what is handed over before opening the gallery", () => {
    // Read once, as the starting state; the gallery only when nothing came.
    expect(SHOT).toMatch(/const h = fromParams\(params\);\s*return h\?\.isVideo \? \{/);
    expect(SHOT).toMatch(/useState<Stage>\(\(\) =>\s*handed && !handedProblem \? \{ kind: "edit", video: handed \} : \{ kind: "picking" \},/);
    expect(SHOT).toMatch(/const handedProblem = handed \? shotProblem\(handed\) : null;/);
    expect(SHOW).toMatch(/const \[handed\] = useState\(\(\) => fromParams\(params\)\);/);
    expect(SHOW).toMatch(/useState<Picked \| null>\(\(\) => \(handed && !handedProblem \? handed : null\)\)/);
    expect(SHOW).toMatch(/const handedProblem = handed \? showProblem\(handed\) : null;/);
    for (const src of [SHOT, SHOW]) {
      expect(src).toMatch(/if \(handed\) return;\s*const timer = setTimeout\(\(\) => void pick\(\), 0\);/);
      expect(src).toMatch(/useState<string \| null>\(handedProblem\)/);
    }
    // 16 Dec 2026: a Show also carries on an Add yours's collab id, if it came with one.
    // 18 Dec 2026: a Shot also carries the camera's song (tests/mobile-shot-songs).
    expect(PHONE).toMatch(/if \(mode === "show"\) \{\s*router\.push\(\{ pathname: "\/create-show", params: \{ \.\.\.toParams\(h\), \.\.\.\(collab \? \{ collab \} : \) \} \}\);\s*return;\s*\}\s*router\.push\(\{ pathname: "\/create-shot", params: \{ \.\.\.toParams\(h\), \.\.\.\(track \? \{ sound: soundToParam\(track\) \} : \) \} \}\);/);
  });
});

describe("the length cap", () => {
  it("is the web's DURATIONS, cycled in order", () => {
    expect(WEB).toMatch(/const DURATIONS = \[15, 30, 60\];/);
    expect([...DURATIONS]).toEqual([15, 30, 60]);
    expect(nextDuration(15)).toBe(30);
    expect(nextDuration(30)).toBe(60);
    expect(nextDuration(60)).toBe(15);
  });

  it("caps the recording, and the shutter stops one that is running", () => {
    expect(PHONE).toMatch(/cam\.recordAsync\(\{ maxDuration: maxSeconds \}\)/);
    expect(PHONE).toMatch(/if \(recording\) \{\s*cam\.stopRecording\(\);\s*return;\s*\}/);
  });

  it("asks for the microphone before recording, and says so when refused", () => {
    const shutter = PHONE.slice(PHONE.indexOf("const onShutter"), PHONE.indexOf("const started = Date.now()"));
    expect(shutter).toMatch(/if \(!micPermission\?\.granted\) \{\s*const asked = await requestMic\(\);\s*if \(!asked\.granted\) \{/);
  });
});

describe("the screen is the web's", () => {
  it("the four modes in the web's order, Shot first to open", () => {
    const labels = (src: string) => [...src.matchAll(/\{ id: "(\w+)", label: "(\w+)" \}/g)].map((m) => m[2]);
    expect(labels(WEB.slice(WEB.indexOf("const MODES"), WEB.indexOf("const DURATIONS")))).toEqual(["Post", "Shot", "Show", "Live"]);
    expect(labels(PHONE.slice(PHONE.indexOf("const MODES"), PHONE.indexOf("const NOTE_MS")))).toEqual(["Post", "Shot", "Show", "Live"]);
    // 16 Dec 2026: Shot first unless ?mode=show (from an Add yours, the web's
    // /create?mode=show), which opens on the Show camera.
    expect(PHONE).toMatch(/useState<Mode>\(\(\) => \(params\.mode === "show" \? "show" : "shot"\)\)/);
    expect(PHONE).toMatch(/useState<Source>\(\(\) => \(params\.mode === "show" \? "camera" : "pick"\)\)/);
  });

  it("Post goes to the composer, Show to its camera, Live says it is not built", () => {
    expect(WEB).toMatch(/router\.push\("\/create\/post"\)/);
    expect(PHONE).toMatch(/if \(m\.id === "post"\) \{\s*router\.push\("\/create\/post"\);/);
    expect(PHONE).toMatch(/setSource\(m\.id === "show" \? "camera" : "pick"\)/);
    expect(PHONE).toMatch(/if \(m\.id === "live"\) \{\s*sayUnderConstruction\("live"\);/);
    expect(WEB).toMatch(/const NOTE_MS = 2600;/);
    expect(PHONE).toMatch(/const NOTE_MS = 2600;/);
    for (const words of ["🚧 In development", "Oops, you just tried to enter a construction area."]) {
      expect(WEB_NOTE).toContain(words);
      expect(PHONE).toContain(words);
    }
  });

  // 17 Dec 2026, design CM2 (he picked it on the camera canvas): the mode
  // pills became a strip in capitals with a lime line under the one you are
  // on, in a black foot between the gallery and flip.
  it("the modes: capitals, 13px, 0.12em, white when on with an 18x3 lime line, white/60 off, Live white/50", () => {
    expect(WEB).toContain("flex flex-col items-center px-0.5 text-[13px] uppercase tracking-[0.12em] transition");
    expect(WEB).toContain(`? "font-extrabold text-white"`);
    expect(WEB).toContain(`? "font-bold text-white/50"`);
    expect(WEB).toContain(`: "font-bold text-white/60 hover:text-white/80"`);
    expect(WEB).toContain("mt-1.5 block h-[3px] w-[18px] rounded-full ${mode === m.id ? \"bg-accent\" : \"bg-transparent\"}");
    expect(styleBlock(PHONE, "modeText")).toMatch(/color: "rgba\(255, 255, 255, 0\.6\)", fontFamily: family\.bold, fontSize: 13, letterSpacing: 1\.56, textTransform: "uppercase" /);
    expect(styleBlock(PHONE, "modeTextOn")).toMatch(/color: "#ffffff", fontFamily: family\.extrabold /);
    expect(styleBlock(PHONE, "modeTextLive")).toMatch(/color: "rgba\(255, 255, 255, 0\.5\)" /);
    expect(styleBlock(PHONE, "modeLine")).toMatch(/marginTop: 6, width: 18, height: 3, borderRadius: 999, backgroundColor: "transparent" /);
    expect(styleBlock(PHONE, "modeLineOn")).toMatch(/backgroundColor: palette\.accent /);
    expect(PHONE).toMatch(/style=\{\[styles\.modeLine, mode === m\.id && styles\.modeLineOn\]\}/);
    expect(WEB).toContain(`<div className="flex items-start gap-[13px]">`);
    expect(styleBlock(PHONE, "modes")).toMatch(/flexDirection: "row", alignItems: "flex-start", gap: 13 /);
  });

  it("the foot: black, gallery squircle left, modes, flip right", () => {
    expect(WEB).toContain(`flex items-center justify-between bg-black px-[22px] pb-[max(1rem,var(--sab))] pt-3`);
    expect(styleBlock(PHONE, "foot")).toMatch(/flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#000000", paddingHorizontal: 22, paddingTop: 12 /);
    expect(WEB).toContain(`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border-2 border-white text-white`);
    expect(styleBlock(PHONE, "gallery")).toMatch(/width: 44, height: 44, borderRadius: 14, borderWidth: 2, borderColor: "#ffffff",/);
    for (const src of [WEB, PHONE]) {
      const foot = src.slice(src.indexOf(src === WEB ? "data-create-foot" : "styles.foot,"));
      expect(foot.indexOf('"Gallery"')).toBeGreaterThan(-1);
      expect(foot.indexOf('"Gallery"')).toBeLessThan(foot.indexOf("MODES.map"));
      expect(foot.indexOf("MODES.map")).toBeLessThan(foot.indexOf('"Flip camera"'));
    }
  });

  it("the shutter: the white Record pill, or an 84px white ring with a 64px white fill", () => {
    expect(WEB).toContain(`rounded-pill bg-white px-6 py-3.5 text-sm font-bold text-black`);
    expect(styleBlock(PHONE, "recordPill")).toMatch(/backgroundColor: "#ffffff", paddingHorizontal: 24, paddingVertical: 14 /);
    expect(PHONE).toMatch(/\{mode === "show" \? "Take one" : "Record"\}/);
    expect(WEB).toContain(`relative flex h-[84px] w-[84px] items-center justify-center rounded-full border-[5px] border-white`);
    expect(styleBlock(PHONE, "shutter")).toMatch(/width: 84, height: 84, borderRadius: 42, borderWidth: 5, borderColor: "#ffffff"/);
    expect(WEB).toContain(`rec.recording ? "h-7 w-7 rounded-md bg-danger" : "h-[64px] w-[64px] rounded-full bg-white"`);
    expect(styleBlock(PHONE, "shutterDot")).toMatch(/width: 64, height: 64, borderRadius: 32, backgroundColor: "#ffffff" /);
    expect(styleBlock(PHONE, "shutterStop")).toMatch(/width: 28, height: 28, borderRadius: 6, backgroundColor: palette\.danger/);
    // The wedge covers the whole shutter, ring included (the web's inset -5).
    expect(WEB).toContain(`absolute inset-[-5px] rounded-full`);
    expect(PHONE).toMatch(/<Svg width=\{84\} height=\{84\} style=\{styles\.wedge\}/);
    expect(styleBlock(PHONE, "wedge")).toMatch(/position: "absolute", left: -5, top: -5 /);
  });

  it("the tool column is on the left: Length then Effects on a Shot's camera, w-14 buttons", () => {
    expect(WEB).toContain(`flex w-14 flex-col items-center gap-0.5 py-2 text-white`);
    expect(styleBlock(PHONE, "railButton")).toMatch(/width: 56, alignItems: "center", gap: 2, paddingVertical: 8 /);
    expect(WEB).toContain("absolute left-3 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-3.5");
    expect(PHONE).toMatch(/\n\s*leftTools: \{ position: "absolute", left: 12, top: "50%", transform: \[\{ translateY: "-50%" \}\], zIndex: 30, alignItems: "center", gap: 14 \}/);
    const rail = PHONE.slice(PHONE.indexOf("<View style={styles.leftTools}>"), PHONE.indexOf("<View style={styles.bottom}>"));
    expect(rail).toContain("<Timer");
    expect(rail.indexOf("<Timer")).toBeLessThan(rail.indexOf("<Sparkles"));
    expect(rail).toMatch(/caption=\{`\$\{maxSeconds\}s`\}/);
    expect(rail).toMatch(/note === "effects" && <ConstructionNote side="right" \/>/);
    expect(WEB).toMatch(/note === "effects" && <ConstructionNote side="right" \/>/);
    // Flip moved to the foot: nothing on the right any more.
    expect(PHONE).not.toContain("rightRail");
    expect(rail).not.toContain("<RefreshCw");
  });

  it("the top bar: close, the flash in the middle, a spacer for the gear", () => {
    for (const src of [WEB, PHONE]) {
      expect(src).toMatch(/"Close the camera" : "Close"/);
      expect(src).toMatch(/torch \? "Flash on" : "Flash off"/);
    }
    // A Shot's camera steps back to choosing; anything else leaves.
    expect(WEB).toMatch(/onClick=\{\(\) => \(wantsCamera && mode !== "show" \? setSource\("pick"\) : close\(\)\)\}/);
    expect(PHONE).toMatch(/if \(wantsCamera && mode !== "show"\) setSource\("pick"\);\s*else router\.back\(\);/);
    // The flash: only where the camera has a torch on the web; the back
    // camera on the phone, which is the one with the light.
    expect(WEB).toMatch(/\{wantsCamera && torchable \? \(/);
    expect(PHONE).toMatch(/\{wantsCamera && !camDenied && facing === "back" \? \(/);
    expect(PHONE).toMatch(/enableTorch=\{torch && facing === "back"\}/);
    // A new stream starts with its torch off, so the button must say off too.
    expect(WEB).toMatch(/setTorchable\(cam\.ready && canTorch\(cam\.streamRef\.current\?\.getVideoTracks\(\)\[0\]\)\);\s*setTorchOn\(false\);\s*\}\);\s*return \(\) => \{\s*dropped = true;\s*\};\s*\}, \[cam\.ready, cam\.facing, cam\.streamRef\]\);/);
    // A flip turns it off on both.
    expect(WEB).toMatch(/setTorchOn\(false\);\s*cam\.flip\(\);/);
    expect(PHONE).toMatch(/setTorch\(false\);\s*setFacing\(/);
  });

  it("the background before the camera is the web's elevated-to-black fade", () => {
    expect(WEB).toContain(`absolute inset-0 bg-gradient-to-b from-elevated to-black`);
    expect(PHONE).toMatch(/<Stop offset="0" stopColor=\{palette\.elevated\} \/>\s*<Stop offset="1" stopColor="#000000" \/>/);
  });

  it("the camera is asked for on the screen, only once it is wanted", () => {
    expect(PHONE).toMatch(/if \(wantsCamera && camPermission && !camPermission\.granted && camPermission\.canAskAgain\) void requestCam\(\);/);
  });
});
