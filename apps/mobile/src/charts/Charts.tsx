import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from "react-native-svg";
import {
  areaPath,
  arcPath,
  bars,
  labelIndices,
  linePath,
  rebase,
  slices,
  slotCentres,
  ticks,
  yOf,
  type Box,
} from "@hypefy/core/chart-scale";
import { palette, family } from "@/theme";
import { BAR_H, BAR_PLOT, BAR_W, LINE_PLOT, barSummary, compactAxis, compactLevel, lineSummary, type Points } from "./words";

export { barSummary, compactAxis, compactLevel, lineSummary };

/**
 * The web's four charts (src/components/charts/BarChart, LineChart, Donut,
 * Sparkline), drawn with react-native-svg from the same core arithmetic
 * (@hypefy/core/chart-scale) at the same viewBoxes, so the shapes are the
 * web's to the unit. Each draws numbers into elements and nothing else.
 *
 * The web hands a screen reader a sentence through aria-label; here it is
 * accessibilityLabel on the wrapping View, the platform's equivalent.
 */




export function BarChart({ points, unit = "", color = palette.accent }: { points: Points; unit?: string; color?: string }) {
  if (points.length === 0) return <Text style={styles.nothing}>Nothing to chart yet.</Text>;
  const values = points.map((p) => Math.max(0, p.value));
  const peak = Math.max(0, ...values);
  const slots = bars(values.length, BAR_PLOT);
  const gridlines = ticks(peak, 2);
  const shown = new Set(labelIndices(points.length, 5));
  const base = BAR_PLOT.y + BAR_PLOT.height;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={barSummary(points, unit)} style={styles.wide}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${BAR_W} ${BAR_H}`}>
        {gridlines.map((t) => {
          const y = yOf(t, peak, BAR_PLOT);
          return [
            <Line key={`l${t}`} x1={BAR_PLOT.x} x2={BAR_PLOT.x + BAR_PLOT.width} y1={y} y2={y} stroke={palette.border} strokeWidth={1} />,
            <SvgText key={`t${t}`} x={BAR_PLOT.x - 6} y={y + 3.5} textAnchor="end" fontSize={9} fill={palette.faint}>
              {compactAxis(t)}
            </SvgText>,
          ];
        })}
        {values.map((v, i) => {
          const y = yOf(v, peak, BAR_PLOT);
          return (
            <Rect
              key={points[i].label + i}
              x={slots[i].x}
              y={v > 0 ? y : base - 1}
              width={slots[i].width}
              height={v > 0 ? Math.max(1, base - y) : 1}
              rx={Math.min(2, slots[i].width / 2)}
              fill={v > 0 ? color : palette.border}
            />
          );
        })}
        {points.map((p, i) =>
          shown.has(i) ? (
            <SvgText key={p.label + i} x={slots[i].x + slots[i].width / 2} y={BAR_H - 8} textAnchor="middle" fontSize={9} fill={palette.faint}>
              {p.label}
            </SvgText>
          ) : null,
        )}
        <Line x1={BAR_PLOT.x} x2={BAR_PLOT.x + BAR_PLOT.width} y1={base} y2={base} stroke={palette.border} strokeWidth={1} />
      </Svg>
    </View>
  );
}


export function LineChart({ points, unit = "", color = palette.accent }: { points: Points; unit?: string; color?: string }) {
  if (points.length < 2) return <Text style={styles.nothing}>Not enough days to chart yet.</Text>;
  const { values, max, floor } = rebase(points.map((p) => p.value));
  const xs = slotCentres(values.length, LINE_PLOT);
  const shown = new Set(labelIndices(points.length, 4));
  const axis = [
    { value: floor + max, y: yOf(max, max, LINE_PLOT) },
    { value: floor, y: yOf(0, max, LINE_PLOT) },
  ];
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={lineSummary(points, unit)} style={styles.wide}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${BAR_W} ${BAR_H}`}>
        {axis.map((a) => [
          <Line key={`l${a.value}`} x1={LINE_PLOT.x} x2={LINE_PLOT.x + LINE_PLOT.width} y1={a.y} y2={a.y} stroke={palette.border} strokeWidth={1} />,
          <SvgText key={`t${a.value}`} x={LINE_PLOT.x - 6} y={a.y + 3.5} textAnchor="end" fontSize={9} fill={palette.faint}>
            {compactLevel(a.value)}
          </SvgText>,
        ])}
        <Path d={areaPath(values, max, LINE_PLOT)} fill={color} opacity={0.13} />
        <Path d={linePath(values, max, LINE_PLOT)} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <Circle cx={xs[xs.length - 1]} cy={yOf(values[values.length - 1], max, LINE_PLOT)} r={3} fill={color} />
        {points.map((p, i) =>
          shown.has(i) ? (
            <SvgText key={p.label + i} x={xs[i]} y={BAR_H - 8} textAnchor="middle" fontSize={9} fill={palette.faint}>
              {p.label}
            </SvgText>
          ) : null,
        )}
      </Svg>
    </View>
  );
}

const DONUT = 120;
const R = 46;
const STROKE = 16;

export type Slice = { label: string; value: number; color: string };

export function Donut({ data, centreLabel }: { data: Slice[]; centreLabel?: string }) {
  const values = data.map((d) => Math.max(0, d.value));
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return <Text style={styles.nothing}>Nothing to show yet.</Text>;
  const parts = slices(values);
  const summary = data.map((d) => `${d.label} ${Math.round((Math.max(0, d.value) / total) * 100)}%`).join(", ");
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary} style={styles.donutRow}>
      <Svg width={DONUT} height={DONUT} viewBox={`0 0 ${DONUT} ${DONUT}`}>
        <Circle cx={DONUT / 2} cy={DONUT / 2} r={R} fill="none" stroke={palette.border} strokeWidth={STROKE} />
        {parts.map((s, i) =>
          s.end > s.start ? (
            <Path
              key={data[i].label}
              d={arcPath(DONUT / 2, DONUT / 2, R, s.start, s.end)}
              fill="none"
              stroke={data[i].color}
              strokeWidth={STROKE}
              strokeLinecap="butt"
            />
          ) : null,
        )}
        {centreLabel ? (
          <SvgText x={DONUT / 2} y={DONUT / 2 + 5} textAnchor="middle" fontSize={18} fontWeight="800" fill={palette.foreground}>
            {centreLabel}
          </SvgText>
        ) : null}
      </Svg>
      <View style={styles.legend}>
        {data.map((d) => (
          <View key={d.label} style={styles.legendRow}>
            <View style={[styles.dot, { backgroundColor: d.color }]} />
            <Text style={styles.legendLabel} numberOfLines={1}>
              {d.label}
            </Text>
            <Text style={styles.legendValue}>{Math.max(0, d.value)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const SPARK_W = 100;
const SPARK_H = 28;
const SPARK_BOX: Box = { x: 1, y: 2, width: SPARK_W - 2, height: SPARK_H - 4 };

/** A trend inside a number card: no axes, no labels, hidden from screen readers, as on the web. */
export function Sparkline({ values, color = palette.accent }: { values: number[]; color?: string }) {
  if (values.length < 2) return null;
  const peak = Math.max(0, ...values);
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.spark}>
      <Svg width="100%" height={SPARK_H} viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none">
        <Path d={areaPath(values, peak, SPARK_BOX)} fill={color} opacity={0.14} />
        <Path
          d={linePath(values, peak, SPARK_BOX)}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wide: { width: "100%", aspectRatio: BAR_W / BAR_H },
  nothing: { paddingHorizontal: 4, color: palette.faint, fontFamily: family.normal, fontSize: 12 },
  donutRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  legend: { flex: 1, minWidth: 0, gap: 6 },
  legendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendLabel: { flex: 1, minWidth: 0, color: palette.muted, fontFamily: family.normal, fontSize: 12 },
  legendValue: { color: palette.foreground, fontFamily: family.semibold, fontSize: 12 },
  spark: { marginTop: 4, height: SPARK_H },
});
