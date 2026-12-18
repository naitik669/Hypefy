import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { trimProblem } from "../apps/mobile/src/create/shot";
import { MAX_SHOT_SECS } from "@hypefy/core/shot-trim";

/**
 * The phone's Shot creator against the web's (15 Dec parity pass): the
 * edit stage is ShotEditor, the caption stage is ShotPreview's details
 * page (layout A). What is checked here is what cannot be run: the words,
 * sizes and arrangement of the JSX, and what is left out. The posting
 * itself is driven in mobile-create-shot.test.ts.
 */

/** Source with comments and imports gone, so neither can satisfy a check. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "{}")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

const PHONE_RAW = readFileSync("apps/mobile/app/create-shot.tsx", "utf8");
// The editor moved to src/create/ShotEditor.tsx (15 Dec 2026); the screen is read with it.
const PHONE = code("apps/mobile/app/create-shot.tsx") + "\n" + code("apps/mobile/src/create/ShotEditor.tsx");
const EDITOR = code("src/components/create/ShotEditor.tsx");
const DETAILS = code("src/components/create/ShotPreview.tsx");

const between = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`slice ${from} .. ${to} not found`);
  return src.slice(a, b);
};

const PHONE_EDITOR = between(PHONE, "function Editor(", "function ToolButton(");
const PHONE_PAGE = between(PHONE, "const busy = stage.kind === \"posting\";", "function SwitchTrack(");
const PHONE_POST = between(PHONE, "const post = useCallback", 'if (stage.kind === "picking")');
const STYLES = PHONE.slice(PHONE.indexOf("const styles = StyleSheet.create"));
const style = (name: string) => {
  const m = STYLES.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`));
  if (!m) throw new Error(`style ${name} not found`);
  return m[1];
};

describe("the edit stage is the web's ShotEditor", () => {
  it("back arrow, Edit, and a lime Next that holds while the length rule fails", () => {
    expect(EDITOR).toMatch(/<span className="text-sm font-bold text-white">Edit<\/span>/);
    expect(PHONE_EDITOR).toMatch(/<Text style=\{styles\.editTitle\}>Edit<\/Text>/);
    expect(style("editTitle")).toMatch(/fontSize: type\.sm, fontFamily: family\.bold/);
    expect(PHONE_EDITOR).toMatch(/<ArrowLeft size=\{20\}/);
    expect(EDITOR).toMatch(/disabled=\{blocked !== null\}/);
    expect(PHONE_EDITOR).toMatch(/disabled=\{blocked !== null\}\s*onPress=\{onNext\}/);
    // 15 Dec 2026: the limit is the editor's maxSecs (60 for a Shot, 30 for
    // a Show), as the web's ShotEditor takes one.
    expect(PHONE_EDITOR).toMatch(/const blocked = trimProblem\(trim, maxSecs\);/);
    expect(PHONE_EDITOR).toMatch(/maxSecs = MAX_SHOT_SECS,/);
    expect(style("next")).toMatch(/paddingHorizontal: 20, paddingVertical: 8/);
    expect(style("nextOff")).toMatch(/opacity: 0\.4/);
  });

  it("the length rule says what the web says", () => {
    const over = { start: 0, end: MAX_SHOT_SECS + 5 };
    // The web's template, filled the way it fills it.
    expect(EDITOR).toMatch(/`That is \$\{fmtSecs\(selected\)\}\. Trim it to \$\{fmtSecs\(maxSecs\)\} or less\.`/);
    expect(trimProblem(over)).toBe("That is 1:05. Trim it to 1:00 or less.");
    expect(trimProblem({ start: 0, end: MAX_SHOT_SECS })).toBeNull();
    // A Show's editor (15 Dec 2026): the web's same words at 30 seconds.
    expect(trimProblem({ start: 0, end: 31 }, 30)).toBe("That is 0:31. Trim it to 0:30 or less.");
    expect(trimProblem({ start: 0, end: 30 }, 30)).toBeNull();
    // Red over the clip, as bg-danger/90.
    expect(EDITOR).toMatch(/bg-danger\/90/);
    expect(style("blocked")).toMatch(/backgroundColor: "rgba\(255,69,69,0\.9\)"/);
  });

  it("the clip fills a 9:16 box, cropped, as object-cover", () => {
    expect(EDITOR).toMatch(/aspect-\[9\/16\] max-h-full w-full/);
    expect(EDITOR).toMatch(/object-cover/);
    expect(PHONE_EDITOR).toMatch(/contentFit="cover"/);
    expect(PHONE_EDITOR).toMatch(/height: Math\.min\(\(area\.width \* 16\) \/ 9, area\.height\)/);
  });

  it("tools sit in a rail and nothing is open until one is pressed", () => {
    expect(EDITOR).toMatch(/openTool = null/);
    expect(PHONE).toMatch(/useState<Tool>\(null\)/);
    // Pressing the open one closes it.
    expect(EDITOR).toMatch(/setTool\(\(t\) => \(t === "trim" \? null : "trim"\)\)/);
    expect(PHONE_EDITOR).toMatch(/const toggle = \(t: Exclude<Tool, null>\) => onTool\(tool === t \? null : t\);/);
    expect(PHONE_EDITOR).toMatch(/onPress=\{\(\) => toggle\("trim"\)\}/);
    expect(PHONE_EDITOR).toMatch(/onPress=\{\(\) => toggle\("cover"\)\}/);
    // The Trim tile reads the selected length, as the web's caption does.
    expect(EDITOR).toMatch(/caption=\{duration > 0 \? fmtSecs\(selected\) : undefined\}/);
    expect(PHONE_EDITOR).toMatch(/caption=\{duration > 0 \? fmtSecs\(selected\) : undefined\}/);
    expect(style("rail")).toMatch(/right: 12, top: 16, gap: 12/);
  });

  it("a tool tile is the web's: 44 square, rounded-2xl, lime when on, 19 icon, 10px label", () => {
    expect(EDITOR).toMatch(/h-11 w-11 items-center justify-center rounded-2xl/);
    expect(style("toolTile")).toMatch(/width: 44,\s*height: 44,\s*borderRadius: 16/);
    expect(style("toolTileOn")).toMatch(/backgroundColor: palette\.accent/);
    expect(EDITOR).toMatch(/<Icon size=\{19\} \/>/);
    expect(PHONE).toMatch(/<Icon size=\{19\}/);
    expect(EDITOR).toMatch(/text-\[10px\] font-bold text-white/);
    expect(style("toolText")).toMatch(/fontSize: type\.tiny,\s*fontFamily: family\.bold/);
  });

  it("the open tool is a panel under the clip with its name and Done", () => {
    expect(EDITOR).toMatch(/text-\[11px\] font-bold uppercase tracking-wider text-muted/);
    expect(style("panelLabel")).toMatch(/fontSize: 11, fontFamily: family\.bold, letterSpacing: 0\.55/);
    expect(PHONE_EDITOR).toMatch(/\{tool === "trim" \? "TRIM" : "COVER"\}/);
    expect(PHONE_EDITOR).toMatch(/onPress=\{\(\) => onTool\(null\)\}>\s*<Text style=\{styles\.panelDone\}>Done<\/Text>/);
    expect(style("panel")).toMatch(/backgroundColor: palette\.elevated/);
  });
});

describe("the caption stage is the web's details page", () => {
  it("Details, with the two-step bar", () => {
    expect(DETAILS).toMatch(/<h1 className="text-lg font-extrabold text-white">Details<\/h1>/);
    expect(PHONE_PAGE).toMatch(/<Text style=\{styles\.detailsTitle\}>Details<\/Text>/);
    expect(style("detailsTitle")).toMatch(/fontSize: type\.lg, fontFamily: family\.extrabold/);
    expect(DETAILS).toMatch(/h-\[3px\] flex-1 rounded-full bg-accent\/40/);
    expect(style("step")).toMatch(/flex: 1, height: 3/);
    expect(style("stepDone")).toMatch(/opacity: 0\.4/);
  });

  it("the cover in portrait, 120 wide, with Preview and Edit cover on it", () => {
    expect(DETAILS).toMatch(/w-\[120px\]/);
    expect(style("cover")).toMatch(/width: 120, aspectRatio: 9 \/ 16, borderRadius: 16/);
    expect(PHONE_PAGE).toMatch(/<Text style=\{styles\.pillText\}>Preview<\/Text>/);
    expect(PHONE_PAGE).toMatch(/<Text style=\{\[styles\.pillText, styles\.pillInk\]\}>Edit cover<\/Text>/);
    expect(DETAILS).toMatch(/bg-white\/90 pl-2 pr-2\.5 text-\[11px\] font-bold text-black/);
    expect(style("editCoverPill")).toMatch(/backgroundColor: "rgba\(255,255,255,0\.9\)"/);
    // Edit cover goes back to the editor with Cover already open.
    expect(PHONE_PAGE).toMatch(/setTool\("cover"\);\s*backToEdit\(\);/);
  });

  it("the caption: labelled, 280 at most, counted, the web's placeholder", () => {
    expect(DETAILS).toMatch(/maxLength=\{280\}/);
    expect(PHONE).toMatch(/const MAX_CAPTION = 280;/);
    expect(PHONE_PAGE).toMatch(/maxLength=\{MAX_CAPTION\}/);
    expect(PHONE_PAGE).toMatch(/<Text style=\{styles\.captionLabel\}>Caption<\/Text>/);
    expect(DETAILS).toMatch(/"Say something… #hashtags @mentions"/);
    expect(PHONE_PAGE).toMatch(/placeholder="Say something… #hashtags @mentions"/);
    expect(PHONE_PAGE).toMatch(/\{caption\.length\}\/\{MAX_CAPTION\}/);
    expect(style("captionInput")).toMatch(/minHeight: 150/);
  });

  it("one card: Who can watch, Comments, then More settings only once the columns exist", () => {
    const card = between(PHONE_PAGE, "<View style={styles.card}>", "{error &&");
    const order = ["Who can watch", "Comments", "More settings"].map((w) => card.indexOf(`>${w}</Text>`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(card.slice(0, card.indexOf(">More settings</Text>"))).toMatch(/\{settingsReady && \(\s*<Pressable[^]*$/);
    expect(card).toMatch(/\{hasCustomSettings\(settings\) \? "Changed" : "Hype count, shares, rehypes"\}/);
    expect(DETAILS).toMatch(/\{hasCustomSettings\(settings\) \? "Changed" : "Hype count, shares, rehypes"\}/);
    // The Comments switch reads "on" when comments are open, as the web's.
    expect(DETAILS).toMatch(/<SwitchTrack on=\{!closeComments\} \/>/);
    expect(card).toMatch(/<SwitchTrack on=\{!closeComments\} \/>/);
    expect(card).toMatch(/label="Everyone"[^]*Icon=\{Globe\}/);
    expect(card).toMatch(/label="Hype buddies"[^]*Icon=\{Users\}/);
  });

  it("More settings: the web's three switches and words", () => {
    for (const label of ["Hide hype count", "Hide share count", "Allow rehypes"]) {
      expect(DETAILS).toContain(`label="${label}"`);
      expect(PHONE_PAGE).toContain(`label="${label}"`);
    }
    expect(DETAILS).toMatch(/You still see your own counts\./);
    expect(PHONE_PAGE).toMatch(/<Text style=\{styles\.sheetSub\}>You still see your own counts\.<\/Text>/);
  });

  it("Post Shot is the web's grey button beside a back square", () => {
    expect(DETAILS).toMatch(/h-\[52px\] flex-1 rounded-2xl bg-white\/\[0\.14\] text-base font-extrabold/);
    expect(style("postButton")).toMatch(/height: 52,\s*borderRadius: 16,\s*backgroundColor: "rgba\(255,255,255,0\.14\)"/);
    expect(style("postText")).toMatch(/fontSize: type\.base, fontFamily: family\.extrabold/);
    expect(style("backSquare")).toMatch(/width: 52,\s*height: 52/);
    expect(PHONE_PAGE).toMatch(/\{busy \? "Posting…" : "Post Shot"\}/);
  });

  it("posts the switches as the web does: comments, and settings only once ready", () => {
    expect(DETAILS).toMatch(/commentsOff: closeComments/);
    expect(DETAILS).toMatch(/settings: settingsReady \? settings : null/);
    expect(PHONE_POST).toMatch(/commentsOff: closeComments,/);
    expect(PHONE_POST).toMatch(/settings: settingsReady \? settings : null,/);
    expect(PHONE_POST).toMatch(/if \(result\.notice\) Alert\.alert\(result\.notice\);/);
  });
});

describe("what is not ported is absent, not drawn dead, and says why", () => {
  // 18 Dec 2026: Add sound left this list; the editor's rail has it now (tests/mobile-shot-songs).
  it("no Text or Schedule anywhere on the screen", () => {
    expect(PHONE).not.toMatch(/label="Text"|>Schedule</);
    expect(PHONE_RAW).toMatch(/Not ported yet, and so missing from the rail or the card/);
  });
});
