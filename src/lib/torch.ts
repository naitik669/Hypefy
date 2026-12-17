/**
 * The camera's flash, as a torch: on while you frame and while you shoot.
 *
 * Browsers expose no photo flash, only the torch, and only on some cameras
 * (usually a phone's back camera). So the button that asks for it appears
 * only where the track says it has one, and turning it on is a request the
 * camera can refuse.
 */

/** As much of a MediaStreamTrack as this needs, so a test can hand one in. */
export type TorchTrack = {
  getCapabilities?: () => unknown;
  applyConstraints: (constraints: MediaTrackConstraints) => Promise<void>;
};

/** Whether this camera has a torch to turn on. */
export function canTorch(track: TorchTrack | null | undefined): boolean {
  if (!track?.getCapabilities) return false;
  try {
    const caps = track.getCapabilities() as { torch?: unknown } | null;
    return caps?.torch === true;
  } catch {
    return false;
  }
}

/** Turn the torch on or off. True when the camera took it. */
export async function setTorch(track: TorchTrack | null | undefined, on: boolean): Promise<boolean> {
  if (!track || !canTorch(track)) return false;
  try {
    await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
    return true;
  } catch {
    return false;
  }
}
