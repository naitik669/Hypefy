import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The full-screen screens are framed on the desktop (picked 9 Dec): each one
 * carries data-desktop-frame, and globals.css turns that into a centred,
 * phone-shaped frame where there is a mouse and room. JSX and CSS, so read —
 * comments stripped first, so a comment naming the marker cannot pass.
 * The geometry itself was measured against the built CSS in a browser.
 */
const strip = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (f: string) => strip(readFileSync(f, "utf8"));

/** Every full-screen surface the desktop audit found, with how many it has. */
const SURFACES: [string, number][] = [
  ["src/components/create/CreateScreen.tsx", 1],
  ["src/components/create/CreateExtras.tsx", 2],
  ["src/components/create/ShotEditor.tsx", 1],
  // 5 = the four framed surfaces plus the details studio, which replaces
  // the frame on a desktop (checked below).
  ["src/components/create/ShotPreview.tsx", 5],
  ["src/components/shows/ShowEditor.tsx", 1],
  ["src/components/shows/TextShowComposer.tsx", 1],
  ["src/components/shows/ShowViewer.tsx", 1],
  ["src/components/shows/AlbumSheet.tsx", 2],
  ["src/components/post/ImageCropper.tsx", 1],
  ["src/components/messages/CameraCapture.tsx", 1],
];

describe("full-screen screens on the desktop", () => {
  it.each(SURFACES)("%s marks every full-window surface it opens", (file, n) => {
    const src = read(file);
    // Each `fixed inset-0` surface in the file is an element carrying the marker.
    const opening = [...src.matchAll(/<div\b[^>]*\bfixed inset-0\b[^>]*>/g)].map((m) => m[0]);
    expect(opening).toHaveLength(n);
    // A studio (U1) is the desktop's own layout of a surface, so it is the
    // one thing allowed to fill the window unframed.
    for (const tag of opening) expect(tag, tag).toMatch(/\bdata-desktop-frame\b|\bdata-shot-studio\b/);
  });

  it("draws the Shot details studio only on a desktop, in place of the framed page", () => {
    const src = read("src/components/create/ShotPreview.tsx");
    const at = src.indexOf("data-shot-studio");
    const branch = src.slice(src.lastIndexOf("if (wide) {", at), at);
    expect(branch).toMatch(/^if \(wide\) \{\s*return \(\s*<div className="fixed inset-0[^"]*" data-shot-details $/);
    expect(src).toContain("const wide = useWideShots();");
  });

  it("frames them only where there is a mouse and desktop room, dimming the rest with the element's own border", () => {
    const css = read("src/app/globals.css");
    const at = css.indexOf("[data-desktop-frame] {");
    expect(at).toBeGreaterThan(-1);
    const media = css.slice(css.lastIndexOf("@media", at), at);
    expect(media).toMatch(/^@media \(min-width: 1024px\) and \(pointer: fine\) \{\s*$/);
    const rule = css.slice(at, css.indexOf("}", at));
    expect(rule).toContain("--frame-w: min(440px, calc(var(--frame-h) * 9 / 16))");
    expect(rule).toContain("border-left-width: calc(50vw + var(--col-shift) - var(--frame-w) / 2)");
    expect(rule).toContain("border-right-width: calc(50vw - var(--col-shift) - var(--frame-w) / 2)");
    expect(rule).toContain("background-clip: padding-box");
  });

  it("sizes the Show editor's clip on the frame, not the window", () => {
    expect(read("src/components/shows/ShowEditor.tsx")).toContain(
      "w-[min(var(--frame-w,100vw),calc(var(--frame-h,100dvh)*9/16))]",
    );
  });

  it("lifts the Show viewer over the rail on the desktop", () => {
    expect(read("src/components/shows/ShowViewer.tsx")).toMatch(/data-desktop-frame className="[^"]*\blg:z-\[61\]/);
  });
});

describe("Activity rows with a mouse", () => {
  const page = read("src/app/(app)/notifications/page.tsx");
  const at = page.indexOf("data-row-hover-actions");
  const block = page.slice(page.lastIndexOf("<div", at), page.indexOf("</div>", at));

  it("shows Clear and Mute on hover where the pointer is fine, since a mouse cannot swipe the row", () => {
    expect(at).toBeGreaterThan(-1);
    const cls = block.match(/className="([^"]+)"/)![1].split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["hidden", "pointer-fine:flex", "opacity-0", "group-hover/row:opacity-100", "focus-within:opacity-100"]));
    expect(page).toMatch(/className="group\/row animate-row-in/);
  });

  it("does what the swiped-open buttons do", () => {
    expect(block).toMatch(/aria-label="Clear notification"[\s\S]*?onClick=\{\(\) => \{ setLeaving\(true\); setDragX\(-400\); setTimeout\(onClear, 200\); \}\}/);
    expect(block).toMatch(/aria-label="Mute notifications from this person"[\s\S]*?onClick=\{\(\) => \{ setLeaving\(true\); setDragX\(-400\); setTimeout\(onMute, 200\); \}\}/);
  });
});
