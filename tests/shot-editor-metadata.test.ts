/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * The Shot editor must learn the clip's length even when the browser read
 * it before React was listening.
 *
 * Found 3 Dec while screenshotting the Shot flow at phone width: the clip
 * had played and reported 8 seconds, but the editor still held 0. Trim
 * opened an empty panel, and Next would have sent a length of 0 with no
 * check against the 60 second limit. The loadedmetadata event had already
 * fired when the handler was attached, so it never ran.
 */

vi.mock("@/lib/video-frames", () => ({ extractStrip: async () => [] }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));

describe("ShotEditor reads a clip that already has its metadata", () => {
  let root: Root;
  let host: HTMLDivElement;
  const proto = HTMLMediaElement.prototype;
  const saved = {
    readyState: Object.getOwnPropertyDescriptor(proto, "readyState"),
    duration: Object.getOwnPropertyDescriptor(proto, "duration"),
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.URL.createObjectURL = () => "blob:clip";
    globalThis.URL.revokeObjectURL = () => {};
    // As a browser leaves it when the file was already read: metadata in,
    // and the event that said so long gone.
    Object.defineProperty(proto, "readyState", { configurable: true, get: () => 4 });
    Object.defineProperty(proto, "duration", { configurable: true, get: () => 8 });
    proto.play = async () => {};
    proto.pause = () => {};
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
    if (saved.readyState) Object.defineProperty(proto, "readyState", saved.readyState);
    if (saved.duration) Object.defineProperty(proto, "duration", saved.duration);
  });

  it("Trim has handles, and Next carries the real length", async () => {
    const { ShotEditor } = await import("@/components/create/ShotEditor");
    const next = vi.fn();
    await act(async () =>
      root.render(
        createElement(ShotEditor, {
          file: new File(["x"], "clip.mp4", { type: "video/mp4" }),
          onBack: () => {},
          onNext: next,
          onPickSound: () => {},
          onClearSound: () => {},
          track: null,
        } as unknown as Parameters<typeof ShotEditor>[0]),
      ),
    );
    await act(async () => (host.querySelector('[aria-label="Trim"]') as HTMLButtonElement).click());
    expect(host.querySelector('[aria-label="Trim start"]')).not.toBeNull();

    const nextButton = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Next") as HTMLButtonElement;
    await act(async () => nextButton.click());
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0].duration).toBe(8);
  });
});
