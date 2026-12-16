"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, Download, Search } from "lucide-react";
import { apiRequest } from "@/lib/api-client";
import { ActivityTypeIcon } from "@/components/intervals/activity-type-icons";
import {
  IntervalsActivityAnalysis,
  type IntervalsActivityAnalysisLabels,
} from "@/components/intervals/IntervalsActivityAnalysis";
import Pagination, { type PaginationLabels } from "@/components/intervals/Pagination";
import type { IntervalsActivity, IntervalsLabels } from "@/lib/intervals/types";
import { METRIC_UNITS, metersToKmOrMi } from "@/lib/intervals/units";
import type { IntervalsUnits } from "@/lib/intervals/units";

const EMPTY = "—";
const ALL_TYPES = "__all__";
const PAGE_SIZE = 15;
const PAGE_SIZE_OPTIONS = [15, 25, 50, 100];
const ZONE_BAR_CLASSES = [
  "bg-blue-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-orange-500",
  "bg-red-500",
  "bg-violet-500",
  "bg-cyan-500",
  "bg-pink-500",
];

export interface ActivitySpecificLabels {
  trainings: string;
  viewDetails: string;
  hideDetails: string;
  noResults: string;
  searchActivities: string;
  activityType: string;
  allTypes: string;
  date: string;
  name: string;
  type: string;
  duration: string;
  distanceKm: string;
  /** Encabezado de distancia en millas (T32); solo con `units.distance === 'mi'`. */
  distanceMi?: string;
  averageHr: string;
  averagePower: string;
  trainingLoad: string;
  intensity: string;
  calories: string;
  detail: string;
  description: string;
  hrZones: string;
  powerZones: string;
  paceZones: string;
  intervalSummary: string;
  variabilityIndex: string;
  efficiencyFactor: string;
  decoupling: string;
  zone: string;
  /** Tabla de intervalos del detalle expandido (T40); opcionales con default ES. */
  intervalsTable?: string;
  intervalsLoading?: string;
  intervalsEmpty?: string;
  intervalsError?: string;
  intervalsSkyline?: string;
  /** Tabla de intervalos mejorada; opcionales con default ES. */
  selectAll?: string;
  selectInterval?: string;
  exportCsv?: string;
  averageRow?: string;
  totalRow?: string;
  cadence?: string;
  locale?: string;
}

type ResolvedActivityLabels = ActivitySpecificLabels & {
  distanceMi: string;
  intervalsTable: string;
  intervalsLoading: string;
  intervalsEmpty: string;
  intervalsError: string;
  intervalsSkyline: string;
  selectAll: string;
  selectInterval: string;
  exportCsv: string;
  averageRow: string;
  totalRow: string;
  cadence: string;
};

type ActivityIntervalsLoadState =
  | { status: "loading" }
  | { status: "ok"; intervals: unknown[]; groups: unknown[] }
  | { status: "error" };

export interface IntervalsActivitiesProps {
  activities: IntervalsActivity[];
  labels?: Partial<IntervalsLabels> & Partial<ActivitySpecificLabels>;
  /**
   * Unidades de visualización (T32). Por defecto `METRIC_UNITS`: la API
   * da la distancia en metros y, sin prop, la tabla la muestra en km
   * con 2 decimales, como históricamente. El detalle no muestra
   * distancias (solo tiempos de zona y %).
   */
  units?: IntervalsUnits;
  /**
   * Etiquetas propias del análisis avanzado (S8). Si no se pasan, el
   * componente usa sus defaults en español; así no hereda claves genéricas
   * de la tabla de actividades como `title` o `decoupling`.
   */
  analysisLabels?: Partial<IntervalsActivityAnalysisLabels>;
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

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatDuration(totalSeconds: number | null | undefined): string {
  if (!isFiniteNumber(totalSeconds) || totalSeconds < 0) return EMPTY;
  const seconds = Math.floor(totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return `${hours}:${pad2(minutes)}:${pad2(rest)}`;
}

function formatZoneTime(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds);
  if (seconds >= 3600) return formatDuration(seconds);
  return `${Math.floor(seconds / 60)}:${pad2(seconds % 60)}`;
}

/**
 * Distancia en metros (API) → km o millas según `units`, siempre con
 * 2 decimales como el histórico en km. Sin unidades: métrico.
 */
function formatDistanceValue(
  distanceMeters: number | null | undefined,
  units: IntervalsUnits,
  locale?: string,
): string {
  const converted = metersToKmOrMi(distanceMeters, units);
  if (converted === null) return EMPTY;
  return formatDecimal(converted.value, 2, locale);
}

function formatDate(value: string | null | undefined, locale?: string): string {
  if (!value?.trim()) return EMPTY;
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (match) {
    const [, year, month, day, hour, minute] = match;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    const formatted = date.toLocaleDateString(locale, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: "UTC",
    });
    return hour ? `${formatted} ${hour}:${minute}` : formatted;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? EMPTY : parsed.toLocaleDateString(locale);
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

function activityDetailId(id: string): string {
  return `intervals-activity-${id}-detail`;
}

function startTimestamp(activity: IntervalsActivity): number {
  const parsed = Date.parse(activity.start_date_local ?? activity.start_date ?? "");
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

function getDecoupling(activity: IntervalsActivity): number | null {
  const value: unknown = activity.decoupling;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatIntervalSummary(value: unknown): string | null {
  if (typeof value === "string") {
    return value.trim() ? value : null;
  }
  if (Array.isArray(value)) {
    const lines = value.flatMap((item) => {
      if (typeof item === "string" && item.trim()) return [item.trim()];
      if (typeof item === "number" && Number.isFinite(item)) return [String(item)];
      return [];
    });
    return lines.length > 0 ? lines.join("\n") : null;
  }
  return null;
}

function isIntervalRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function intervalNumber(
  record: Record<string, unknown>,
  keys: readonly string[],
): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

function intervalText(
  record: Record<string, unknown>,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function hasPositiveValues(values: Array<number | null> | null | undefined): boolean {
  return values?.some((value) => isFiniteNumber(value) && value > 0) ?? false;
}

const NO_INTERVALS: unknown[] = [];

interface IntervalTableRow {
  typeLabel: string | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  cadence: number | null;
  averageHr: number | null;
  averagePower: number | null;
  intensity: number | null;
  zone: number | null;
}

function parseIntervalRow(item: unknown): IntervalTableRow {
  const record = isIntervalRecord(item) ? item : {};
  return {
    typeLabel: intervalText(record, ["type", "label"]),
    durationSeconds: intervalNumber(record, ["moving_time", "elapsed_time", "duration"]),
    distanceMeters: intervalNumber(record, ["distance", "distance_m", "total_distance"]),
    cadence: intervalNumber(record, ["average_cadence", "cadence", "avg_cadence"]),
    averageHr: intervalNumber(record, ["average_heartrate"]),
    averagePower: intervalNumber(record, ["average_watts", "weighted_average_watts"]),
    intensity: intervalNumber(record, ["intensity"]),
    zone: intervalNumber(record, ["zone", "icu_zone"]),
  };
}

function meanOf(values: ReadonlyArray<number | null>): number | null {
  let sum = 0;
  let count = 0;
  for (const value of values) {
    if (isFiniteNumber(value)) {
      sum += value;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

function sumOf(values: ReadonlyArray<number | null>): number | null {
  let sum = 0;
  let count = 0;
  for (const value of values) {
    if (isFiniteNumber(value)) {
      sum += value;
      count += 1;
    }
  }
  return count > 0 ? sum : null;
}

/**
 * Media de un campo ponderada por duración (criterio para FC/potencia en
 * la fila "Media"): cada valor pesa según los segundos de su intervalo.
 * Si ninguna fila seleccionada tiene duración > 0 utilizable, cae a media
 * simple de los valores presentes.
 */
function durationWeightedMean(
  rows: ReadonlyArray<IntervalTableRow>,
  pick: (row: IntervalTableRow) => number | null,
): number | null {
  let weightedSum = 0;
  let totalWeight = 0;
  let simpleSum = 0;
  let simpleCount = 0;
  for (const row of rows) {
    const value = pick(row);
    if (!isFiniteNumber(value)) continue;
    simpleSum += value;
    simpleCount += 1;
    const weight = row.durationSeconds;
    if (isFiniteNumber(weight) && weight > 0) {
      weightedSum += value * weight;
      totalWeight += weight;
    }
  }
  if (totalWeight > 0) return weightedSum / totalWeight;
  return simpleCount > 0 ? simpleSum / simpleCount : null;
}

function escapeCsvValue(value: string | number | null): string {
  if (value === null) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function ZoneBars({
  title,
  values,
  zoneLabel,
  locale,
}: {
  title: string;
  values: Array<number | null> | null | undefined;
  zoneLabel: string;
  locale?: string;
}) {
  if (!values || !hasPositiveValues(values)) return null;
  const total = values.reduce<number>(
    (sum, value) => sum + (isFiniteNumber(value) && value > 0 ? value : 0),
    0,
  );
  if (total <= 0) return null;

  return (
    <div>
      <h5 className="mb-2 text-xs font-semibold tracking-wide text-gray-700 uppercase">
        {title}
      </h5>
      <div className="space-y-1.5">
        {values.map((value, index) => {
          const seconds = isFiniteNumber(value) && value > 0 ? value : 0;
          const percent = (seconds / total) * 100;
          const barClass = ZONE_BAR_CLASSES[index % ZONE_BAR_CLASSES.length];
          return (
            <div key={`${title}-${index}`} className="grid grid-cols-[2rem_1fr_7rem] items-center gap-2">
              <span className="text-xs font-medium text-gray-600">
                {zoneLabel}
                {index + 1}
              </span>
              <div
                className="h-2 overflow-hidden rounded-full bg-gray-200/80"
                role="img"
                aria-label={`${zoneLabel}${index + 1}: ${formatDecimal(percent, 1, locale)} %`}
              >
                <div
                  className={`h-full rounded-full ${barClass}`}
                  style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
                />
              </div>
              <span className="text-right text-xs whitespace-nowrap text-gray-600 tabular-nums">
                {seconds > 0 ? formatZoneTime(seconds) : EMPTY} ·{" "}
                {formatDecimal(percent, 1, locale)} %
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function IntervalsSkyline({
  intervals,
  labels,
}: {
  intervals: unknown[];
  labels: ResolvedActivityLabels;
}) {
  const rows = intervals.map((item) => {
    const record = isIntervalRecord(item) ? item : {};
    return {
      duration: intervalNumber(record, ["moving_time", "elapsed_time"]),
      intensity: intervalNumber(record, ["intensity"]),
    };
  });
  const useIntensity = rows.some(
    (row) => row.intensity !== null && row.intensity > 0,
  );
  const values = rows.map((row) => {
    const value = useIntensity ? row.intensity : row.duration;
    return value !== null && value > 0 ? value : 0;
  });
  const max = values.reduce<number>((maxValue, value) => Math.max(maxValue, value), 0);
  if (max <= 0) return null;

  return (
    <div>
      <h5 className="mb-2 text-xs font-semibold tracking-wide text-gray-700 uppercase">
        {labels.intervalsSkyline}
      </h5>
      <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
        {rows.map((row, index) => {
          const value = values[index] ?? 0;
          const percent = (value / max) * 100;
          const caption = useIntensity
            ? row.intensity !== null
              ? `${formatDecimal(row.intensity, 0, labels.locale)} %`
              : EMPTY
            : formatDuration(row.duration);
          return (
            <div
              key={`skyline-${index}`}
              className="grid grid-cols-[3rem_1fr_6rem] items-center gap-2"
            >
              <span className="text-xs font-medium text-gray-600 tabular-nums">
                #{index + 1}
              </span>
              <div
                className="h-2 overflow-hidden rounded-full bg-gray-200/80"
                aria-hidden="true"
              >
                <div
                  className="h-full rounded-full bg-indigo-500"
                  style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
                />
              </div>
              <span className="text-right text-xs whitespace-nowrap text-gray-600 tabular-nums">
                {caption}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ActivityIntervalsSection({
  state,
  labels,
  activityId,
  units = METRIC_UNITS,
}: {
  state: ActivityIntervalsLoadState | undefined;
  labels: ResolvedActivityLabels;
  activityId?: string;
  units?: IntervalsUnits;
}) {
  const intervals = useMemo<unknown[]>(
    () => (state?.status === "ok" ? state.intervals : NO_INTERVALS),
    [state],
  );
  const rows = useMemo(() => intervals.map(parseIntervalRow), [intervals]);
  // Selección local por índice; por defecto todos seleccionados y, al
  // cambiar los intervalos, se resetea a todos (ajuste de estado durante
  // el render, patrón recomendado por React frente a un efecto).
  const [selectedIndices, setSelectedIndices] = useState<ReadonlySet<number>>(
    () => new Set(rows.map((_, index) => index)),
  );
  const [prevRows, setPrevRows] = useState(rows);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  if (prevRows !== rows) {
    setPrevRows(rows);
    setSelectedIndices(new Set(rows.map((_, index) => index)));
  }

  const selectedRows = rows.filter((_, index) => selectedIndices.has(index));
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;
  const someSelected = selectedRows.length > 0 && !allSelected;

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected;
  }, [someSelected]);

  function toggleRow(index: number, checked: boolean) {
    setSelectedIndices((current) => {
      const next = new Set(current);
      if (checked) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  function toggleAll(checked: boolean) {
    setSelectedIndices(
      checked ? new Set(rows.map((_, index) => index)) : new Set<number>(),
    );
  }

  function handleExportCsv() {
    if (selectedRows.length === 0) return;
    const header = [
      "type",
      "duration_seconds",
      "distance_m",
      "average_cadence",
      "average_heartrate",
      "average_watts",
      "intensity",
      "zone",
    ];
    const lines = rows
      .map((row, index) => ({ row, index }))
      .filter(({ index }) => selectedIndices.has(index))
      .map(({ row }) =>
        [
          escapeCsvValue(row.typeLabel),
          escapeCsvValue(row.durationSeconds),
          escapeCsvValue(row.distanceMeters),
          escapeCsvValue(row.cadence),
          escapeCsvValue(row.averageHr),
          escapeCsvValue(row.averagePower),
          escapeCsvValue(row.intensity),
          escapeCsvValue(row.zone),
        ].join(","),
      );
    const csv = [header.join(","), ...lines].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const fileId = activityId?.trim()
      ? activityId.trim().replace(/[\\/]+/g, "-")
      : "activity";
    link.href = url;
    link.download = `intervals-${fileId}.csv`;
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
      URL.revokeObjectURL(url);
    }
  }

  // Resumen sobre seleccionados: FC y potencia ponderadas por duración
  // (ver durationWeightedMean); el resto, media simple. Sin seleccionados
  // las filas de resumen muestran "—".
  const averageDuration = meanOf(selectedRows.map((row) => row.durationSeconds));
  const averageDistance = meanOf(selectedRows.map((row) => row.distanceMeters));
  const averageCadence = meanOf(selectedRows.map((row) => row.cadence));
  const averageHr = durationWeightedMean(selectedRows, (row) => row.averageHr);
  const averagePower = durationWeightedMean(selectedRows, (row) => row.averagePower);
  const averageIntensity = meanOf(selectedRows.map((row) => row.intensity));
  const totalDuration = sumOf(selectedRows.map((row) => row.durationSeconds));
  const totalDistance = sumOf(selectedRows.map((row) => row.distanceMeters));
  const distanceHeader = units.distance === "mi" ? labels.distanceMi : labels.distanceKm;
  const checkboxClassName =
    "size-4 accent-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:outline-none";

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold tracking-wide text-gray-700 uppercase">
          {labels.intervalsTable}
        </h4>
        {state?.status === "ok" && rows.length > 0 ? (
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={selectedRows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:border-blue-300 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-gray-200 disabled:hover:text-gray-700"
          >
            <Download aria-hidden="true" className="size-3.5" />
            {labels.exportCsv}
          </button>
        ) : null}
      </div>

      {state === undefined || state.status === "loading" ? (
        <p className="text-sm text-gray-500">{labels.intervalsLoading}</p>
      ) : null}

      {state?.status === "error" ? (
        <p className="text-sm text-gray-500">{labels.intervalsError}</p>
      ) : null}

      {state?.status === "ok" && state.intervals.length === 0 ? (
        <p className="text-sm text-gray-500">{labels.intervalsEmpty}</p>
      ) : null}

      {state?.status === "ok" && state.intervals.length > 0 ? (
        <div className="space-y-4">
          <IntervalsSkyline intervals={state.intervals} labels={labels} />

          <div className="max-h-80 overflow-auto rounded-xl border border-gray-200/70 bg-white">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-gray-200/80 text-left text-xs tracking-wide text-gray-500 uppercase">
                  <th scope="col" className="px-3 py-2 font-semibold">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allSelected}
                      onChange={(event) => toggleAll(event.target.checked)}
                      aria-label={labels.selectAll}
                      className={checkboxClassName}
                    />
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    {labels.type}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {labels.duration}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {distanceHeader}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {labels.cadence}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {labels.averageHr}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {labels.averagePower}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {labels.intensity}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    {labels.zone}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr
                    key={`interval-${index}`}
                    className="border-b border-gray-100 last:border-b-0"
                  >
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selectedIndices.has(index)}
                        onChange={(event) => toggleRow(index, event.target.checked)}
                        aria-label={`${labels.selectInterval} ${index + 1}`}
                        className={checkboxClassName}
                      />
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-gray-700">
                      {row.typeLabel ?? EMPTY}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
                      {formatDuration(row.durationSeconds)}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
                      {formatDistanceValue(row.distanceMeters, units, labels.locale)}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
                      {formatInt(row.cadence, labels.locale)}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
                      {formatInt(row.averageHr, labels.locale)}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
                      {formatInt(row.averagePower, labels.locale)}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
                      {row.intensity !== null
                        ? `${formatDecimal(row.intensity, 0, labels.locale)} %`
                        : EMPTY}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700 tabular-nums">
                      {formatInt(row.zone, labels.locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-gray-200/80 bg-slate-50 font-medium text-gray-700">
                  <td className="px-3 py-2" aria-hidden="true" />
                  <th scope="row" className="px-3 py-2 text-left font-medium whitespace-nowrap">
                    {labels.averageRow}
                  </th>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {formatDuration(averageDuration)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {formatDistanceValue(averageDistance, units, labels.locale)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {formatInt(averageCadence, labels.locale)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {formatInt(averageHr, labels.locale)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {formatInt(averagePower, labels.locale)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {averageIntensity !== null
                      ? `${formatDecimal(averageIntensity, 0, labels.locale)} %`
                      : EMPTY}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {EMPTY}
                  </td>
                </tr>
                <tr className="bg-slate-50 font-medium text-gray-700">
                  <td className="px-3 py-2" aria-hidden="true" />
                  <th scope="row" className="px-3 py-2 text-left font-medium whitespace-nowrap">
                    {labels.totalRow}
                  </th>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {formatDuration(totalDuration)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {formatDistanceValue(totalDistance, units, labels.locale)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {EMPTY}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {EMPTY}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {EMPTY}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {EMPTY}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {EMPTY}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ActivityDetail({
  activity,
  labels,
  units,
  intervalsState,
  analysisLabels,
}: {
  activity: IntervalsActivity;
  labels: ResolvedActivityLabels;
  units: IntervalsUnits;
  intervalsState?: ActivityIntervalsLoadState;
  analysisLabels?: Partial<IntervalsActivityAnalysisLabels>;
}) {
  const summary = formatIntervalSummary(activity.interval_summary);
  const hasZones =
    hasPositiveValues(activity.icu_hr_zones) ||
    hasPositiveValues(activity.icu_power_zones) ||
    hasPositiveValues(activity.pace_zone_times);
  const kpis = [
    {
      label: labels.variabilityIndex,
      value: formatDecimal(activity.icu_variability_index, 2, labels.locale),
    },
    {
      label: labels.efficiencyFactor,
      value: formatDecimal(activity.icu_efficiency_factor, 2, labels.locale),
    },
    { label: labels.decoupling, value: formatDecimal(getDecoupling(activity), 2, labels.locale) },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h4 className="mb-1 text-xs font-semibold tracking-wide text-gray-700 uppercase">
          {labels.description}
        </h4>
        <p className="text-sm whitespace-pre-line text-gray-700">
          {activity.description?.trim() ? activity.description : EMPTY}
        </p>
      </div>

      {hasZones ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <ZoneBars
            title={labels.hrZones}
            values={activity.icu_hr_zones}
            zoneLabel={labels.zone}
            locale={labels.locale}
          />
          <ZoneBars
            title={labels.powerZones}
            values={activity.icu_power_zones}
            zoneLabel={labels.zone}
            locale={labels.locale}
          />
          <ZoneBars
            title={labels.paceZones}
            values={activity.pace_zone_times}
            zoneLabel={labels.zone}
            locale={labels.locale}
          />
        </div>
      ) : null}

      {summary ? (
        <div>
          <h4 className="mb-1 text-xs font-semibold tracking-wide text-gray-700 uppercase">
            {labels.intervalSummary}
          </h4>
          <p className="text-sm whitespace-pre-line text-gray-700">{summary}</p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-gray-200/70 bg-white px-3 py-2"
          >
            <p className="text-xs font-medium tracking-wide text-gray-500 uppercase">
              {kpi.label}
            </p>
            <p className="mt-0.5 text-base font-semibold text-gray-900 tabular-nums">
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      <ActivityIntervalsSection
        state={intervalsState}
        labels={labels}
        activityId={activity.id}
        units={units}
      />

      <IntervalsActivityAnalysis
        activityId={activity.id}
        intervals={
          intervalsState?.status === "ok" ? intervalsState.intervals : undefined
        }
        labels={analysisLabels}
        units={units}
      />
    </div>
  );
}

export function IntervalsActivities({
  activities,
  labels,
  units = METRIC_UNITS,
  analysisLabels,
}: IntervalsActivitiesProps) {
  const [search, setSearch] = useState("");
  const [selectedType, setSelectedType] = useState(ALL_TYPES);
  // Pagination (T2) trabaja en base 0: página inicial = 0.
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());
  // Intervals por actividad (T40): carga perezosa al expandir, caché en
  // memoria solo de éxitos; los errores no se cachean (reintenta al reabrir).
  const [intervalsByActivity, setIntervalsByActivity] = useState<
    Readonly<Record<string, ActivityIntervalsLoadState>>
  >({});
  const intervalsCacheRef = useRef(
    new Map<string, { intervals: unknown[]; groups: unknown[] }>(),
  );
  const intervalsInFlightRef = useRef(new Map<string, AbortController>());
  const searchId = useId();
  const typeId = useId();

  useEffect(() => {
    const inFlight = intervalsInFlightRef.current;
    return () => {
      inFlight.forEach((controller) => controller.abort());
      inFlight.clear();
    };
  }, []);

  const locale = labels?.locale ?? "es-ES";

  const t: ResolvedActivityLabels = {
    trainings: labels?.trainings ?? "Entrenamientos",
    viewDetails: labels?.viewDetails ?? "Ver detalle",
    noResults: labels?.noResults ?? labels?.noActivities ?? "Sin resultados",
    hideDetails: labels?.hideDetails ?? "Ocultar detalle",
    searchActivities:
      labels?.searchActivities ?? labels?.searchTrainings ?? "Buscar por nombre",
    activityType: labels?.activityType ?? "Tipo de actividad",
    allTypes: labels?.allTypes ?? "Todos",
    date: labels?.date ?? "Fecha",
    name: labels?.name ?? "Nombre",
    type: labels?.type ?? "Tipo",
    duration: labels?.duration ?? "Duración",
    distanceKm: labels?.distanceKm ?? "Distancia (km)",
    distanceMi: labels?.distanceMi ?? "Distancia (mi)",
    averageHr: labels?.averageHr ?? "FC media (lpm)",
    averagePower: labels?.averagePower ?? "Potencia media (W)",
    trainingLoad: labels?.trainingLoad ?? "Carga de entrenamiento",
    intensity: labels?.intensity ?? "Intensidad (%)",
    calories: labels?.calories ?? "Calorías (kcal)",
    detail: labels?.detail ?? "Detalle",
    description: labels?.description ?? "Descripción",
    hrZones: labels?.hrZones ?? "Zonas de FC",
    powerZones: labels?.powerZones ?? "Zonas de potencia",
    paceZones: labels?.paceZones ?? "Zonas de ritmo",
    intervalSummary: labels?.intervalSummary ?? "Resumen de intervalos",
    variabilityIndex: labels?.variabilityIndex ?? "Índice de variabilidad (VI)",
    efficiencyFactor: labels?.efficiencyFactor ?? "Factor de eficiencia (EF)",
    decoupling: labels?.decoupling ?? "Decoupling (%)",
    zone: labels?.zone ?? "Z",
    intervalsTable: labels?.intervalsTable ?? "Tabla de intervalos",
    intervalsLoading: labels?.intervalsLoading ?? "Cargando intervalos…",
    intervalsEmpty: labels?.intervalsEmpty ?? "Sin intervalos para esta actividad",
    intervalsError:
      labels?.intervalsError ?? "No se pudieron cargar los intervalos de esta actividad",
    intervalsSkyline: labels?.intervalsSkyline ?? "Skyline de intervalos",
    selectAll: labels?.selectAll ?? "Seleccionar todos",
    selectInterval: labels?.selectInterval ?? "Seleccionar intervalo",
    exportCsv: labels?.exportCsv ?? "Exportar CSV",
    averageRow: labels?.averageRow ?? "Media",
    totalRow: labels?.totalRow ?? "Total",
    cadence: labels?.cadence ?? "Cadencia (rpm)",
    locale,
  };

  // En imperial manda `distanceMi` aunque el llamante traiga
  // `distanceKm`: ese texto promete km y la columna pasa a millas.
  const distanceHeader = units.distance === "mi" ? t.distanceMi : t.distanceKm;

  // Solo se reenvían las claves realmente aportadas: Pagination (T2) ya
  // define sus defaults en español y un `undefined` explícito los taparía.
  const paginationLabels: Partial<PaginationLabels> = {};
  if (labels?.previous) paginationLabels.previous = labels.previous;
  if (labels?.next) paginationLabels.next = labels.next;
  if (labels?.first) paginationLabels.first = labels.first;
  if (labels?.last) paginationLabels.last = labels.last;
  if (labels?.page) paginationLabels.page = labels.page;
  if (labels?.of) paginationLabels.of = labels.of;
  if (labels?.showing) paginationLabels.showing = labels.showing;
  if (labels?.pageSize) paginationLabels.pageSize = labels.pageSize;

  const sorted = useMemo(
    () =>
      [...activities].sort((a, b) => {
        const diff = startTimestamp(b) - startTimestamp(a);
        return diff !== 0 ? diff : a.id.localeCompare(b.id, locale);
      }),
    [activities, locale],
  );

  const activityTypes = useMemo(() => {
    const types = new Set<string>();
    for (const activity of activities) {
      if (activity.type?.trim()) types.add(activity.type.trim());
    }
    return [...types].sort((a, b) => a.localeCompare(b, locale));
  }, [activities, locale]);

  const filtered = useMemo(() => {
    const query = normalizeText(search);
    return sorted.filter((activity) => {
      if (selectedType !== ALL_TYPES && activity.type !== selectedType) return false;
      if (query && !normalizeText(activity.name ?? "").includes(query)) return false;
      return true;
    });
  }, [sorted, search, selectedType]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.max(0, Math.min(pageIndex, totalPages - 1));
  const pageItems = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  function handleSearchChange(value: string) {
    setSearch(value);
    setPageIndex(0);
  }

  function handleTypeChange(value: string) {
    setSelectedType(value);
    setPageIndex(0);
  }

  function handlePageSizeChange(value: number) {
    setPageSize(value);
    setPageIndex(0);
  }

  function loadActivityIntervals(activityId: string) {
    if (intervalsCacheRef.current.has(activityId)) return;
    if (intervalsInFlightRef.current.has(activityId)) return;

    const controller = new AbortController();
    intervalsInFlightRef.current.set(activityId, controller);
    setIntervalsByActivity((current) =>
      current[activityId]?.status === "ok"
        ? current
        : { ...current, [activityId]: { status: "loading" } },
    );

    void (async () => {
      try {
        const raw = await apiRequest<unknown>(
          `/api/intervals/activity-intervals?id=${encodeURIComponent(activityId)}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        const intervals =
          isIntervalRecord(raw) && Array.isArray(raw.intervals)
            ? raw.intervals
            : [];
        const groups =
          isIntervalRecord(raw) && Array.isArray(raw.groups) ? raw.groups : [];
        intervalsCacheRef.current.set(activityId, { intervals, groups });
        setIntervalsByActivity((current) => ({
          ...current,
          [activityId]: { status: "ok", intervals, groups },
        }));
      } catch (error) {
        if (
          controller.signal.aborted ||
          (error instanceof Error && error.name === "AbortError")
        ) {
          return;
        }
        // Error silencioso: texto en el detalle, sin romper la vista.
        setIntervalsByActivity((current) => ({
          ...current,
          [activityId]: { status: "error" },
        }));
      } finally {
        if (intervalsInFlightRef.current.get(activityId) === controller) {
          intervalsInFlightRef.current.delete(activityId);
        }
      }
    })();
  }

  function toggleExpanded(id: string) {
    const willExpand = !expandedIds.has(id);
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (willExpand) {
      loadActivityIntervals(id);
      // La fila de detalle es in-flow tras su fila dentro del contenedor
      // `overflow-x-auto`: al montarse empuja el contenido siguiente y el
      // scroll del contenedor/página hace que parezca crecer hacia arriba,
      // quedando el detalle fuera de pantalla. Tras el commit (doble rAF),
      // se desplaza lo mínimo para que el detalle se despliegue hacia
      // abajo y quede visible, sin mover el foco del botón.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          document
            .getElementById(activityDetailId(id))
            ?.scrollIntoView({ block: "nearest" });
        });
      });
    } else {
      // Al cerrar, la petición en vuelo queda obsoleta: se aborta y su
      // resultado se descarta (la caché solo guarda éxitos completos).
      intervalsInFlightRef.current.get(id)?.abort();
      intervalsInFlightRef.current.delete(id);
    }
  }

  const columnCount = 12;

  return (
    <section
      aria-label={t.trainings}
      className="space-y-4 rounded-2xl border border-gray-200/50 bg-white/90 p-4 backdrop-blur-xl sm:rounded-3xl sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-gray-900 sm:text-lg">{t.trainings}</h2>
        <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 tabular-nums">
          {formatInt(activities.length, t.locale)}
        </span>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <label htmlFor={searchId} className="sr-only">
            {t.searchActivities}
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-gray-400"
          />
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(event) => handleSearchChange(event.target.value)}
            placeholder={`${t.searchActivities}…`}
            className="w-full rounded-xl border border-gray-200 bg-white py-2 pr-3 pl-9 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 focus:outline-none"
          />
        </div>
        <div className="sm:w-56">
          <label htmlFor={typeId} className="sr-only">
            {t.activityType}
          </label>
          <select
            id={typeId}
            value={selectedType}
            onChange={(event) => handleTypeChange(event.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 focus:outline-none"
          >
            <option value={ALL_TYPES}>{t.allTypes}</option>
            {activityTypes.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1020px] text-sm">
          <thead>
            <tr className="border-b border-gray-200/80 text-left text-xs tracking-wide text-gray-500 uppercase">
              <th scope="col" aria-label={t.activityType} className="px-2 py-2 font-semibold">
                <span className="sr-only">{t.activityType}</span>
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                {t.date}
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                {t.name}
              </th>
              <th scope="col" className="px-2 py-2 font-semibold">
                {t.type}
              </th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">
                {t.duration}
              </th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">
                {distanceHeader}
              </th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">
                {t.averageHr}
              </th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">
                {t.averagePower}
              </th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">
                {t.trainingLoad}
              </th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">
                {t.intensity}
              </th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">
                {t.calories}
              </th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">
                {t.detail}
              </th>
            </tr>
          </thead>
          <tbody>
            {pageItems.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="px-2 py-10 text-center text-gray-500">
                  {t.noResults}
                </td>
              </tr>
            ) : (
              pageItems.map((activity) => {
                const expanded = expandedIds.has(activity.id);
                const detailId = activityDetailId(activity.id);
                const effectiveType =
                  activity.type?.trim() || activity.sub_type?.trim() || undefined;
                const displayType = effectiveType ?? EMPTY;
                const showSubType =
                  activity.type?.trim() &&
                  activity.sub_type?.trim() &&
                  activity.sub_type.trim() !== activity.type.trim();
                return (
                  <Fragment key={activity.id}>
                    <tr className="border-b border-gray-100 align-top hover:bg-slate-50/70">
                      <td className="px-2 py-3 text-gray-500">
                        <ActivityTypeIcon type={effectiveType} className="size-5" />
                      </td>
                      <td className="px-2 py-3 whitespace-nowrap text-gray-700 tabular-nums">
                        {formatDate(activity.start_date_local ?? activity.start_date, t.locale)}
                      </td>
                      <td className="px-2 py-3 font-medium text-gray-900">
                        {activity.name?.trim() ? activity.name : EMPTY}
                      </td>
                      <td className="px-2 py-3 whitespace-nowrap text-gray-700">
                        {displayType}
                        {showSubType ? (
                          <span className="block text-xs text-gray-400">{activity.sub_type}</span>
                        ) : null}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-gray-700 tabular-nums">
                        {formatDuration(activity.moving_time)}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-gray-700 tabular-nums">
                        {formatDistanceValue(activity.distance, units, t.locale)}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-gray-700 tabular-nums">
                        {formatInt(activity.average_heartrate, t.locale)}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-gray-700 tabular-nums">
                        {formatInt(activity.icu_average_watts ?? activity.average_watts, t.locale)}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-gray-700 tabular-nums">
                        {formatDecimal(activity.icu_training_load, 1, t.locale)}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-gray-700 tabular-nums">
                        {isFiniteNumber(activity.icu_intensity)
                          ? `${formatDecimal(activity.icu_intensity, 1, t.locale)} %`
                          : EMPTY}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-gray-700 tabular-nums">
                        {formatInt(activity.calories, t.locale)}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={detailId}
                          onClick={() => toggleExpanded(activity.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:border-blue-300 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:outline-none"
                        >
                          {expanded ? t.hideDetails : t.viewDetails}
                          <ChevronDown
                            aria-hidden="true"
                            className={`size-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
                          />
                        </button>
                      </td>
                    </tr>
                    {expanded ? (
                      <tr>
                        <td colSpan={columnCount} className="bg-slate-50/70 px-3 py-4 sm:px-4">
                          <div id={detailId}>
                            <ActivityDetail
                              activity={activity}
                              labels={t}
                              units={units}
                              analysisLabels={analysisLabels}
                              intervalsState={intervalsByActivity[activity.id]}
                            />
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        page={currentPage}
        pageSize={pageSize}
        totalItems={filtered.length}
        onPageChange={setPageIndex}
        onPageSizeChange={handlePageSizeChange}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
        labels={paginationLabels}
      />
    </section>
  );
}

export default IntervalsActivities;
