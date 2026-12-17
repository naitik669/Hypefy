import { describe, it, expect } from "vitest";
import { canTorch, setTorch, type TorchTrack } from "../src/lib/torch";

/*
 * The camera's flash on the web (design CM2, 17 Dec 2026). Browsers have no
 * photo flash, only a torch on some cameras, so the button shows only where
 * the track says so, and a refusal leaves it off.
 */

function track(caps: unknown, refuse = false) {
  const asked: MediaTrackConstraints[] = [];
  const t: TorchTrack = {
    getCapabilities: () => caps,
    applyConstraints: async (c) => {
      asked.push(c);
      if (refuse) throw new Error("OverconstrainedError");
    },
  };
  return { t, asked };
}

describe("whether the camera has a torch", () => {
  it("only when the track says torch: true", () => {
    expect(canTorch(track({ torch: true }).t)).toBe(true);
    expect(canTorch(track({ torch: false }).t)).toBe(false);
    expect(canTorch(track({ torch: "yes" }).t)).toBe(false);
    expect(canTorch(track({}).t)).toBe(false);
    expect(canTorch(track(null).t)).toBe(false);
  });
  it("no track, or a browser that cannot say, is no torch", () => {
    expect(canTorch(null)).toBe(false);
    expect(canTorch(undefined)).toBe(false);
    expect(canTorch({ applyConstraints: async () => {} })).toBe(false);
    const throws: TorchTrack = {
      getCapabilities: () => {
        throw new Error("nope");
      },
      applyConstraints: async () => {},
    };
    expect(canTorch(throws)).toBe(false);
  });
});

describe("turning it on and off", () => {
  it("asks the track for the torch, and says it took", async () => {
    const { t, asked } = track({ torch: true });
    expect(await setTorch(t, true)).toBe(true);
    expect(await setTorch(t, false)).toBe(true);
    expect(asked).toEqual([{ advanced: [{ torch: true }] }, { advanced: [{ torch: false }] }]);
  });
  it("a refusal is false, so the button stays as it was", async () => {
    const { t } = track({ torch: true }, true);
    expect(await setTorch(t, true)).toBe(false);
  });
  it("never asks a camera with no torch", async () => {
    const { t, asked } = track({});
    expect(await setTorch(t, true)).toBe(false);
    expect(asked).toEqual([]);
    expect(await setTorch(null, true)).toBe(false);
  });
});
