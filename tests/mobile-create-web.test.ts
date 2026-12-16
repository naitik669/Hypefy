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
    expect(PHONE).toMatch(/if \(mode === "show"\) \{\s*router\.push\(\{ pathname: "\/create-show", params: \{ \.\.\.toParams\(h\), \.\.\.\(collab \? \{ collab \} : \) \} \}\);\s*return;\s*\}\s*router\.push\(\{ pathname: "\/create-shot", params: toParams\(h\) \}\);/);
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

  it("mode pills: px-4 py-2 bold, white/15 when on, white/55 when off", () => {
    expect(WEB).toContain(`rounded-pill px-4 py-2 text-sm font-bold transition`);
    expect(WEB).toContain(`"bg-white/15 text-white"`);
    expect(WEB).toContain(`"text-white/55 hover:text-white/80"`);
    expect(styleBlock(PHONE, "mode")).toMatch(/borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 /);
    expect(styleBlock(PHONE, "modeOn")).toMatch(/rgba\(255, 255, 255, 0\.15\)/);
    expect(styleBlock(PHONE, "modeText")).toMatch(/rgba\(255, 255, 255, 0\.55\)", fontFamily: family\.bold, fontSize: type\.sm/);
  });

  it("the choose card: dashed white/20, rounded-3xl, px-6 py-10, the web's words", () => {
    expect(WEB).toContain(`max-w-[300px] flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-white/20 bg-white/[0.03] px-6 py-10`);
    expect(styleBlock(PHONE, "pickCard")).toMatch(/maxWidth: 300, alignItems: "center", gap: 12, borderRadius: 24, borderWidth: 2, borderStyle: "dashed", borderColor: "rgba\(255, 255, 255, 0\.2\)", backgroundColor: "rgba\(255, 255, 255, 0\.03\)", paddingHorizontal: 24, paddingVertical: 40 /);
    expect(styleBlock(PHONE, "pickIcon")).toMatch(/width: 56, height: 56, borderRadius: 16,/);
    expect(WEB).toContain("`MP4 · WebM · MOV · up to ${MAX_SHOT_MB}MB · trimmed to ${MAX_SHOT_SECS}s`");
    expect(PHONE).toContain("`MP4 · WebM · MOV · up to ${MAX_SHOT_MB}MB · trimmed to ${MAX_SHOT_SECS}s`");
    expect(PHONE).toMatch(/\{mode === "show" \? "Choose a photo or video" : "Choose a video"\}/);
  });

  it("the capture row: Add, the white Record pill or the 74px shutter, Close", () => {
    expect(WEB).toContain(`flex items-center justify-center gap-10 px-6`);
    expect(styleBlock(PHONE, "captureRow")).toMatch(/gap: 40, paddingHorizontal: 24 /);
    expect(WEB).toContain(`rounded-pill bg-white px-6 py-3.5 text-sm font-bold text-black`);
    expect(styleBlock(PHONE, "recordPill")).toMatch(/backgroundColor: "#ffffff", paddingHorizontal: 24, paddingVertical: 14 /);
    expect(PHONE).toMatch(/\{mode === "show" \? "Take one" : "Record"\}/);
    expect(WEB).toContain(`relative flex h-[74px] w-[74px] items-center justify-center rounded-full border-4 border-white`);
    expect(styleBlock(PHONE, "shutter")).toMatch(/width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: "#ffffff"/);
    expect(WEB).toContain(`rec.recording ? "h-7 w-7 rounded-md" : "h-[58px] w-[58px] rounded-full"`);
    expect(styleBlock(PHONE, "shutterDot")).toMatch(/width: 58, height: 58, borderRadius: 29, backgroundColor: palette\.danger/);
    expect(styleBlock(PHONE, "shutterStop")).toMatch(/width: 28, height: 28, borderRadius: 6, backgroundColor: palette\.danger/);
    expect(PHONE).toMatch(/<Images size=\{28\} strokeWidth=\{2\.25\}/);
  });

  it("the camera's right rail: flip, length, effects, w-14 buttons", () => {
    expect(WEB).toContain(`flex w-14 flex-col items-center gap-0.5 py-2 text-white`);
    expect(styleBlock(PHONE, "railButton")).toMatch(/width: 56, alignItems: "center", gap: 2, paddingVertical: 8 /);
    const rail = PHONE.slice(PHONE.indexOf("<View style={styles.rightRail}>"), PHONE.indexOf("styles.bottom"));
    expect(rail.indexOf("<RefreshCw")).toBeLessThan(rail.indexOf("<Timer"));
    expect(rail.indexOf("<Timer")).toBeLessThan(rail.indexOf("<Sparkles"));
    expect(rail).toMatch(/caption=\{`\$\{maxSeconds\}s`\}/);
  });

  it("the background before the camera is the web's elevated-to-black fade", () => {
    expect(WEB).toContain(`absolute inset-0 bg-gradient-to-b from-elevated to-black`);
    expect(PHONE).toMatch(/<Stop offset="0" stopColor=\{palette\.elevated\} \/>\s*<Stop offset="1" stopColor="#000000" \/>/);
  });

  it("the camera is asked for on the screen, only once it is wanted", () => {
    expect(PHONE).toMatch(/if \(wantsCamera && camPermission && !camPermission\.granted && camPermission\.canAskAgain\) void requestCam\(\);/);
  });
});
