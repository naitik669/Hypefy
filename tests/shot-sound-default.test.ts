import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { playOrSilence } from "@/lib/clip-volume";

/**
 * 8 Dec: "the playback of shots doesnt play sound". While making a Shot,
 * the clip started silent in the editor and in Preview, and the only way to
 * hear it was a switch (in the editor, inside the Sound tool). Now both
 * start heard, and fall back to silent only where the browser refuses.
 */

function fakeMedia(refuseSound: boolean) {
  const calls: boolean[] = [];
  const el = {
    muted: true,
    play() {
      calls.push(this.muted);
      return refuseSound && !this.muted
        ? Promise.reject(new DOMException("no", "NotAllowedError"))
        : Promise.resolve();
    },
  };
  return { el: el as unknown as HTMLMediaElement, calls };
}

describe("playOrSilence", () => {
  it("plays with sound where the browser allows it", async () => {
    const { el, calls } = fakeMedia(false);
    let silenced = false;
    await playOrSilence(el, () => (silenced = true));
    expect(el.muted).toBe(false);
    expect(calls).toEqual([false]);
    expect(silenced).toBe(false);
  });

  it("where sound is refused: mutes, says so, and still plays rather than freezing", async () => {
    const { el, calls } = fakeMedia(true);
    let silenced = false;
    await playOrSilence(el, () => (silenced = true));
    expect(el.muted).toBe(true);
    expect(calls).toEqual([false, true]);
    expect(silenced).toBe(true);
  });

  it("never rejects, even if play throws outright", async () => {
    const el = { muted: true, play: () => { throw new Error("x"); } } as unknown as HTMLMediaElement;
    await expect(playOrSilence(el, () => {})).resolves.toBeUndefined();
  });
});

/** Source without comments or imports, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

describe("the create flow starts heard", () => {
  it("the editor: listening starts on, and the clip is started with playOrSilence", () => {
    const ed = code("src/components/create/ShotEditor.tsx");
    expect(ed).toContain("const [listening, setListening] = useState(true);");
    expect(ed).toContain("if (el) playOrSilence(el, () => setListening(false));");
  });

  it("Preview opens with the sound on, falling back the same way", () => {
    const src = code("src/components/create/ShotPreview.tsx");
    const at = src.indexOf("setPreviewing(true);");
    expect(src.slice(src.lastIndexOf("onClick={() => {", at), at)).toContain("setPreviewMuted(false);");
    const player = src.slice(src.indexOf("data-shot-preview-player"));
    expect(player.slice(0, player.indexOf("/>"))).toContain(
      "if (!sound.clipMuted) void playOrSilence(e.currentTarget, () => setPreviewMuted(true));",
    );
  });
});
