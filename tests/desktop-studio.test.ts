import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The desktop upload studio (U1, picked 9 Dec): on a wide window with a
 * mouse, the post composer shows both pages at once (pictures left, words
 * right, Post in the header) and takes files dropped anywhere on it; the
 * Shot details page shows the cover large on the left. Phones keep the
 * two-step flow. JSX, so read with comments stripped first. The layout and a
 * real drop were measured in a browser against a local build (9 Dec).
 */
const strip = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (f: string) => strip(readFileSync(f, "utf8"));

const composer = read("src/components/post/PostComposer.tsx");

describe("the post studio", () => {
  it("turns on only on a desktop with a mouse", () => {
    expect(composer).toContain("const wide = useWideShots();");
    expect(composer).toMatch(/data-post-studio=\{wide \? "" : undefined\}/);
    // On a phone the wrappers are display:contents, so the page is the
    // same flex column it always was.
    expect(composer.match(/: "contents"/g)).toHaveLength(3);
  });

  it("shows both pages at once on a desktop, and one at a time on a phone", () => {
    expect(composer).toContain("{(step === 0 || wide) && (");
    expect(composer.match(/\{\(step === 1 \|\| wide\) && \(/g)).toHaveLength(2);
    expect(composer).not.toMatch(/\{step === [01] && \(/);
  });

  it("puts Post in the header on a desktop and drops the step buttons", () => {
    expect(composer).toContain('right={wide ? <div className="pr-2">{postButton("px-6")}</div> : undefined}');
    expect(composer).toContain("{wide ? null : step === 0 ? (");
  });

  it("takes a dropped file down the same road as a picked one", () => {
    expect(composer).toContain("onDrop={wide ? onDrop : undefined}");
    const drop = composer.slice(composer.indexOf("function onDrop("), composer.indexOf("async function addFiles("));
    expect(drop).toContain("e.preventDefault();");
    expect(drop).toContain("void addFiles(Array.from(e.dataTransfer.files ?? []));");
    const pick = composer.slice(composer.indexOf("async function onFileChange("), composer.indexOf("function onDrop("));
    expect(pick).toContain("await addFiles(files);");
    // The checks live in addFiles alone, so neither road can skip them.
    const add = composer.slice(composer.indexOf("async function addFiles("));
    expect(add).toContain("const slots = MAX_IMAGES - imgs.length;");
    expect(add).toContain("isAllowedPostImage(f)");
    expect(pick).not.toContain("MAX_IMAGES");
  });
});

describe("the Shot details studio", () => {
  const shot = read("src/components/create/ShotPreview.tsx");
  it("draws the cover large beside the caption and settings, with Post Shot in the header", () => {
    const at = shot.indexOf("data-shot-studio");
    const studio = shot.slice(at, shot.indexOf("\n    );\n  }\n", at));
    expect(studio).toContain("{cover}");
    expect(studio).toContain("{captionColumn}");
    expect(studio).toContain("{settingsBlock}");
    expect(studio).toContain("{overlays}");
    expect(studio).toContain("data-post-shot");
    expect(shot).toContain('${wide ? "h-full max-h-[820px] ring-1 ring-white/10" : "w-[120px]"}');
  });

  it("keeps the phone page made of the same parts", () => {
    const phone = shot.slice(shot.indexOf("data-shot-details>", shot.indexOf("data-shot-studio") + 20));
    for (const part of ["{cover}", "{captionColumn}", "{settingsBlock}", "{overlays}"]) expect(phone).toContain(part);
  });
});
