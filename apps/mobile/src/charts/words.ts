import type { Box } from "@hypefy/core/chart-scale";

/**
 * The words and boxes of the phone's charts, kept free of react-native so a
 * test can run them. The numbers are the web's (src/components/charts).
 */

/** 1.2k rather than 1200, so an axis label never outgrows its gutter (BarChart's). */
export function compactAxis(n: number): string {
  const trim = (x: number) => String(Math.round(x * 10) / 10);
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}m`;
  if (n >= 1_000) return `${trim(n / 1_000)}k`;
  return trim(n);
}

/** LineChart's: whole numbers below a thousand. */
export function compactLevel(n: number): string {
  if (n >= 1_000_000) return `${Math.round((n / 1_000_000) * 10) / 10}m`;
  if (n >= 1_000) return `${Math.round((n / 1_000) * 10) / 10}k`;
  return String(Math.round(n));
}

export type Points = { label: string; value: number }[];

export const BAR_W = 320;
export const BAR_H = 140;
export const BAR_PLOT: Box = { x: 30, y: 8, width: BAR_W - 38, height: BAR_H - 30 };

export function barSummary(points: Points, unit: string): string {
  const values = points.map((p) => Math.max(0, p.value));
  const peak = Math.max(0, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    `${total} ${unit || "in total"} across ${points.length} day${points.length === 1 ? "" : "s"}` +
    (peak > 0 ? `, busiest ${points[values.indexOf(peak)]?.label ?? ""} at ${peak}` : "")
  );
}

export const LINE_PLOT: Box = { x: 34, y: 8, width: BAR_W - 42, height: BAR_H - 30 };

export function lineSummary(points: Points, unit: string): string {
  const raw = points.map((p) => p.value);
  const first = raw[0];
  const last = raw[raw.length - 1];
  const net = last - first;
  return (
    `${unit || "Total"} ${last}, from ${first} on ${points[0].label}` +
    ` to ${last} on ${points[points.length - 1].label}` +
    ` — ${net === 0 ? "no change" : `${net > 0 ? "up" : "down"} ${Math.abs(net)}`}`
  );
}
