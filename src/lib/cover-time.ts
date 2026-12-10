/**
 * A cover time kept inside the clip: never before 0, never past the last
 * frame (a seek to exactly the end shows nothing on some phones, so it stops
 * 0.05s short). With no known length, only the lower bound applies.
 */
export function clampCoverTime(t: number, duration: number): number {
  const v = Number.isFinite(t) ? Math.max(0, t) : 0;
  if (!Number.isFinite(duration) || duration <= 0) return v;
  return Math.min(v, Math.max(0, duration - 0.05));
}
