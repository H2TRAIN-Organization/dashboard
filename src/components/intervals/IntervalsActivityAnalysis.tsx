"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, RotateCcw } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CHART_GRID_DASH,
  CHART_GRID_STROKE,
  CHART_TICK_STYLE,
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  seriesColor,
  xAxisLabel,
  yAxisLabel,
} from "@/components/analytics/chart-theme";
import { apiRequest } from "@/lib/api-client";
import { METRIC_UNITS } from "@/lib/intervals/units";
import type { IntervalsUnits } from "@/lib/intervals/units";

const EMPTY = "—";
/** Duraciones (s) de la curva de potencia/rendimiento de la salida. */
const POWER_CURVE_DURATIONS = [5, 15, 30, 60, 120, 300, 600, 1200] as const;
/** Nº de bins de los histogramas y de umbrales de la curva de FC. */
const HISTOGRAM_BINS = 18;
const HR_CURVE_THRESHOLDS = 20;
/** syncId compartido por cronología principal y minigráficas. */
const CHRONOLOGY_SYNC_ID = "intervals-activity-chronology";

/**
 * Textos propios de este análisis. El llamante puede sobreescribirlos con
 * `labels`; todo texto visible pasa por aquí y tiene default en español.
 */
export interface IntervalsActivityAnalysisLabels {
  title: string;
  loading: string;
  error: string;
  retry: string;
  empty: string;
  chronology: string;
  timeMin: string;
  minutesShort: string;
  secondsShort: string;
  powerW: string;
  powerUnitW: string;
  heartRateBpm: string;
  cadenceRpm: string;
  cadenceUnit: string;
  altitudeM: string;
  altitudeUnit: string;
  speed: string;
  speedUnitKmh: string;
  speedUnitMph: string;
  powerDistribution: string;
  hrDistribution: string;
  frequencySeconds: string;
  frequencySamples: string;
  hrDurationCurve: string;
  minutes: string;
  decoupling: string;
  firstHalfEf: string;
  secondHalfEf: string;
  decouplingPercent: string;
  decouplingUnavailable: string;
  decouplingVelocityNote: string;
  averageHr: string;
  averagePower: string;
  averageSpeedMs: string;
  powerCurve: string;
  durationSec: string;
  duration: string;
  bestAverage: string;
  powerCurveNote: string;
  powerCurveVelocityNote: string;
  locale?: string;
}

type ResolvedLabels = IntervalsActivityAnalysisLabels;

export interface IntervalsActivityAnalysisProps {
  activityId: string;
  /**
   * Intervalos ya cargados por el llamante (tabla del detalle). Hoy el
   * análisis se calcula solo desde los streams del endpoint dedicado, así
   * que esta prop se acepta por compatibilidad y no se consume.
   */
  intervals?: readonly unknown[];
  labels?: Partial<IntervalsActivityAnalysisLabels>;
  units?: IntervalsUnits;
}

type StreamKey =
  | "time"
  | "watts"
  | "heartrate"
  | "cadence"
  | "altitude"
  | "velocity_smooth"
  | "distance";

const STREAM_KEYS: readonly StreamKey[] = [
  "time",
  "watts",
  "heartrate",
  "cadence",
  "altitude",
  "velocity_smooth",
  "distance",
];

interface ParsedActivityStreams {
  activityId: string;
  activityType: string | null;
  sourceCount: number;
  sampledCount: number;
  streams: Partial<Record<StreamKey, Array<number | null>>>;
}

/** Caché de módulo: solo éxitos, para no recargar al reabrir el detalle. */
const activityStreamsCache = new Map<string, ParsedActivityStreams>();

/** Parseo vacío reutilizable para un `activityId` vacío (sin petición). */
const EMPTY_PARSED: ParsedActivityStreams = {
  activityId: "",
  activityType: null,
  sourceCount: 0,
  sampledCount: 0,
  streams: {},
};

type LoadStatus = "loading" | "ok" | "error";

interface LoadState {
  activityId: string;
  retryNonce: number;
  status: LoadStatus;
  data: ParsedActivityStreams | null;
}

interface ChronologyPoint {
  index: number;
  timeSec: number;
  timeMin: number;
  watts: number | null;
  heartrate: number | null;
  cadence: number | null;
  altitude: number | null;
  /** Velocidad ya convertida a la unidad de visualización (km/h o mi/h). */
  speed: number | null;
  /** Velocidad cruda en m/s (desacoplamiento y curva sin potencia). */
  velocityMs: number | null;
}

interface BaseSeries {
  rows: ChronologyPoint[];
  timesSec: number[];
  /** Duración (s) representada por cada muestra. */
  weightsSec: number[];
  hasTime: boolean;
  hasWatts: boolean;
  hasHeartRate: boolean;
  hasCadence: boolean;
  hasAltitude: boolean;
  hasVelocity: boolean;
}

interface HistogramBin {
  label: string;
  min: number;
  max: number;
  value: number;
}

interface HrDurationPoint {
  threshold: number;
  minutes: number;
}

type DecouplingKind = "power" | "velocity";

interface DecouplingResult {
  kind: DecouplingKind | null;
  efFirst: number | null;
  efSecond: number | null;
  decouplingPercent: number | null;
  avgHrFirst: number | null;
  avgHrSecond: number | null;
  avgMetricFirst: number | null;
  avgMetricSecond: number | null;
}

interface BestAveragePoint {
  durationSec: number;
  /** Media máxima en W (potencia) o en m/s (velocidad): se convierte al pintar. */
  value: number;
}

interface PowerCurveResult {
  kind: DecouplingKind | null;
  points: BestAveragePoint[];
  totalDurationSec: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toFiniteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function formatInt(value: number | null | undefined, locale?: string): string {
  if (!isFiniteNumber(value)) return EMPTY;
  return Math.round(value).toLocaleString(locale);
}

function formatDecimal(
  value: number | null | undefined,
  digits: number,
  locale?: string,
): string {
  if (!isFiniteNumber(value)) return EMPTY;
  return value.toLocaleString(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatMinuteTick(value: unknown, locale?: string): string {
  const minutes = toFiniteOrNull(value);
  if (minutes === null) return EMPTY;
  return minutes.toLocaleString(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: Math.abs(minutes) < 10 ? 1 : 0,
  });
}

function formatDurationShort(
  totalSeconds: number,
  secondsLabel: string,
  minutesLabel: string,
  locale?: string,
): string {
  if (totalSeconds < 60) {
    return `${formatDecimal(totalSeconds, 0, locale)} ${secondsLabel}`;
  }
  const minutes = totalSeconds / 60;
  return `${formatDecimal(minutes, Number.isInteger(minutes) ? 0 : 1, locale)} ${minutesLabel}`;
}

function hasFiniteValues(values: Array<number | null> | undefined): boolean {
  return values?.some((value) => isFiniteNumber(value)) ?? false;
}

function finiteAt(
  values: Array<number | null> | undefined,
  index: number,
): number | null {
  const value = values?.[index];
  return isFiniteNumber(value) ? value : null;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? null)
    : (((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

function parseNumberArray(value: unknown): Array<number | null> | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => toFiniteOrNull(item));
}

function createEmptyParsed(activityId: string): ParsedActivityStreams {
  return {
    activityId,
    activityType: null,
    sourceCount: 0,
    sampledCount: 0,
    streams: {},
  };
}

function parseActivityStreams(
  raw: unknown,
  requestedActivityId: string,
): ParsedActivityStreams {
  if (!isRecord(raw)) return createEmptyParsed(requestedActivityId);
  const rawStreams = isRecord(raw.streams) ? raw.streams : {};
  const streams: Partial<Record<StreamKey, Array<number | null>>> = {};
  for (const key of STREAM_KEYS) {
    const parsed = parseNumberArray(rawStreams[key]);
    if (parsed !== undefined) streams[key] = parsed;
  }
  return {
    activityId:
      typeof raw.activityId === "string" && raw.activityId.trim()
        ? raw.activityId
        : requestedActivityId,
    activityType: typeof raw.activityType === "string" ? raw.activityType : null,
    sourceCount: toFiniteOrNull(raw.sourceCount) ?? 0,
    sampledCount: toFiniteOrNull(raw.sampledCount) ?? 0,
    streams,
  };
}

/**
 * Tiempos efectivos (s) por muestra. Usa el stream `time` tal cual; los
 * huecos/null se rellenan con el paso típico (mediana) y, sin stream de
 * tiempo, se sintetiza 1 s por muestra para no romper el resto de bloques.
 */
function buildEffectiveTimes(
  timeStream: Array<number | null> | undefined,
  count: number,
): { times: number[]; hasTime: boolean; stepSec: number } {
  const steps: number[] = [];
  let prevIndex = -1;
  let prevTime: number | null = null;
  let firstIndex = -1;
  let firstTime: number | null = null;
  for (let i = 0; i < count; i += 1) {
    const value = finiteAt(timeStream, i);
    if (value === null) continue;
    if (firstIndex === -1) {
      firstIndex = i;
      firstTime = value;
    }
    if (prevTime !== null && prevIndex >= 0 && i > prevIndex) {
      const step = (value - prevTime) / (i - prevIndex);
      if (Number.isFinite(step) && step > 0) steps.push(step);
    }
    prevIndex = i;
    prevTime = value;
  }
  const stepSec = median(steps) ?? 1;
  const times: number[] = new Array<number>(count);
  let lastIndex = -1;
  let lastTime: number | null = null;
  for (let i = 0; i < count; i += 1) {
    const value = finiteAt(timeStream, i);
    if (value !== null) {
      times[i] = value;
      lastIndex = i;
      lastTime = value;
    } else if (lastTime !== null && lastIndex >= 0) {
      times[i] = lastTime + stepSec * (i - lastIndex);
    } else if (firstTime !== null && firstIndex >= 0) {
      times[i] = firstTime - stepSec * (firstIndex - i);
    } else {
      times[i] = i * stepSec;
    }
  }
  return { times, hasTime: firstIndex >= 0, stepSec };
}

/** Peso temporal de cada muestra: diferencia con la siguiente (o paso típico). */
function buildSampleWeights(timesSec: readonly number[], stepSec: number): number[] {
  if (timesSec.length === 0) return [];
  const diffs: number[] = [];
  for (let i = 0; i < timesSec.length - 1; i += 1) {
    const diff = (timesSec[i + 1] ?? 0) - (timesSec[i] ?? 0);
    if (Number.isFinite(diff) && diff > 0) diffs.push(diff);
  }
  const fallback = median(diffs) ?? (stepSec > 0 ? stepSec : 1);
  const weights = timesSec.map((_, index) => {
    if (index >= timesSec.length - 1) return fallback;
    const diff = (timesSec[index + 1] ?? 0) - (timesSec[index] ?? 0);
    return Number.isFinite(diff) && diff > 0 ? diff : fallback;
  });
  return weights;
}

function buildBaseSeries(
  parsed: ParsedActivityStreams,
  speedFactor: number,
): BaseSeries {
  const { streams } = parsed;
  const count = STREAM_KEYS.reduce(
    (max, key) => Math.max(max, streams[key]?.length ?? 0),
    0,
  );
  const { times, hasTime, stepSec } = buildEffectiveTimes(streams.time, count);
  const weightsSec = buildSampleWeights(times, stepSec);
  const rows: ChronologyPoint[] = times.map((timeSec, index) => {
    const velocityMs = finiteAt(streams.velocity_smooth, index);
    return {
      index,
      timeSec,
      timeMin: timeSec / 60,
      watts: finiteAt(streams.watts, index),
      heartrate: finiteAt(streams.heartrate, index),
      cadence: finiteAt(streams.cadence, index),
      altitude: finiteAt(streams.altitude, index),
      speed: velocityMs !== null ? velocityMs * speedFactor : null,
      velocityMs,
    };
  });
  return {
    rows,
    timesSec: times,
    weightsSec,
    hasTime,
    hasWatts: hasFiniteValues(streams.watts),
    hasHeartRate: hasFiniteValues(streams.heartrate),
    hasCadence: hasFiniteValues(streams.cadence),
    hasAltitude: hasFiniteValues(streams.altitude),
    hasVelocity: hasFiniteValues(streams.velocity_smooth),
  };
}

/**
 * Histograma de ~18 bins. Con stream de tiempo la frecuencia es el tiempo
 * total (s) que cada muestra representa dentro del bin; sin él, el nº de
 * muestras. La FC ignora valores ≤ 0 (huecos de sensor).
 */
function buildHistogram(
  rows: readonly ChronologyPoint[],
  weightsSec: readonly number[],
  dataKey: "watts" | "heartrate",
  useSeconds: boolean,
  locale?: string,
): HistogramBin[] {
  const points: Array<{ value: number; weight: number }> = [];
  for (const row of rows) {
    const value = row[dataKey];
    if (!isFiniteNumber(value)) continue;
    if (dataKey === "heartrate" && value <= 0) continue;
    points.push({ value, weight: useSeconds ? (weightsSec[row.index] ?? 1) : 1 });
  }
  if (points.length === 0) return [];

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    min = Math.min(min, point.value);
    max = Math.max(max, point.value);
  }

  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];

  if (min === max) {
    const total = points.reduce((sum, point) => sum + point.weight, 0);
    return [
      {
        label: formatDecimal(min, 0, locale),
        min,
        max,
        value: total,
      },
    ];
  }

  const width = (max - min) / HISTOGRAM_BINS;
  const bins: HistogramBin[] = Array.from({ length: HISTOGRAM_BINS }, (_, index) => {
    const binMin = min + width * index;
    const binMax = index === HISTOGRAM_BINS - 1 ? max : binMin + width;
    return {
      label: `${formatDecimal(binMin, 0, locale)}–${formatDecimal(binMax, 0, locale)}`,
      min: binMin,
      max: binMax,
      value: 0,
    };
  });
  for (const point of points) {
    const binIndex = Math.min(
      HISTOGRAM_BINS - 1,
      Math.max(0, Math.floor((point.value - min) / width)),
    );
    const bin = bins[binIndex];
    if (bin) bin.value += point.weight;
  }
  return bins;
}

/**
 * Curva de duración de FC: para ~20 umbrales entre el mínimo y el máximo,
 * minutos totales (ponderados por el tiempo de cada muestra) con FC ≥ umbral.
 */
function buildHrDurationCurve(
  rows: readonly ChronologyPoint[],
  weightsSec: readonly number[],
): HrDurationPoint[] {
  const points: Array<{ hr: number; weightSec: number }> = [];
  for (const row of rows) {
    if (!isFiniteNumber(row.heartrate) || row.heartrate <= 0) continue;
    points.push({
      hr: row.heartrate,
      weightSec: weightsSec[row.index] ?? 1,
    });
  }
  if (points.length === 0) return [];

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    min = Math.min(min, point.hr);
    max = Math.max(max, point.hr);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];

  if (min === max) {
    const totalSec = points.reduce((sum, point) => sum + point.weightSec, 0);
    return [{ threshold: min, minutes: totalSec / 60 }];
  }

  const curve: HrDurationPoint[] = [];
  for (let step = 0; step < HR_CURVE_THRESHOLDS; step += 1) {
    const threshold = min + ((max - min) * step) / (HR_CURVE_THRESHOLDS - 1);
    let seconds = 0;
    for (const point of points) {
      if (point.hr >= threshold) seconds += point.weightSec;
    }
    curve.push({ threshold, minutes: seconds / 60 });
  }
  return curve;
}

function averageOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return sum / values.length;
}

/**
 * Desacoplamiento: mitades por nº de muestras emparejadas (FC + métrica).
 * EF = potencia/FC (o velocidad en m/s / FC); % = (EF1 − EF2) / EF1 × 100.
 */
function buildDecoupling(base: BaseSeries): DecouplingResult {
  const empty: DecouplingResult = {
    kind: null,
    efFirst: null,
    efSecond: null,
    decouplingPercent: null,
    avgHrFirst: null,
    avgHrSecond: null,
    avgMetricFirst: null,
    avgMetricSecond: null,
  };
  const kind: DecouplingKind | null = base.hasWatts
    ? "power"
    : base.hasVelocity
      ? "velocity"
      : null;
  if (kind === null) return empty;

  const paired: Array<{ hr: number; metric: number }> = [];
  for (const row of base.rows) {
    if (!isFiniteNumber(row.heartrate) || row.heartrate <= 0) continue;
    const metric = kind === "power" ? row.watts : row.velocityMs;
    if (!isFiniteNumber(metric)) continue;
    paired.push({ hr: row.heartrate, metric });
  }
  if (paired.length < 2) return { ...empty, kind };

  const split = Math.max(1, Math.floor(paired.length / 2));
  const first = paired.slice(0, split);
  const second = paired.slice(split);
  if (first.length === 0 || second.length === 0) return { ...empty, kind };

  const avgHrFirst = averageOf(first.map((point) => point.hr));
  const avgHrSecond = averageOf(second.map((point) => point.hr));
  const avgMetricFirst = averageOf(first.map((point) => point.metric));
  const avgMetricSecond = averageOf(second.map((point) => point.metric));
  const efFirst =
    avgHrFirst !== null && avgHrFirst > 0 && avgMetricFirst !== null
      ? avgMetricFirst / avgHrFirst
      : null;
  const efSecond =
    avgHrSecond !== null && avgHrSecond > 0 && avgMetricSecond !== null
      ? avgMetricSecond / avgHrSecond
      : null;
  const decouplingPercent =
    efFirst !== null && efFirst > 0 && efSecond !== null
      ? ((efFirst - efSecond) / efFirst) * 100
      : null;

  return {
    kind,
    efFirst,
    efSecond,
    decouplingPercent,
    avgHrFirst,
    avgHrSecond,
    avgMetricFirst,
    avgMetricSecond,
  };
}

/**
 * Mejor media máxima por duración con prefijos de integral temporal
 * (O(n × duraciones), dos punteros sobre el tiempo real del stream):
 * media = ∫v dt / D en la ventana [t, t+D] que más integral acumula.
 * Sin watts usa la velocidad (m/s); se convierte al pintar.
 */
function buildPowerCurve(base: BaseSeries): PowerCurveResult {
  const kind: DecouplingKind | null = base.hasWatts
    ? "power"
    : base.hasVelocity
      ? "velocity"
      : null;
  if (kind === null) return { kind, points: [], totalDurationSec: 0 };

  const pairs: Array<{ time: number; value: number }> = [];
  for (const row of base.rows) {
    const value = kind === "power" ? row.watts : row.velocityMs;
    if (!isFiniteNumber(value) || !Number.isFinite(row.timeSec)) continue;
    pairs.push({ time: row.timeSec, value });
  }
  if (pairs.length === 0) return { kind, points: [], totalDurationSec: 0 };
  pairs.sort((a, b) => a.time - b.time);

  const positiveDiffs: number[] = [];
  for (let i = 0; i < pairs.length - 1; i += 1) {
    const diff = (pairs[i + 1]?.time ?? 0) - (pairs[i]?.time ?? 0);
    if (diff > 0) positiveDiffs.push(diff);
  }
  const fallbackStep = median(positiveDiffs) ?? 1;

  const dts = pairs.map((pair, index) => {
    if (index >= pairs.length - 1) return fallbackStep;
    const diff = (pairs[index + 1]?.time ?? 0) - pair.time;
    return diff > 0 ? diff : fallbackStep;
  });

  // Prefijo de ∫v dt: prefix[i] = Σ_{k<i} v_k·dt_k.
  const prefix = new Array<number>(pairs.length + 1).fill(0);
  for (let i = 0; i < pairs.length; i += 1) {
    prefix[i + 1] = (prefix[i] ?? 0) + (pairs[i]?.value ?? 0) * (dts[i] ?? 0);
  }

  const firstTime = pairs[0]?.time ?? 0;
  const spanEnd = (pairs[pairs.length - 1]?.time ?? 0) + (dts[dts.length - 1] ?? 0);
  const totalDurationSec = spanEnd - firstTime;
  if (totalDurationSec <= 0) return { kind, points: [], totalDurationSec: 0 };

  const points: BestAveragePoint[] = [];
  for (const duration of POWER_CURVE_DURATIONS) {
    if (duration > totalDurationSec + 1e-9) continue;
    let best = Number.NEGATIVE_INFINITY;
    let endPtr = 0;
    for (let start = 0; start < pairs.length; start += 1) {
      const startTime = pairs[start]?.time ?? 0;
      const windowEnd = startTime + duration;
      if (windowEnd > spanEnd + 1e-9) break;
      while (
        endPtr < pairs.length &&
        (pairs[endPtr]?.time ?? 0) < windowEnd - 1e-9
      ) {
        endPtr += 1;
      }
      if (endPtr <= start) continue;
      let integral = (prefix[endPtr] ?? 0) - (prefix[start] ?? 0);
      // El último segmento incluido puede sobresalir de la ventana: se recorta.
      const lastSegment = endPtr - 1;
      const segmentEnd =
        (pairs[lastSegment]?.time ?? 0) + (dts[lastSegment] ?? 0);
      if (segmentEnd > windowEnd) {
        integral -= (pairs[lastSegment]?.value ?? 0) * (segmentEnd - windowEnd);
      }
      const mean = integral / duration;
      if (mean > best) best = mean;
    }
    if (Number.isFinite(best)) points.push({ durationSec: duration, value: best });
  }
  return { kind, points, totalDurationSec };
}

function ChartSectionTitle({ children }: { children: string }) {
  return (
    <h5 className="mb-2 text-xs font-semibold tracking-wide text-gray-700 uppercase">
      {children}
    </h5>
  );
}

interface MiniLineChartProps {
  title: string;
  data: ChronologyPoint[];
  dataKey: "cadence" | "altitude" | "speed";
  color: string;
  formatValue: (value: number) => string;
  timeUnitLabel: string;
  locale?: string;
}

function MiniLineChart({
  title,
  data,
  dataKey,
  color,
  formatValue,
  timeUnitLabel,
  locale,
}: MiniLineChartProps) {
  return (
    <div className="rounded-xl border border-gray-200/70 bg-white px-3 py-2">
      <ChartSectionTitle>{title}</ChartSectionTitle>
      <div role="img" aria-label={title}>
        <ResponsiveContainer width="100%" height={110}>
          <LineChart
            data={data}
            margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
            syncId={CHRONOLOGY_SYNC_ID}
          >
            <CartesianGrid strokeDasharray={CHART_GRID_DASH} stroke={CHART_GRID_STROKE} />
            <XAxis
              dataKey="timeMin"
              type="number"
              domain={[0, "dataMax"]}
              tick={{ ...CHART_TICK_STYLE, fontSize: 10 }}
              tickLine={false}
              minTickGap={32}
              tickFormatter={(value) => formatMinuteTick(value, locale)}
            />
            <YAxis
              dataKey={dataKey}
              domain={["auto", "auto"]}
              tick={{ ...CHART_TICK_STYLE, fontSize: 10 }}
              tickLine={false}
              width={36}
            />
            <Tooltip
              contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
              itemStyle={CHART_TOOLTIP_ITEM_STYLE}
              labelStyle={CHART_TOOLTIP_LABEL_STYLE}
              formatter={(value, name) => [
                formatValue(toFiniteOrNull(value) ?? Number.NaN),
                String(name ?? title),
              ]}
              labelFormatter={(label) => {
                const minutes = toFiniteOrNull(label);
                return minutes !== null
                  ? `${formatMinuteTick(minutes, locale)} ${timeUnitLabel}`
                  : String(label ?? "");
              }}
            />
            <Line
              type="monotone"
              dataKey={dataKey}
              name={title}
              stroke={color}
              strokeWidth={1.5}
              dot={false}
              activeDot={{ r: 3 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

interface HistogramChartProps {
  title: string;
  data: HistogramBin[];
  color: string;
  yAxisUnit: string;
  valueSuffix: string;
  locale?: string;
}

function HistogramChart({
  title,
  data,
  color,
  yAxisUnit,
  valueSuffix,
  locale,
}: HistogramChartProps) {
  return (
    <div className="rounded-xl border border-gray-200/70 bg-white px-3 py-2">
      <ChartSectionTitle>{title}</ChartSectionTitle>
      <div role="img" aria-label={title}>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray={CHART_GRID_DASH} stroke={CHART_GRID_STROKE} />
            <XAxis
              dataKey="label"
              tick={{ ...CHART_TICK_STYLE, fontSize: 10 }}
              tickLine={false}
              minTickGap={16}
              interval="preserveStartEnd"
              height={44}
              tickMargin={8}
            />
            <YAxis
              tick={CHART_TICK_STYLE}
              tickLine={false}
              width={44}
              domain={[0, "auto"]}
              label={yAxisLabel(yAxisUnit)}
            />
            <Tooltip
              contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
              itemStyle={CHART_TOOLTIP_ITEM_STYLE}
              labelStyle={CHART_TOOLTIP_LABEL_STYLE}
              formatter={(value, name) => {
                const num = toFiniteOrNull(value);
                const formatted =
                  num === null
                    ? EMPTY
                    : valueSuffix
                      ? `${formatDecimal(num, 1, locale)} ${valueSuffix}`
                      : formatDecimal(num, 0, locale);
                return [formatted, String(name ?? yAxisUnit)];
              }}
              labelFormatter={(label) => String(label ?? "")}
            />
            <Bar
              dataKey="value"
              name={yAxisUnit}
              fill={color}
              radius={[4, 4, 0, 0]}
              maxBarSize={36}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function IntervalsActivityAnalysis({
  activityId,
  labels,
  units = METRIC_UNITS,
}: IntervalsActivityAnalysisProps) {
  const locale = labels?.locale ?? "es-ES";
  const t: ResolvedLabels = {
    title: labels?.title ?? "Análisis de la actividad",
    loading: labels?.loading ?? "Cargando análisis de la actividad…",
    error: labels?.error ?? "No se pudo cargar el análisis de la actividad",
    retry: labels?.retry ?? "Reintentar",
    empty: labels?.empty ?? "Sin datos de series para esta actividad",
    chronology: labels?.chronology ?? "Cronología",
    timeMin: labels?.timeMin ?? "Tiempo (min)",
    minutesShort: labels?.minutesShort ?? "min",
    secondsShort: labels?.secondsShort ?? "s",
    powerW: labels?.powerW ?? "Potencia (W)",
    powerUnitW: labels?.powerUnitW ?? "W",
    heartRateBpm: labels?.heartRateBpm ?? "FC (lpm)",
    cadenceRpm: labels?.cadenceRpm ?? "Cadencia (rpm)",
    cadenceUnit: labels?.cadenceUnit ?? "rpm",
    altitudeM: labels?.altitudeM ?? "Altitud (m)",
    altitudeUnit: labels?.altitudeUnit ?? "m",
    speed: labels?.speed ?? "Velocidad",
    speedUnitKmh: labels?.speedUnitKmh ?? "km/h",
    speedUnitMph: labels?.speedUnitMph ?? "mi/h",
    powerDistribution: labels?.powerDistribution ?? "Distribución de potencia",
    hrDistribution: labels?.hrDistribution ?? "Distribución de FC",
    frequencySeconds: labels?.frequencySeconds ?? "Segundos",
    frequencySamples: labels?.frequencySamples ?? "Muestras",
    hrDurationCurve:
      labels?.hrDurationCurve ?? "Tiempo acumulado por encima de FC",
    minutes: labels?.minutes ?? "Minutos",
    decoupling: labels?.decoupling ?? "Desacoplamiento",
    firstHalfEf: labels?.firstHalfEf ?? "1.ª mitad (EF)",
    secondHalfEf: labels?.secondHalfEf ?? "2.ª mitad (EF)",
    decouplingPercent: labels?.decouplingPercent ?? "Desacoplamiento (%)",
    decouplingUnavailable:
      labels?.decouplingUnavailable ??
      "Datos insuficientes para calcular el desacoplamiento",
    decouplingVelocityNote:
      labels?.decouplingVelocityNote ??
      "EF calculado con velocidad/FC (sin datos de potencia)",
    averageHr: labels?.averageHr ?? "FC media (lpm)",
    averagePower: labels?.averagePower ?? "Potencia media (W)",
    averageSpeedMs: labels?.averageSpeedMs ?? "Velocidad media (m/s)",
    powerCurve: labels?.powerCurve ?? "Curva de potencia de la salida",
    durationSec: labels?.durationSec ?? "Duración (s)",
    duration: labels?.duration ?? "Duración",
    bestAverage: labels?.bestAverage ?? "Mejor media máxima",
    powerCurveNote:
      labels?.powerCurveNote ??
      "Mejor media máxima en ventanas deslizantes de la duración indicada.",
    powerCurveVelocityNote:
      labels?.powerCurveVelocityNote ??
      "Sin datos de potencia: curva construida con la velocidad media.",
    locale,
  };

  const [retryNonce, setRetryNonce] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>(() => {
    const cached = activityStreamsCache.get(activityId);
    return {
      activityId,
      retryNonce: 0,
      status: cached ? "ok" : "loading",
      data: cached ?? null,
    };
  });

  useEffect(() => {
    if (!activityId.trim()) return undefined;
    if (activityStreamsCache.has(activityId)) return undefined;

    const controller = new AbortController();
    void (async () => {
      try {
        const raw = await apiRequest<unknown>(
          `/api/intervals/activity-streams?id=${encodeURIComponent(activityId)}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        const parsed = parseActivityStreams(raw, activityId);
        activityStreamsCache.set(activityId, parsed);
        setLoadState({ activityId, retryNonce, status: "ok", data: parsed });
      } catch (error) {
        if (
          controller.signal.aborted ||
          (error instanceof Error && error.name === "AbortError")
        ) {
          return;
        }
        setLoadState({ activityId, retryNonce, status: "error", data: null });
      }
    })();
    return () => controller.abort();
  }, [activityId, retryNonce]);

  const cachedData = activityStreamsCache.get(activityId) ?? null;
  const currentState =
    loadState.activityId === activityId && loadState.retryNonce === retryNonce
      ? loadState
      : null;
  const isEmptyActivityId = !activityId.trim();
  const status: LoadStatus = isEmptyActivityId
    ? "ok"
    : (currentState?.status ?? (cachedData ? "ok" : "loading"));
  const parsed = isEmptyActivityId
    ? EMPTY_PARSED
    : (currentState?.data ?? cachedData);

  const speedFactor = units.distance === "mi" ? 2.23694 : 3.6;
  const speedUnit = units.distance === "mi" ? t.speedUnitMph : t.speedUnitKmh;
  const speedLabel = `${t.speed} (${speedUnit})`;

  const base = useMemo(
    () =>
      parsed
        ? buildBaseSeries(parsed, speedFactor)
        : buildBaseSeries(createEmptyParsed(activityId), speedFactor),
    [activityId, parsed, speedFactor],
  );

  const powerHistogram = useMemo(
    () => buildHistogram(base.rows, base.weightsSec, "watts", base.hasTime, locale),
    [base, locale],
  );
  const hrHistogram = useMemo(
    () =>
      buildHistogram(base.rows, base.weightsSec, "heartrate", base.hasTime, locale),
    [base, locale],
  );
  const hrDurationCurve = useMemo(
    () => buildHrDurationCurve(base.rows, base.weightsSec),
    [base],
  );
  const decoupling = useMemo(() => buildDecoupling(base), [base]);
  const powerCurve = useMemo(() => buildPowerCurve(base), [base]);

  const powerCurvePoints = powerCurve.points.map((point) => ({
    durationSec: point.durationSec,
    value:
      powerCurve.kind === "velocity" ? point.value * speedFactor : point.value,
  }));
  const powerCurveUnit =
    powerCurve.kind === "velocity" ? speedUnit : t.powerUnitW;
  const powerCurveYLabel =
    powerCurve.kind === "velocity" ? speedLabel : t.powerW;
  const powerCurveColor =
    powerCurve.kind === "velocity" ? seriesColor(2) : seriesColor(0);

  const hasRelevant =
    base.hasWatts ||
    base.hasHeartRate ||
    base.hasCadence ||
    base.hasAltitude ||
    base.hasVelocity;
  const hasMiniCharts = base.hasCadence || base.hasAltitude || base.hasVelocity;
  const showMainChronology = base.hasWatts || base.hasHeartRate;
  const mainPrimaryKey = base.hasWatts ? "watts" : "heartrate";
  const mainPrimaryName = base.hasWatts ? t.powerW : t.heartRateBpm;
  const mainPrimaryColor = base.hasWatts ? seriesColor(0) : seriesColor(3);
  const showRightAxis = base.hasWatts && base.hasHeartRate;

  const decouplingRounded =
    decoupling.decouplingPercent !== null
      ? Math.round(decoupling.decouplingPercent * 10) / 10
      : null;
  const decouplingValueClass =
    decouplingRounded === null
      ? "text-gray-900"
      : decouplingRounded <= 5
        ? "text-emerald-600"
        : decouplingRounded <= 10
          ? "text-amber-600"
          : "text-red-600";
  const decouplingCardClass =
    decouplingRounded === null
      ? "border-gray-200/70 bg-white"
      : decouplingRounded <= 5
        ? "border-emerald-200 bg-emerald-50/60"
        : decouplingRounded <= 10
          ? "border-amber-200 bg-amber-50/60"
          : "border-red-200 bg-red-50/60";

  function formatEf(value: number | null): string {
    if (value === null) return EMPTY;
    return formatDecimal(value, decoupling.kind === "velocity" ? 3 : 2, locale);
  }

  function decouplingSubtext(half: 1 | 2): string | null {
    if (decoupling.kind === null) return null;
    const avgHr = half === 1 ? decoupling.avgHrFirst : decoupling.avgHrSecond;
    const avgMetric =
      half === 1 ? decoupling.avgMetricFirst : decoupling.avgMetricSecond;
    if (avgHr === null || avgMetric === null) return null;
    const metricText =
      decoupling.kind === "power"
        ? `${t.averagePower} ${formatInt(avgMetric, locale)}`
        : `${t.averageSpeedMs} ${formatDecimal(avgMetric, 2, locale)}`;
    return `${t.averageHr} ${formatInt(avgHr, locale)} · ${metricText}`;
  }

  const firstHalfSubtext = decouplingSubtext(1);
  const secondHalfSubtext = decouplingSubtext(2);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Activity aria-hidden="true" className="size-4 text-blue-600" />
        <h4 className="text-xs font-semibold tracking-wide text-gray-700 uppercase">
          {t.title}
        </h4>
      </div>

      {status === "loading" ? (
        <p className="text-sm text-gray-500" role="status">
          {t.loading}
        </p>
      ) : null}

      {status === "error" ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-gray-500">{t.error}</p>
          <button
            type="button"
            onClick={() => setRetryNonce((current) => current + 1)}
            className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:border-blue-300 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:outline-none"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            {t.retry}
          </button>
        </div>
      ) : null}

      {status === "ok" && !hasRelevant ? (
        <p className="text-sm text-gray-500">{t.empty}</p>
      ) : null}

      {status === "ok" && hasRelevant ? (
        <div className="space-y-4">
          {showMainChronology || hasMiniCharts ? (
            <div className="space-y-3">
              <ChartSectionTitle>{t.chronology}</ChartSectionTitle>

              {showMainChronology ? (
                <div className="rounded-xl border border-gray-200/70 bg-white px-3 py-2">
                  <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: mainPrimaryColor }}
                      />
                      <span className="tabular-nums">{mainPrimaryName}</span>
                    </span>
                    {showRightAxis ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="size-2.5 rounded-full"
                          style={{ backgroundColor: seriesColor(3) }}
                        />
                        <span className="tabular-nums">{t.heartRateBpm}</span>
                      </span>
                    ) : null}
                  </div>
                  <div role="img" aria-label={t.chronology}>
                    <ResponsiveContainer width="100%" height={280}>
                      <ComposedChart
                        data={base.rows}
                        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                        syncId={CHRONOLOGY_SYNC_ID}
                      >
                        <CartesianGrid
                          strokeDasharray={CHART_GRID_DASH}
                          stroke={CHART_GRID_STROKE}
                        />
                        <XAxis
                          dataKey="timeMin"
                          type="number"
                          domain={[0, "dataMax"]}
                          tick={CHART_TICK_STYLE}
                          tickLine={false}
                          minTickGap={32}
                          tickFormatter={(value) =>
                            formatMinuteTick(value, locale)
                          }
                          label={xAxisLabel(t.timeMin)}
                        />
                        <YAxis
                          yAxisId="left"
                          orientation="left"
                          domain={["auto", "auto"]}
                          tick={CHART_TICK_STYLE}
                          tickLine={false}
                          width={52}
                          label={yAxisLabel(mainPrimaryName)}
                        />
                        {showRightAxis ? (
                          <YAxis
                            yAxisId="right"
                            orientation="right"
                            domain={["auto", "auto"]}
                            tick={CHART_TICK_STYLE}
                            tickLine={false}
                            width={52}
                            label={yAxisLabel(t.heartRateBpm)}
                          />
                        ) : null}
                        <Tooltip
                          contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                          itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                          labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                          formatter={(value, name) => {
                            const num = toFiniteOrNull(value);
                            return [
                              formatInt(num, locale),
                              String(name ?? mainPrimaryName),
                            ];
                          }}
                          labelFormatter={(label) => {
                            const minutes = toFiniteOrNull(label);
                            return minutes !== null
                              ? `${formatMinuteTick(minutes, locale)} ${t.minutesShort}`
                              : String(label ?? "");
                          }}
                        />
                        <Line
                          yAxisId="left"
                          type="monotone"
                          dataKey={mainPrimaryKey}
                          name={mainPrimaryName}
                          stroke={mainPrimaryColor}
                          strokeWidth={2}
                          dot={false}
                          activeDot={{ r: 4 }}
                          connectNulls={false}
                          isAnimationActive={false}
                        />
                        {showRightAxis ? (
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="heartrate"
                            name={t.heartRateBpm}
                            stroke={seriesColor(3)}
                            strokeWidth={2}
                            dot={false}
                            activeDot={{ r: 4 }}
                            connectNulls={false}
                            isAnimationActive={false}
                          />
                        ) : null}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : null}

              {hasMiniCharts ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {base.hasCadence ? (
                    <MiniLineChart
                      title={t.cadenceRpm}
                      data={base.rows}
                      dataKey="cadence"
                      color={seriesColor(4)}
                      formatValue={(value) =>
                        `${formatInt(value, locale)} ${t.cadenceUnit}`
                      }
                      timeUnitLabel={t.minutesShort}
                      locale={locale}
                    />
                  ) : null}
                  {base.hasAltitude ? (
                    <MiniLineChart
                      title={t.altitudeM}
                      data={base.rows}
                      dataKey="altitude"
                      color={seriesColor(1)}
                      formatValue={(value) =>
                        `${formatDecimal(value, 1, locale)} ${t.altitudeUnit}`
                      }
                      timeUnitLabel={t.minutesShort}
                      locale={locale}
                    />
                  ) : null}
                  {base.hasVelocity ? (
                    <MiniLineChart
                      title={speedLabel}
                      data={base.rows}
                      dataKey="speed"
                      color={seriesColor(2)}
                      formatValue={(value) =>
                        `${formatDecimal(value, 1, locale)} ${speedUnit}`
                      }
                      timeUnitLabel={t.minutesShort}
                      locale={locale}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {powerHistogram.length > 0 || hrHistogram.length > 0 ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {powerHistogram.length > 0 ? (
                <HistogramChart
                  title={t.powerDistribution}
                  data={powerHistogram}
                  color={seriesColor(0)}
                  yAxisUnit={
                    base.hasTime ? t.frequencySeconds : t.frequencySamples
                  }
                  valueSuffix={base.hasTime ? t.secondsShort : ""}
                  locale={locale}
                />
              ) : null}
              {hrHistogram.length > 0 ? (
                <HistogramChart
                  title={t.hrDistribution}
                  data={hrHistogram}
                  color={seriesColor(3)}
                  yAxisUnit={
                    base.hasTime ? t.frequencySeconds : t.frequencySamples
                  }
                  valueSuffix={base.hasTime ? t.secondsShort : ""}
                  locale={locale}
                />
              ) : null}
            </div>
          ) : null}

          {hrDurationCurve.length > 0 ? (
            <div className="rounded-xl border border-gray-200/70 bg-white px-3 py-2">
              <ChartSectionTitle>{t.hrDurationCurve}</ChartSectionTitle>
              <div role="img" aria-label={t.hrDurationCurve}>
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart
                    data={hrDurationCurve}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray={CHART_GRID_DASH}
                      stroke={CHART_GRID_STROKE}
                    />
                    <XAxis
                      dataKey="threshold"
                      type="number"
                      domain={["dataMin", "dataMax"]}
                      tick={CHART_TICK_STYLE}
                      tickLine={false}
                      minTickGap={32}
                      tickFormatter={(value) =>
                        formatInt(toFiniteOrNull(value), locale)
                      }
                      label={xAxisLabel(t.heartRateBpm)}
                    />
                    <YAxis
                      tick={CHART_TICK_STYLE}
                      tickLine={false}
                      width={52}
                      domain={[0, "auto"]}
                      label={yAxisLabel(t.minutes)}
                    />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                      itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      formatter={(value, name) => [
                        `${formatDecimal(toFiniteOrNull(value), 1, locale)} ${t.minutesShort}`,
                        String(name ?? t.minutes),
                      ]}
                      labelFormatter={(label) => {
                        const threshold = toFiniteOrNull(label);
                        return threshold !== null
                          ? `${t.heartRateBpm}: ${formatInt(threshold, locale)}`
                          : String(label ?? "");
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="minutes"
                      name={t.minutes}
                      stroke={seriesColor(3)}
                      strokeWidth={2}
                      fill={seriesColor(3)}
                      fillOpacity={0.16}
                      dot={false}
                      activeDot={{ r: 4 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          <div>
            <ChartSectionTitle>{t.decoupling}</ChartSectionTitle>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-gray-200/70 bg-white px-3 py-2">
                <p className="text-xs font-medium tracking-wide text-gray-500 uppercase">
                  {t.firstHalfEf}
                </p>
                <p className="mt-0.5 text-base font-semibold text-gray-900 tabular-nums">
                  {formatEf(decoupling.efFirst)}
                </p>
                {firstHalfSubtext ? (
                  <p className="mt-0.5 text-xs text-gray-500 tabular-nums">
                    {firstHalfSubtext}
                  </p>
                ) : null}
              </div>
              <div className="rounded-xl border border-gray-200/70 bg-white px-3 py-2">
                <p className="text-xs font-medium tracking-wide text-gray-500 uppercase">
                  {t.secondHalfEf}
                </p>
                <p className="mt-0.5 text-base font-semibold text-gray-900 tabular-nums">
                  {formatEf(decoupling.efSecond)}
                </p>
                {secondHalfSubtext ? (
                  <p className="mt-0.5 text-xs text-gray-500 tabular-nums">
                    {secondHalfSubtext}
                  </p>
                ) : null}
              </div>
              <div
                className={`rounded-xl border px-3 py-2 ${decouplingCardClass}`}
              >
                <p className="text-xs font-medium tracking-wide text-gray-500 uppercase">
                  {t.decouplingPercent}
                </p>
                <p
                  className={`mt-0.5 text-base font-semibold tabular-nums ${decouplingValueClass}`}
                >
                  {decouplingRounded !== null
                    ? `${formatDecimal(decouplingRounded, 1, locale)} %`
                    : EMPTY}
                </p>
              </div>
            </div>
            {decouplingRounded === null ? (
              <p className="mt-2 text-xs text-gray-500">
                {t.decouplingUnavailable}
              </p>
            ) : decoupling.kind === "velocity" ? (
              <p className="mt-2 text-xs text-gray-500">
                {t.decouplingVelocityNote}
              </p>
            ) : null}
          </div>

          {powerCurvePoints.length > 0 ? (
            <div className="rounded-xl border border-gray-200/70 bg-white px-3 py-2">
              <ChartSectionTitle>{t.powerCurve}</ChartSectionTitle>
              <div role="img" aria-label={t.powerCurve}>
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart
                    data={powerCurvePoints}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray={CHART_GRID_DASH}
                      stroke={CHART_GRID_STROKE}
                    />
                    <XAxis
                      dataKey="durationSec"
                      type="number"
                      scale="log"
                      domain={["dataMin", "dataMax"]}
                      ticks={powerCurvePoints.map((point) => point.durationSec)}
                      tick={CHART_TICK_STYLE}
                      tickLine={false}
                      tickFormatter={(value) =>
                        formatDurationShort(
                          toFiniteOrNull(value) ?? 0,
                          t.secondsShort,
                          t.minutesShort,
                          locale,
                        )
                      }
                      label={xAxisLabel(t.durationSec)}
                    />
                    <YAxis
                      tick={CHART_TICK_STYLE}
                      tickLine={false}
                      width={52}
                      domain={["auto", "auto"]}
                      label={yAxisLabel(powerCurveYLabel)}
                    />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                      itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      formatter={(value, name) => {
                        const num = toFiniteOrNull(value);
                        const formatted =
                          powerCurve.kind === "velocity"
                            ? `${formatDecimal(num, 1, locale)} ${powerCurveUnit}`
                            : `${formatInt(num, locale)} ${powerCurveUnit}`;
                        return [formatted, String(name ?? t.bestAverage)];
                      }}
                      labelFormatter={(label) => {
                        const seconds = toFiniteOrNull(label);
                        return seconds !== null
                          ? formatDurationShort(
                              seconds,
                              t.secondsShort,
                              t.minutesShort,
                              locale,
                            )
                          : String(label ?? "");
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="value"
                      name={t.bestAverage}
                      stroke={powerCurveColor}
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      activeDot={{ r: 4 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[420px] text-sm">
                  <thead>
                    <tr className="border-b border-gray-200/80 text-left text-xs tracking-wide text-gray-500 uppercase">
                      <th scope="col" className="px-3 py-2 font-semibold">
                        {t.duration}
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-semibold">
                        {t.bestAverage} ({powerCurveUnit})
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {powerCurvePoints.map((point) => (
                      <tr
                        key={point.durationSec}
                        className="border-b border-gray-100 last:border-b-0"
                      >
                        <td className="px-3 py-2 whitespace-nowrap text-gray-700 tabular-nums">
                          {formatDurationShort(
                            point.durationSec,
                            t.secondsShort,
                            t.minutesShort,
                            locale,
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
                          {powerCurve.kind === "velocity"
                            ? formatDecimal(point.value, 1, locale)
                            : formatInt(point.value, locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="mt-2 text-xs text-gray-500">
                {powerCurve.kind === "velocity"
                  ? t.powerCurveVelocityNote
                  : t.powerCurveNote}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default IntervalsActivityAnalysis;
