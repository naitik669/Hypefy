/**
 * A CSS @keyframes block as an Animated interpolation the native driver can
 * run. CSS eases EACH stretch between two stops with the animation's timing
 * function; the native driver takes only straight lines, so every stretch is
 * sampled into short ones. Pure, so a test can run it.
 */
export type Stop = readonly [at: number, value: number];

export function sampled(
  stops: readonly Stop[],
  easing: (t: number) => number,
  steps = 8,
): { inputRange: number[]; outputRange: number[] } {
  const inputRange: number[] = [stops[0][0]];
  const outputRange: number[] = [stops[0][1]];
  for (let i = 1; i < stops.length; i++) {
    const [a, from] = stops[i - 1];
    const [b, to] = stops[i];
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      inputRange.push(a + (b - a) * t);
      outputRange.push(s === steps ? to : from + (to - from) * easing(t));
    }
  }
  return { inputRange, outputRange };
}
