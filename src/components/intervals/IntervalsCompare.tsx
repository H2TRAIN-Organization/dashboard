'use client'

import { useId, useState } from 'react'
import {
  Activity,
  ArrowLeftRight,
  Flame,
  HeartPulse,
  Minus,
  Mountain,
  Route,
  Timer,
  TrendingDown,
  TrendingUp,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import ChartCard from '@/components/analytics/ChartCard'
import {
  CHART_GRID_DASH,
  CHART_GRID_STROKE,
  CHART_TICK_STYLE,
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  seriesColor,
  yAxisLabel,
} from '@/components/analytics/chart-theme'
import type { IntervalsActivity, IntervalsWellnessDay } from '@/lib/intervals/types'
import { METRIC_UNITS, metersToKmOrMi } from '@/lib/intervals/units'
import type { IntervalsUnits } from '@/lib/intervals/units'

const PERIOD_OPTIONS = [30, 90] as const
type PeriodDays = (typeof PERIOD_OPTIONS)[number]
const DEFAULT_PERIOD: PeriodDays = 30
const DAY_MS = 86_400_000
const MISSING = '—'

/**
 * Etiquetas propias de la sub-pestaña "Compare" de Totales. El llamante
 * puede aportar cualquier subconjunto (`Partial<...>`); el resto cae a
 * los defaults en español de este componente.
 */
export interface IntervalsCompareLabels {
  locale: string
  title: string
  periodSelector: string
  period30: string
  period90: string
  periodCustom: string
  customPeriod: string
  periodAStart: string
  periodAEnd: string
  periodBStart: string
  periodBEnd: string
  invalidRange: string
  currentPeriod: string
  previousPeriod: string
  periodA: string
  periodB: string
  vsLabel: string
  delta: string
  activities: string
  distance: string
  movingTime: string
  trainingLoad: string
  elevation: string
  calories: string
  distanceKm: string
  distanceMi: string
  elevationUnit: string
  caloriesUnit: string
  cumulativeLoadTitle: string
  accumulatedLoad: string
  /** Plantilla del tick/tooltip del eje X, con `{day}` (1..N). */
  dayLabel: string
  noActivities: string
  noData: string
  wellnessTitle: string
  restingHR: string
  restingHRUnit: string
  hrv: string
  hrvUnit: string
}

export interface IntervalsCompareProps {
  activities: IntervalsActivity[]
  wellnessDays: IntervalsWellnessDay[]
  units?: IntervalsUnits
  labels?: Partial<IntervalsCompareLabels>
}

interface PeriodRange {
  startId: string
  endId: string
}

interface PeriodTotals {
  count: number
  distanceMeters: number
  movingSeconds: number
  trainingLoad: number
  elevationMeters: number
  calories: number
}

interface CumulativePoint {
  dayLabel: string
  periodA: number | null
  periodB: number | null
}

interface MetricRow {
  key: string
  icon: LucideIcon
  iconGradient: string
  title: string
  valueA: string
  valueB: string
  delta: number
  deltaFormatted: string
  percentFormatted: string
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** `YYYY-MM-DD` de una fecha UTC (para ids de día). */
function toDayId(date: Date): string {
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

/**
 * Extrae el id de día `YYYY-MM-DD` de una fecha-hora o id de la API, o
 * `null` si no empieza por una fecha válida (p. ej. `2026-13-40`).
 */
function parseDayId(value: string | null | undefined): string | null {
  if (!value?.trim()) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim())
  if (match === null) return null
  const [, year, month, day] = match
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    return null
  }
  return `${year}-${month}-${day}`
}

function addDaysToId(id: string, days: number): string {
  const parsed = parseDayId(id)
  if (parsed === null) return id
  const [year, month, day] = parsed.split('-').map(Number)
  const date = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1))
  return toDayId(new Date(date.getTime() + days * DAY_MS))
}

/** `YYYY-MM-DD` → `dd/mm/yyyy` (formato fijo de las etiquetas de rango). */
function formatDayId(id: string): string {
  const parts = id.split('-')
  if (parts.length !== 3) return id
  return `${parts[2]}/${parts[1]}/${parts[0]}`
}

function formatRange(range: PeriodRange): string {
  return `${formatDayId(range.startId)} – ${formatDayId(range.endId)}`
}

function isWithinRange(dayId: string, range: PeriodRange): boolean {
  return dayId >= range.startId && dayId <= range.endId
}

/** Nº de días inclusivo de un rango (`fin - inicio + 1`). */
function rangeLength(range: PeriodRange): number {
  const start = parseDayId(range.startId)
  const end = parseDayId(range.endId)
  if (start === null || end === null) return 0
  const [startYear, startMonth, startDay] = start.split('-').map(Number)
  const [endYear, endMonth, endDay] = end.split('-').map(Number)
  const startMs = Date.UTC(startYear ?? 1970, (startMonth ?? 1) - 1, startDay ?? 1)
  const endMs = Date.UTC(endYear ?? 1970, (endMonth ?? 1) - 1, endDay ?? 1)
  return Math.floor((endMs - startMs) / DAY_MS) + 1
}

function isInvertedRange(startRaw: string, endRaw: string): boolean {
  const start = parseDayId(startRaw)
  const end = parseDayId(endRaw)
  return start !== null && end !== null && start > end
}

/**
 * Normalización de rangos personalizados: si falta o no valida alguna
 * fecha se usa el rango por defecto de 30 días de ese periodo; si
 * inicio > fin se muestra el aviso y se intercambian inicio/fin para
 * no romper el cálculo (los rangos pueden solaparse o diferir en
 * longitud entre A y B).
 */
function resolveCustomRange(
  startRaw: string,
  endRaw: string,
  fallback: PeriodRange | null,
): PeriodRange | null {
  const start = parseDayId(startRaw)
  const end = parseDayId(endRaw)
  if (start === null || end === null) return fallback
  return start <= end ? { startId: start, endId: end } : { startId: end, endId: start }
}

function activityDayId(activity: IntervalsActivity): string | null {
  return parseDayId(activity.start_date_local) ?? parseDayId(activity.start_date)
}

/**
 * Desnivel positivo en metros. `IntervalsActivity` no declara
 * `total_elevation_gain` (vive en el índice abierto de la API), así que
 * se lee como `unknown` y se valida; `elevation_gain` es el fallback.
 */
function elevationOf(activity: IntervalsActivity): number | null {
  return (
    finiteNumber(activity.total_elevation_gain) ??
    finiteNumber(activity.elevation_gain)
  )
}

function sumActivities(list: IntervalsActivity[]): PeriodTotals {
  const totals: PeriodTotals = {
    count: 0,
    distanceMeters: 0,
    movingSeconds: 0,
    trainingLoad: 0,
    elevationMeters: 0,
    calories: 0,
  }
  for (const activity of list) {
    totals.count += 1
    totals.distanceMeters += finiteNumber(activity.distance) ?? 0
    totals.movingSeconds += finiteNumber(activity.moving_time) ?? 0
    totals.trainingLoad += finiteNumber(activity.icu_training_load) ?? 0
    totals.elevationMeters += elevationOf(activity) ?? 0
    totals.calories += finiteNumber(activity.calories) ?? 0
  }
  return totals
}

function dailyTrainingLoads(list: IntervalsActivity[]): Map<string, number> {
  const byDay = new Map<string, number>()
  for (const activity of list) {
    const dayId = activityDayId(activity)
    if (dayId === null) continue
    byDay.set(dayId, (byDay.get(dayId) ?? 0) + (finiteNumber(activity.icu_training_load) ?? 0))
  }
  return byDay
}

function meanOf(values: Array<number | null>): number | null {
  const finite = values.filter((value): value is number => value !== null && Number.isFinite(value))
  if (finite.length === 0) return null
  return finite.reduce((sum, value) => sum + value, 0) / finite.length
}

function hrvOf(day: IntervalsWellnessDay): number | null {
  return finiteNumber(day.hrv) ?? finiteNumber(day.hrvSDNN)
}

function formatNumber(
  value: number | null | undefined,
  fractionDigits: number,
  locale: string,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING
  return value.toLocaleString(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })
}

/** Segundos totales → `h:mm` (p. ej. 4500 → "1:15"); signo incluido. */
function formatMovingTime(totalSeconds: number): string {
  const sign = totalSeconds < 0 ? '-' : ''
  const totalMinutes = Math.round(Math.abs(totalSeconds) / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${sign}${hours}:${String(minutes).padStart(2, '0')}`
}

/** Formatea un delta con `+` explícito cuando es positivo. */
function formatSignedDelta(value: number, format: (value: number) => string): string {
  return value > 0 ? `+${format(value)}` : format(value)
}

/** Variación % de A frente a B; `null` si B es 0 (sin base de cálculo). */
function deltaPercent(valueA: number, valueB: number): number | null {
  if (valueB === 0) return null
  return ((valueA - valueB) / Math.abs(valueB)) * 100
}

function formatPercent(percent: number | null, locale: string): string {
  if (percent === null) return MISSING
  const formatted = formatNumber(percent, 1, locale)
  return `${percent > 0 ? '+' : ''}${formatted} %`
}

/**
 * Sub-pestaña "Compare" de Totales: compara el periodo actual (A, los
 * últimos N días hasta la fecha con datos más reciente) con el periodo
 * inmediatamente anterior (B, los N días previos), con N = 30 o 90, o
 * dos rangos personalizados elegidos por el usuario (A y B, de cualquier
 * longitud u orden entre sí).
 *
 * Muestra las tarjetas de totales por métrica (valor A, valor B, delta
 * absoluto y %: delta positivo en verde, negativo en rojo, 0 neutro),
 * la carga acumulada día a día de ambos periodos superpuesta y, si hay
 * datos wellness, la FC de reposo y la HRV medias de cada periodo.
 * Sin actividades en ninguno de los dos periodos, la gráfica muestra
 * un estado vacío amable (los selectores se mantienen siempre).
 */
export function IntervalsCompare({
  activities,
  wellnessDays,
  units = METRIC_UNITS,
  labels,
}: IntervalsCompareProps) {
  const locale = labels?.locale ?? 'es-ES'
  const inputIdBase = useId().replace(/:/g, '')

  const t = {
    title: labels?.title ?? 'Comparar periodos',
    periodSelector: labels?.periodSelector ?? 'Selector de periodo',
    period30: labels?.period30 ?? '30 días',
    period90: labels?.period90 ?? '90 días',
    periodCustom: labels?.periodCustom ?? 'Personalizado',
    customPeriod: labels?.customPeriod ?? 'Periodo personalizado',
    periodAStart: labels?.periodAStart ?? 'Inicio A',
    periodAEnd: labels?.periodAEnd ?? 'Fin A',
    periodBStart: labels?.periodBStart ?? 'Inicio B',
    periodBEnd: labels?.periodBEnd ?? 'Fin B',
    invalidRange:
      labels?.invalidRange ?? 'La fecha de inicio debe ser anterior o igual a la de fin.',
    currentPeriod: labels?.currentPeriod ?? 'Periodo actual',
    previousPeriod: labels?.previousPeriod ?? 'Periodo anterior',
    periodA: labels?.periodA ?? 'A',
    periodB: labels?.periodB ?? 'B',
    vsLabel: labels?.vsLabel ?? 'A vs B',
    delta: labels?.delta ?? 'Delta',
    activities: labels?.activities ?? 'Actividades',
    distance: labels?.distance ?? 'Distancia',
    movingTime: labels?.movingTime ?? 'Tiempo en movimiento',
    trainingLoad: labels?.trainingLoad ?? 'Carga de entrenamiento',
    elevation: labels?.elevation ?? 'Desnivel positivo',
    calories: labels?.calories ?? 'Calorías',
    distanceKm: labels?.distanceKm ?? 'km',
    distanceMi: labels?.distanceMi ?? 'mi',
    elevationUnit: labels?.elevationUnit ?? 'm',
    caloriesUnit: labels?.caloriesUnit ?? 'kcal',
    cumulativeLoadTitle: labels?.cumulativeLoadTitle ?? 'Carga acumulada por periodo',
    accumulatedLoad: labels?.accumulatedLoad ?? 'Carga acumulada',
    dayLabel: labels?.dayLabel ?? 'Día {day}',
    noActivities: labels?.noActivities ?? 'No hay actividades en ninguno de los dos periodos.',
    noData: labels?.noData ?? 'No hay datos para comparar todavía.',
    wellnessTitle: labels?.wellnessTitle ?? 'Wellness por periodo',
    restingHR: labels?.restingHR ?? 'FC reposo media',
    restingHRUnit: labels?.restingHRUnit ?? 'lpm',
    hrv: labels?.hrv ?? 'HRV media',
    hrvUnit: labels?.hrvUnit ?? 'ms',
  }

  // "Hoy" determinista: fecha más reciente con datos entre las
  // actividades (fecha local, con fallback a la UTC) y el wellness.
  let todayId: string | null = null
  for (const activity of activities) {
    const dayId = activityDayId(activity)
    if (dayId !== null && (todayId === null || dayId > todayId)) todayId = dayId
  }
  for (const day of wellnessDays) {
    const dayId = parseDayId(day.id)
    if (dayId !== null && (todayId === null || dayId > todayId)) todayId = dayId
  }

  // Rangos por defecto de 30 días: fallback de los personalizados y
  // valores iniciales de los inputs al entrar en modo personalizado.
  const fallbackRangeA30: PeriodRange | null =
    todayId !== null
      ? { startId: addDaysToId(todayId, -(DEFAULT_PERIOD - 1)), endId: todayId }
      : null
  const fallbackRangeB30: PeriodRange | null =
    fallbackRangeA30 !== null
      ? {
          startId: addDaysToId(fallbackRangeA30.startId, -DEFAULT_PERIOD),
          endId: addDaysToId(fallbackRangeA30.startId, -1),
        }
      : null

  const [periodSelection, setPeriodSelection] = useState<PeriodDays | 'custom'>(DEFAULT_PERIOD)
  const [customAStart, setCustomAStart] = useState<string>(() => fallbackRangeA30?.startId ?? '')
  const [customAEnd, setCustomAEnd] = useState<string>(() => fallbackRangeA30?.endId ?? '')
  const [customBStart, setCustomBStart] = useState<string>(() => fallbackRangeB30?.startId ?? '')
  const [customBEnd, setCustomBEnd] = useState<string>(() => fallbackRangeB30?.endId ?? '')

  const isCustom = periodSelection === 'custom'
  const presetDays: PeriodDays = isCustom ? DEFAULT_PERIOD : periodSelection

  // Presets: A = [hoy − N + 1, hoy]; B = los N días inmediatamente
  // anteriores a A. Personalizado: rangos validados/normalizados.
  const presetRangeA: PeriodRange | null =
    todayId !== null && !isCustom
      ? { startId: addDaysToId(todayId, -(presetDays - 1)), endId: todayId }
      : null
  const presetRangeB: PeriodRange | null =
    presetRangeA !== null
      ? {
          startId: addDaysToId(presetRangeA.startId, -presetDays),
          endId: addDaysToId(presetRangeA.startId, -1),
        }
      : null
  const rangeA: PeriodRange | null = isCustom
    ? resolveCustomRange(customAStart, customAEnd, fallbackRangeA30)
    : presetRangeA
  const rangeB: PeriodRange | null = isCustom
    ? resolveCustomRange(customBStart, customBEnd, fallbackRangeB30)
    : presetRangeB
  const showInvalidRange =
    isCustom &&
    (isInvertedRange(customAStart, customAEnd) || isInvertedRange(customBStart, customBEnd))

  // Al entrar en personalizado, si algún input quedó vacío (p. ej. los
  // datos llegaron tras el montaje), se siembra con el rango de 30 días.
  const handleSelectCustom = () => {
    setPeriodSelection('custom')
    if (customAStart === '' && fallbackRangeA30 !== null) setCustomAStart(fallbackRangeA30.startId)
    if (customAEnd === '' && fallbackRangeA30 !== null) setCustomAEnd(fallbackRangeA30.endId)
    if (customBStart === '' && fallbackRangeB30 !== null) setCustomBStart(fallbackRangeB30.startId)
    if (customBEnd === '' && fallbackRangeB30 !== null) setCustomBEnd(fallbackRangeB30.endId)
  }

  const filterByRange = (dayId: string | null, range: PeriodRange | null): boolean =>
    dayId !== null && range !== null && isWithinRange(dayId, range)

  const activitiesA =
    rangeA !== null
      ? activities.filter((activity) => filterByRange(activityDayId(activity), rangeA))
      : []
  const activitiesB =
    rangeB !== null
      ? activities.filter((activity) => filterByRange(activityDayId(activity), rangeB))
      : []

  const totalsA = sumActivities(activitiesA)
  const totalsB = sumActivities(activitiesB)

  const formatDistance = (meters: number): string => {
    const converted = metersToKmOrMi(meters, units)
    if (converted === null) return MISSING
    const unit = converted.unit === 'mi' ? t.distanceMi : t.distanceKm
    return `${formatNumber(converted.value, 1, locale)} ${unit}`
  }
  const formatElevation = (meters: number): string =>
    `${formatNumber(meters, 0, locale)} ${t.elevationUnit}`
  const formatCalories = (value: number): string =>
    `${formatNumber(value, 0, locale)} ${t.caloriesUnit}`

  const buildMetric = (
    key: string,
    icon: LucideIcon,
    iconGradient: string,
    title: string,
    valueA: number,
    valueB: number,
    format: (value: number) => string,
  ): MetricRow => {
    const delta = valueA - valueB
    return {
      key,
      icon,
      iconGradient,
      title,
      valueA: format(valueA),
      valueB: format(valueB),
      delta,
      deltaFormatted: formatSignedDelta(delta, format),
      percentFormatted: formatPercent(deltaPercent(valueA, valueB), locale),
    }
  }

  const metrics: MetricRow[] = [
    buildMetric('activities', Activity, 'from-blue-500 to-blue-600', t.activities, totalsA.count, totalsB.count, (value) =>
      formatNumber(value, 0, locale),
    ),
    buildMetric('distance', Route, 'from-cyan-500 to-cyan-600', t.distance, totalsA.distanceMeters, totalsB.distanceMeters, formatDistance),
    buildMetric('movingTime', Timer, 'from-emerald-500 to-emerald-600', t.movingTime, totalsA.movingSeconds, totalsB.movingSeconds, formatMovingTime),
    buildMetric('trainingLoad', Zap, 'from-violet-500 to-violet-600', t.trainingLoad, totalsA.trainingLoad, totalsB.trainingLoad, (value) =>
      formatNumber(value, 1, locale),
    ),
    buildMetric('elevation', Mountain, 'from-green-500 to-green-600', t.elevation, totalsA.elevationMeters, totalsB.elevationMeters, formatElevation),
    buildMetric('calories', Flame, 'from-amber-500 to-amber-600', t.calories, totalsA.calories, totalsB.calories, formatCalories),
  ]

  // Carga acumulada por día transcurrido (1..max(lenA, lenB)) de cada
  // periodo; más allá de la longitud de un periodo su valor es `null`.
  const dailyA = dailyTrainingLoads(activitiesA)
  const dailyB = dailyTrainingLoads(activitiesB)
  const lengthA = rangeA !== null ? rangeLength(rangeA) : 0
  const lengthB = rangeB !== null ? rangeLength(rangeB) : 0
  const maxLength = Math.max(lengthA, lengthB)
  const showChartDots = maxLength <= 45
  let cumulativeA = 0
  let cumulativeB = 0
  const chartData: CumulativePoint[] =
    rangeA !== null && rangeB !== null
      ? Array.from({ length: maxLength }, (_, index) => {
          if (index < lengthA) {
            cumulativeA += dailyA.get(addDaysToId(rangeA.startId, index)) ?? 0
          }
          if (index < lengthB) {
            cumulativeB += dailyB.get(addDaysToId(rangeB.startId, index)) ?? 0
          }
          return {
            dayLabel: t.dayLabel.replace('{day}', String(index + 1)),
            periodA: index < lengthA ? Math.round(cumulativeA * 10) / 10 : null,
            periodB: index < lengthB ? Math.round(cumulativeB * 10) / 10 : null,
          }
        })
      : []
  const hasActivities = activitiesA.length + activitiesB.length > 0

  const wellnessA =
    rangeA !== null
      ? wellnessDays.filter((day) => filterByRange(parseDayId(day.id), rangeA))
      : []
  const wellnessB =
    rangeB !== null
      ? wellnessDays.filter((day) => filterByRange(parseDayId(day.id), rangeB))
      : []
  const restingHrA = meanOf(wellnessA.map((day) => finiteNumber(day.restingHR)))
  const restingHrB = meanOf(wellnessB.map((day) => finiteNumber(day.restingHR)))
  const hrvA = meanOf(wellnessA.map(hrvOf))
  const hrvB = meanOf(wellnessB.map(hrvOf))
  const hasWellnessData =
    restingHrA !== null || restingHrB !== null || hrvA !== null || hrvB !== null

  const formatMean = (value: number | null, unit: string): string =>
    value === null ? MISSING : `${formatNumber(value, 1, locale)} ${unit}`
  const formatWellnessDelta = (valueA: number | null, valueB: number | null, unit: string): string => {
    if (valueA === null || valueB === null) return MISSING
    const delta = valueA - valueB
    const formatted = formatNumber(delta, 1, locale)
    return `${delta > 0 ? '+' : ''}${formatted} ${unit}`
  }

  const wellnessCards: Array<{
    key: string
    icon: LucideIcon
    iconGradient: string
    title: string
    valueA: string
    valueB: string
    deltaFormatted: string
  }> = [
    {
      key: 'restingHR',
      icon: HeartPulse,
      iconGradient: 'from-red-500 to-red-600',
      title: t.restingHR,
      valueA: formatMean(restingHrA, t.restingHRUnit),
      valueB: formatMean(restingHrB, t.restingHRUnit),
      deltaFormatted: formatWellnessDelta(restingHrA, restingHrB, t.restingHRUnit),
    },
    {
      key: 'hrv',
      icon: Activity,
      iconGradient: 'from-violet-500 to-violet-600',
      title: t.hrv,
      valueA: formatMean(hrvA, t.hrvUnit),
      valueB: formatMean(hrvB, t.hrvUnit),
      deltaFormatted: formatWellnessDelta(hrvA, hrvB, t.hrvUnit),
    },
  ]

  const periodLegend = (range: PeriodRange | null, seriesIndex: number, letter: string, name: string) => (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5 text-sm text-slate-600">
      <span
        aria-hidden="true"
        className="inline-block size-2.5 shrink-0 translate-y-[-1px] rounded-full"
        style={{ backgroundColor: seriesColor(seriesIndex) }}
      />
      <strong className="font-semibold text-slate-800">
        {letter} · {name}
      </strong>
      {range !== null && <span className="tabular-nums">{formatRange(range)}</span>}
    </span>
  )

  return (
    <section aria-label={t.title} className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-gray-900">{t.title}</h3>
          {rangeA !== null && rangeB !== null && (
            <p className="mt-1 text-sm text-slate-600 tabular-nums">
              {t.periodA}: {formatRange(rangeA)} · {t.periodB}: {formatRange(rangeB)}
            </p>
          )}
        </div>
        <div
          role="group"
          aria-label={t.periodSelector}
          className="flex rounded-full border border-slate-200 bg-white/70 p-0.5"
        >
          {PERIOD_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={periodSelection === option}
              onClick={() => setPeriodSelection(option)}
              className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${
                periodSelection === option
                  ? 'bg-blue-600 text-white shadow-sm hover:bg-blue-700'
                  : 'text-slate-600 hover:bg-blue-50 hover:text-blue-700'
              }`}
            >
              {option === 30 ? t.period30 : t.period90}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={isCustom}
            onClick={handleSelectCustom}
            className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${
              isCustom
                ? 'bg-blue-600 text-white shadow-sm hover:bg-blue-700'
                : 'text-slate-600 hover:bg-blue-50 hover:text-blue-700'
            }`}
          >
            {t.periodCustom}
          </button>
        </div>
      </div>

      {isCustom && (
        <div className="rounded-2xl border border-gray-200/50 bg-white/90 p-4 shadow-lg backdrop-blur-xl sm:rounded-3xl">
          <h4 className="text-sm font-semibold text-slate-800">{t.customPeriod}</h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${inputIdBase}-a-start`} className="text-xs font-semibold text-slate-600">
                {t.periodAStart}
              </label>
              <input
                id={`${inputIdBase}-a-start`}
                type="date"
                value={customAStart}
                onChange={(event) => setCustomAStart(event.target.value)}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${inputIdBase}-a-end`} className="text-xs font-semibold text-slate-600">
                {t.periodAEnd}
              </label>
              <input
                id={`${inputIdBase}-a-end`}
                type="date"
                value={customAEnd}
                onChange={(event) => setCustomAEnd(event.target.value)}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${inputIdBase}-b-start`} className="text-xs font-semibold text-slate-600">
                {t.periodBStart}
              </label>
              <input
                id={`${inputIdBase}-b-start`}
                type="date"
                value={customBStart}
                onChange={(event) => setCustomBStart(event.target.value)}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${inputIdBase}-b-end`} className="text-xs font-semibold text-slate-600">
                {t.periodBEnd}
              </label>
              <input
                id={`${inputIdBase}-b-end`}
                type="date"
                value={customBEnd}
                onChange={(event) => setCustomBEnd(event.target.value)}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              />
            </div>
          </div>
          {showInvalidRange && (
            <p role="status" className="mt-3 text-sm text-amber-600">
              {t.invalidRange}
            </p>
          )}
        </div>
      )}

      {rangeA === null || rangeB === null ? (
        <div className="rounded-2xl border border-gray-200/50 bg-white/90 p-8 text-center shadow-lg backdrop-blur-xl sm:rounded-3xl">
          <ArrowLeftRight aria-hidden="true" className="mx-auto mb-3 size-8 text-blue-500" />
          <p className="text-sm text-slate-600">{t.noData}</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-gray-200/50 bg-white/90 px-4 py-3 shadow-lg backdrop-blur-xl sm:rounded-3xl">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <ArrowLeftRight aria-hidden="true" className="size-4 text-blue-600" />
              {t.vsLabel}
            </span>
            {periodLegend(rangeA, 0, t.periodA, t.currentPeriod)}
            {periodLegend(rangeB, 1, t.periodB, t.previousPeriod)}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {metrics.map((metric) => {
              const MetricIcon = metric.icon
              const DeltaIcon =
                metric.delta > 0 ? TrendingUp : metric.delta < 0 ? TrendingDown : Minus
              const deltaClassName =
                metric.delta > 0
                  ? 'bg-emerald-50 text-emerald-700'
                  : metric.delta < 0
                    ? 'bg-red-50 text-red-600'
                    : 'bg-slate-100 text-slate-600'
              return (
                <article
                  key={metric.key}
                  className="rounded-2xl border border-gray-200/50 bg-white/90 p-4 shadow-lg backdrop-blur-xl sm:rounded-3xl"
                >
                  <h4 className="flex items-center text-sm font-semibold text-slate-800">
                    <span className={`mr-2.5 rounded-lg bg-gradient-to-br p-1.5 ${metric.iconGradient}`}>
                      <MetricIcon aria-hidden="true" className="size-4 text-white" />
                    </span>
                    {metric.title}
                  </h4>
                  <div className="mt-3 space-y-1.5">
                    <p className="flex items-baseline justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                        <span
                          aria-hidden="true"
                          className="inline-block size-2.5 rounded-full"
                          style={{ backgroundColor: seriesColor(0) }}
                        />
                        {t.periodA}
                      </span>
                      <span className="text-base font-semibold text-slate-900 tabular-nums">
                        {metric.valueA}
                      </span>
                    </p>
                    <p className="flex items-baseline justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                        <span
                          aria-hidden="true"
                          className="inline-block size-2.5 rounded-full"
                          style={{ backgroundColor: seriesColor(1) }}
                        />
                        {t.periodB}
                      </span>
                      <span className="text-base font-semibold text-slate-900 tabular-nums">
                        {metric.valueB}
                      </span>
                    </p>
                  </div>
                  <p className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-3">
                    <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                      {t.delta}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${deltaClassName}`}
                    >
                      <DeltaIcon aria-hidden="true" className="size-3.5" />
                      {metric.deltaFormatted} ({metric.percentFormatted})
                    </span>
                  </p>
                </article>
              )
            })}
          </div>

          <ChartCard
            icon={TrendingUp}
            iconGradient="from-blue-500 to-indigo-600"
            title={t.cumulativeLoadTitle}
          >
            {hasActivities ? (
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={chartData} margin={{ top: 8, right: 24, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray={CHART_GRID_DASH} stroke={CHART_GRID_STROKE} />
                  <XAxis
                    dataKey="dayLabel"
                    tick={CHART_TICK_STYLE}
                    tickLine={false}
                    minTickGap={32}
                  />
                  <YAxis
                    tick={CHART_TICK_STYLE}
                    tickLine={false}
                    width={48}
                    label={yAxisLabel(t.accumulatedLoad)}
                  />
                  <Tooltip
                    contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                    itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                    labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                    formatter={(value: unknown) =>
                      typeof value === 'number' ? formatNumber(value, 1, locale) : MISSING
                    }
                  />
                  <Legend wrapperStyle={{ paddingTop: '12px', fontSize: '13px' }} />
                  <Line
                    type="monotone"
                    dataKey="periodA"
                    name={`${t.periodA} · ${t.currentPeriod}`}
                    stroke={seriesColor(0)}
                    strokeWidth={2.5}
                    dot={showChartDots ? { r: 2, strokeWidth: 1 } : false}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="periodB"
                    name={`${t.periodB} · ${t.previousPeriod}`}
                    stroke={seriesColor(1)}
                    strokeWidth={2.5}
                    dot={showChartDots ? { r: 2, strokeWidth: 1 } : false}
                    activeDot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="py-8 text-center text-sm text-slate-500">{t.noActivities}</p>
            )}
          </ChartCard>

          {hasWellnessData && (
            <section aria-label={t.wellnessTitle} className="space-y-3">
              <h4 className="text-sm font-semibold text-slate-800">{t.wellnessTitle}</h4>
              <div className="grid gap-4 sm:grid-cols-2">
                {wellnessCards.map((card) => {
                  const CardIcon = card.icon
                  return (
                    <article
                      key={card.key}
                      className="rounded-2xl border border-gray-200/50 bg-white/90 p-4 shadow-lg backdrop-blur-xl sm:rounded-3xl"
                    >
                      <h5 className="flex items-center text-sm font-semibold text-slate-800">
                        <span className={`mr-2.5 rounded-lg bg-gradient-to-br p-1.5 ${card.iconGradient}`}>
                          <CardIcon aria-hidden="true" className="size-4 text-white" />
                        </span>
                        {card.title}
                      </h5>
                      <div className="mt-3 space-y-1.5">
                        <p className="flex items-baseline justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                            <span
                              aria-hidden="true"
                              className="inline-block size-2.5 rounded-full"
                              style={{ backgroundColor: seriesColor(0) }}
                            />
                            {t.periodA}
                          </span>
                          <span className="text-base font-semibold text-slate-900 tabular-nums">
                            {card.valueA}
                          </span>
                        </p>
                        <p className="flex items-baseline justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                            <span
                              aria-hidden="true"
                              className="inline-block size-2.5 rounded-full"
                              style={{ backgroundColor: seriesColor(1) }}
                            />
                            {t.periodB}
                          </span>
                          <span className="text-base font-semibold text-slate-900 tabular-nums">
                            {card.valueB}
                          </span>
                        </p>
                      </div>
                      <p className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-3">
                        <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                          {t.delta}
                        </span>
                        <span className="text-xs font-semibold text-slate-700 tabular-nums">
                          {card.deltaFormatted}
                        </span>
                      </p>
                    </article>
                  )
                })}
              </div>
            </section>
          )}
        </>
      )}
    </section>
  )
}

export default IntervalsCompare
