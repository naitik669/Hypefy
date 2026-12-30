import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { shotFrame, shotLayers } from "@hypefy/core/shot-layers";

/**
 * Words and emoji on a Shot (0228).
 *
 * The Shot editor had Trim, Cover and Sound; the Show editor had words and
 * stickers. A Shot now carries text and emoji layers in the Show layer
 * shape, placed with the Show editor laid over the clip and drawn over the
 * video in the feed. Only those two kinds: every other Show sticker is tied
 * to a shows row.
 */

const text = { id: "a", type: "text", x: 0.5, y: 0.3, scale: 1, rotation: 0, look: 0, payload: { text: "hi" } };
const emoji = { id: "b", type: "sticker", x: 0.2, y: 0.7, scale: 1.4, rotation: 10, look: 0, payload: { emoji: "🔥" } };
const poll = { id: "c", type: "poll", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload: { question: "?", options: ["a", "b"] } };

describe("shotLayers keeps what a Shot can show", () => {
  it("words and emoji, in order", () => {
    expect(shotLayers([text, emoji]).map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("drops a Show-only sticker rather than drawing it with nothing behind it", () => {
    expect(shotLayers([text, poll, emoji]).map((l) => l.type)).toEqual(["text", "sticker"]);
  });

  it("an old row, a null, or junk is no layers, never an error over the video", () => {
    expect(shotLayers(null)).toEqual([]);
    expect(shotLayers(undefined)).toEqual([]);
    expect(shotLayers("[]")).toEqual([]);
    expect(shotLayers([{ type: "text" }])).toEqual([]);
  });
});

describe("shotFrame is one 9:16 box for the editor and every player", () => {
  it("a tall phone: full width, 9:16 tall", () => {
    expect(shotFrame(390, 844)).toEqual({ width: 390, height: (390 * 16) / 9 });
  });

  it("a wide screen: full height, 9:16 wide", () => {
    expect(shotFrame(1400, 800)).toEqual({ width: 450, height: 800 });
  });

  it("nothing measured yet is no box", () => {
    expect(shotFrame(0, 800)).toEqual({ width: 0, height: 0 });
    expect(shotFrame(NaN, 800)).toEqual({ width: 0, height: 0 });
  });
});

/** Source without comments or imports, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

describe("the layers go up with the Shot", () => {
  const up = code("src/components/upload/UploadProvider.tsx");

  it("both the live insert and the scheduled one carry them", () => {
    expect(up.match(/\.\.\.decorOf\(a\),/g) ?? []).toHaveLength(2);
    const sched = up.slice(up.indexOf('from("scheduled_shots").insert('));
    expect(sched.slice(0, 700)).toContain("...decorOf(a),");
    const live = up.slice(up.indexOf('from("shots").insert('));
    expect(live.slice(0, 600)).toContain("...decorOf(a),");
  });

  it("and a Shot with none sends the insert it always did", () => {
    const fn = up.slice(up.indexOf("function decorOf("));
    expect(fn.slice(0, 300)).toContain("return kept.length ? { layers: kept as unknown as Json } : {};");
  });

  it("the caption screen hands them over", () => {
    const preview = code("src/components/create/ShotPreview.tsx");
    const call = preview.slice(preview.indexOf("uploadShot({"));
    expect(call.slice(0, 600)).toContain("layers,");
  });
});

describe("and are drawn where people see the Shot", () => {
  it("every query that feeds the Shots player asks for them", () => {
    for (const p of [
      "src/components/shots/ReelsFeed.tsx",
      "src/app/(app)/shots/page.tsx",
      "src/app/(app)/shots/[shotId]/page.tsx",
    ]) {
      // clip_volume since the sound mix (shot-playback.test.ts).
      expect(code(p), p).toMatch(/trim_end, track, layers, clip_volume, hide_hype_count, hide_share_count, allow_rehype, profiles!shots_user_id_fkey/);
    }
  });

  it("the player draws them over the video", () => {
    const reels = code("src/components/shots/ReelsFeed.tsx");
    expect(reels).toContain("<ShotLayers\n        layers={reel.layers}");
  });

  it("the caption screen draws them for a Shot", () => {
    expect(code("src/components/create/ShotPreview.tsx")).toContain('{mode === "shot" && <ShotLayers layers={layers} />}');
  });

  it("they never take a tap from the video", () => {
    expect(code("src/components/shots/ShotLayers.tsx")).toContain("pointer-events-none");
  });
});

describe("the editor over a clip offers only what a Shot can keep", () => {
  const editor = code("src/components/shows/ShowEditor.tsx");

  it("emoji straight from the rail, and no tray, music or drawing", () => {
    const at = editor.indexOf('<RailButton label="Add emoji"');
    const rail = editor.slice(editor.lastIndexOf("{clip ? (", at), at + 900);
    expect(rail).toContain('<RailButton label="Add emoji" disabled={full} onClick={() => setPicking("sticker")}>');
    const clipBranch = rail.slice(0, rail.indexOf(") : ("));
    expect(clipBranch).not.toContain("setTray");
    expect(clipBranch).not.toContain('setPicking("music")');
    expect(clipBranch).not.toContain("setDrawing");
  });

  it("only a Shot gets the Text tool, not a video Show", () => {
    const create = code("src/components/create/CreateScreen.tsx");
    // The mix rides the same Shot-only spread since 4 Dec: a video Show has no song mix.
    expect(create).toContain('{...(mode === "shot" ? { layers: decor, onLayers: setDecor, clipVolume, onClipVolume: setClipVolume } : {})}');
    expect(create).toContain('layers={mode === "shot" ? decor : (arranged ?? [])}');
  });
});

/**
 * Photo Shows are unchanged by the clip mode. ShowEditor is the Show
 * editor on the demo path; every branch the clip mode added has to leave
 * the photo side exactly as it was. Each check names the photo half.
 */
describe("a photo Show's editor is as it was", () => {
  const editor = code("src/components/shows/ShowEditor.tsx");

  it("the photo fills the editor, full screen, as before", () => {
    // The clip branch now sizes on --frame-w / --frame-h, which are unset on
    // a phone (so 100vw / 100dvh, exactly as before) and set to the desktop
    // frame from 9 Dec (tests/desktop-frame.test.ts). The photo half is the
    // same string it was.
    expect(editor).toContain('className={clip ? "relative m-auto aspect-[9/16] w-[min(var(--frame-w,100vw),calc(var(--frame-h,100dvh)*9/16))] overflow-hidden" : "relative flex-1 overflow-hidden"}');
  });

  it("the photo is still an <img>, covering the frame", () => {
    const at = editor.indexOf("{clip ? (\n");
    const branch = editor.slice(at, editor.indexOf(")}", editor.indexOf("<img", at)) + 2);
    expect(branch.slice(branch.indexOf(") : ("))).toContain('<img src={photoUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none object-cover" />');
  });

  it("the rail still has the tray, music and drawing for a photo", () => {
    const at = editor.indexOf('<RailButton label="Add emoji"');
    const photo = editor.slice(at, editor.indexOf("</RailButton>", editor.indexOf('label="Draw"', at)));
    const other = photo.slice(photo.indexOf(") : ("));
    expect(other).toContain('<RailButton label="Add something" disabled={full} onClick={() => setTray((t) => !t)}>');
    expect(other).toContain('<RailButton label="Add music" disabled={full} onClick={() => setPicking("music")}>');
    expect(other).toContain('<RailButton label="Draw" onClick={() => setDrawing(true)}>');
  });

  it("the Ambient colour is still read from the photo", () => {
    const fx = editor.slice(editor.indexOf("const isClip = !!clip;"), editor.indexOf("}, [photoUrl, isClip]);"));
    expect(fx).toContain("if (isClip) return;");
    expect(fx).toContain("void photoAverage(photoUrl).then((avg) => {");
  });

  it("and the clip mode is only ever asked for by the Shot editor", () => {
    expect(code("src/components/create/CreateScreen.tsx")).not.toContain("clip={");
    expect(code("src/components/create/ShotEditor.tsx")).toContain("clip={{ src: url, start: window0.start, end: window0.end }}");
  });
});
