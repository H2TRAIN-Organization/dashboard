'use client'

import { useEffect, useRef, useState } from 'react'
import {
  BatteryCharging,
  Flame,
  Gauge,
  Scale,
  Trophy,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import {
  CartesianGrid,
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
  CHART_PRIMARY_COLOR,
  CHART_TICK_STYLE,
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  xAxisLabel,
  yAxisLabel,
} from '@/components/analytics/chart-theme'
import { apiRequest } from '@/lib/api-client'
import { convertWeight, METRIC_UNITS } from '@/lib/intervals/units'
import type { IntervalsUnits } from '@/lib/intervals/units'

const POWER_CURVES_PATH = '/api/intervals/power-curves'
const MISSING = '—'
const X_TICKS = [1, 5, 15, 60, 300, 1200, 3600, 7200] as const
const DERIVED_BEST_EFFORT_SECONDS = [5, 60, 300, 1200] as const
const HIGHLIGHTED_BEST_EFFORT_SECONDS = new Set([300, 1200])

/**
 * Etiquetas propias de esta vista (sub-pestaña "Power" de Totales).
 * Todas son opcionales: cualquier clave ausente usa el default en
 * español definido en el componente.
 */
export interface IntervalsPowerProfileLabels {
  locale?: string
  title?: string
  description?: string
  loading?: string
  error?: string
  retry?: string
  empty?: string
  curveSelector?: string
  curve?: string
  curveFallback?: string
  curveDaysSuffix?: string
  powerUnitToggle?: string
  toggleWatts?: string
  toggleWattsPerKg?: string
  wattsUnit?: string
  wattsPerKgUnit?: string
  powerCurve?: string
  eftp?: string
  criticalPower?: string
  wPrime?: string
  pMax?: string
  weight?: string
  weightUnit?: string
  weightUnitLb?: string
  joulesUnit?: string
  duration?: string
  power?: string
  wattsPerKg?: string
  bestEffortsTitle?: string
  bestEffortsEmpty?: string
  noChartData?: string
  secondsSuffix?: string
  minutesSuffix?: string
  hoursSuffix?: string
  footerNote?: string
}

export interface IntervalsPowerProfileProps {
  labels?: Partial<IntervalsPowerProfileLabels>
  /**
   * Unidades de visualización. Por defecto `METRIC_UNITS`: el peso de la
   * curva viene en kg y, sin prop, se pinta tal cual. Los W/kg son
   * siempre por kg (definición métrica de la propia curva).
   */
  units?: IntervalsUnits
}

interface PowerCurveModel {
  type: string
  ftp: number | null
  criticalPower: number | null
  wPrime: number | null
  pMax: number | null
}

interface PowerBestEffort {
  seconds: number
  watts: number
  wattsPerKg: number | null
}

interface PowerCurve {
  id: string | null
  label: string | null
  days: number | null
  startDate: string | null
  endDate: string | null
  weightKg: number | null
  secs: (number | null)[]
  watts: (number | null)[]
  wattsPerKg: (number | null)[]
  models: PowerCurveModel[]
  bestEfforts: PowerBestEffort[]
}

interface PowerChartPoint {
  sec: number
  watts: number | null
  wkg: number | null
}

type PowerMode = 'watts' | 'wkg'
type LoadStatus = 'loading' | 'error' | 'ok'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function asFiniteNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Array numérico conservando posiciones: un hueco inválido es `null`, nunca desplaza índices. */
function parseNumberArray(value: unknown): (number | null)[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => asFiniteNumberOrNull(entry))
}

function parseModels(value: unknown): PowerCurveModel[] {
  if (!Array.isArray(value)) return []
  const models: PowerCurveModel[] = []
  for (const entry of value) {
    if (!isRecord(entry)) continue
    models.push({
      type: asStringOrNull(entry.type) ?? '',
      ftp: asFiniteNumberOrNull(entry.ftp),
      criticalPower: asFiniteNumberOrNull(entry.criticalPower),
      wPrime: asFiniteNumberOrNull(entry.wPrime),
      pMax: asFiniteNumberOrNull(entry.pMax),
    })
  }
  return models
}

function parseBestEfforts(value: unknown): PowerBestEffort[] {
  if (!Array.isArray(value)) return []
  const efforts: PowerBestEffort[] = []
  for (const entry of value) {
    if (!isRecord(entry)) continue
    const seconds = asFiniteNumberOrNull(entry.seconds)
    const watts = asFiniteNumberOrNull(entry.watts)
    if (seconds === null || seconds <= 0 || watts === null) continue
    efforts.push({ seconds, watts, wattsPerKg: asFiniteNumberOrNull(entry.wattsPerKg) })
  }
  return efforts.sort((a, b) => a.seconds - b.seconds)
}

function parseCurve(value: unknown): PowerCurve | null {
  if (!isRecord(value)) return null
  const weightKg = asFiniteNumberOrNull(value.weightKg)
  return {
    id: asStringOrNull(value.id),
    label: asStringOrNull(value.label),
    days: asFiniteNumberOrNull(value.days),
    startDate: asStringOrNull(value.startDate),
    endDate: asStringOrNull(value.endDate),
    // Un peso no positivo no puede usarse para derivar W/kg: se descarta.
    weightKg: weightKg !== null && weightKg > 0 ? weightKg : null,
    secs: parseNumberArray(value.secs),
    watts: parseNumberArray(value.watts),
    wattsPerKg: parseNumberArray(value.wattsPerKg),
    models: parseModels(value.models),
    bestEfforts: parseBestEfforts(value.bestEfforts),
  }
}

/** `{ curves: [...] }` defensivo: cualquier otra forma se lee como lista vacía. */
function parseCurves(raw: unknown): PowerCurve[] {
  if (!isRecord(raw) || !Array.isArray(raw.curves)) return []
  const curves: PowerCurve[] = []
  for (const entry of raw.curves) {
    const curve = parseCurve(entry)
    if (curve !== null) curves.push(curve)
  }
  return curves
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

interface DurationSuffixes {
  secondsSuffix: string
  minutesSuffix: string
  hoursSuffix: string
}

/** Segundos → duración legible: `5 s`, `1 min`, `5 min`, `1 h 20 min`… */
function formatDuration(seconds: number | null | undefined, suffixes: DurationSuffixes): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return MISSING
  }
  const rounded = Math.round(seconds)
  if (rounded < 60) return `${rounded} ${suffixes.secondsSuffix}`
  if (rounded < 3600) {
    const minutes = Math.floor(rounded / 60)
    const restSeconds = rounded % 60
    return restSeconds === 0
      ? `${minutes} ${suffixes.minutesSuffix}`
      : `${minutes} ${suffixes.minutesSuffix} ${restSeconds} ${suffixes.secondsSuffix}`
  }
  const hours = Math.floor(rounded / 3600)
  const minutes = Math.floor((rounded % 3600) / 60)
  return minutes === 0
    ? `${hours} ${suffixes.hoursSuffix}`
    : `${hours} ${suffixes.hoursSuffix} ${minutes} ${suffixes.minutesSuffix}`
}

function parseDateId(id: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(id)
  if (match === null) return null
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return Number.isNaN(date.getTime()) ? null : date
}

function formatCurveDate(id: string, locale: string): string {
  const date = parseDateId(id)
  if (date === null) return id
  return date.toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/**
 * Valor de un campo del modelo FFT: se prefiere el modelo `FFT_CURVES`
 * (también se acepta el singular `FFT_CURVE`) con el campo finito y, en
 * su defecto, el primer modelo que lo tenga.
 */
function pickModelValue(
  models: PowerCurveModel[],
  field: 'ftp' | 'criticalPower' | 'wPrime' | 'pMax',
): number | null {
  const isPreferred = (model: PowerCurveModel) => {
    const type = model.type.trim().toUpperCase()
    return type === 'FFT_CURVES' || type === 'FFT_CURVE'
  }
  const preferred = models.find((model) => isPreferred(model) && model[field] !== null)
  if (preferred !== undefined) return preferred[field]
  const first = models.find((model) => model[field] !== null)
  return first !== undefined ? first[field] : null
}

function deriveBestEfforts(curve: PowerCurve): PowerBestEffort[] {
  if (curve.bestEfforts.length > 0) return curve.bestEfforts
  const efforts: PowerBestEffort[] = []
  for (const targetSeconds of DERIVED_BEST_EFFORT_SECONDS) {
    const index = curve.secs.findIndex((sec) => sec === targetSeconds)
    if (index < 0) continue
    const watts = curve.watts[index] ?? null
    if (watts === null || !Number.isFinite(watts)) continue
    const wattsPerKgRaw = curve.wattsPerKg[index] ?? null
    const wattsPerKg =
      wattsPerKgRaw !== null && Number.isFinite(wattsPerKgRaw)
        ? wattsPerKgRaw
        : curve.weightKg !== null && curve.weightKg > 0
          ? watts / curve.weightKg
          : null
    efforts.push({ seconds: targetSeconds, watts, wattsPerKg })
  }
  return efforts
}

/**
 * Perfil de potencia (sub-pestaña "Power" de Totales): carga las curvas
 * de `GET /api/intervals/power-curves` al montar, pinta la curva de
 * potencia en eje X logarítmico (W o W/kg), las tarjetas del modelo FFT
 * (eFTP, potencia crítica, W', Pmax y peso) y la tabla de mejores
 * esfuerzos. Cookie same-origin vía `apiRequest`; sin Bearer manual.
 */
export function IntervalsPowerProfile({
  labels,
  units = METRIC_UNITS,
}: IntervalsPowerProfileProps) {
  const [status, setStatus] = useState<LoadStatus>('loading')
  const [curves, setCurves] = useState<PowerCurve[]>([])
  const [reloadNonce, setReloadNonce] = useState(0)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [mode, setMode] = useState<PowerMode>('watts')
  const requestIdRef = useRef(0)

  const locale = labels?.locale ?? 'es-ES'

  const t = {
    title: labels?.title ?? 'Perfil de potencia',
    description: labels?.description ?? 'Curva de potencia y modelo metabólico',
    loading: labels?.loading ?? 'Cargando perfil de potencia…',
    error: labels?.error ?? 'No se pudo cargar el perfil de potencia',
    retry: labels?.retry ?? 'Reintentar',
    // Estado vacío («No power curves available»): default en español.
    empty: labels?.empty ?? 'No hay curvas de potencia disponibles',
    curveSelector: labels?.curveSelector ?? 'Curva',
    curve: labels?.curve ?? 'Curva',
    curveFallback: labels?.curveFallback ?? 'Curva {index}',
    curveDaysSuffix: labels?.curveDaysSuffix ?? 'días',
    powerUnitToggle: labels?.powerUnitToggle ?? 'Unidad de potencia',
    toggleWatts: labels?.toggleWatts ?? 'W',
    toggleWattsPerKg: labels?.toggleWattsPerKg ?? 'W/kg',
    wattsUnit: labels?.wattsUnit ?? 'W',
    wattsPerKgUnit: labels?.wattsPerKgUnit ?? 'W/kg',
    powerCurve: labels?.powerCurve ?? 'Curva de potencia',
    eftp: labels?.eftp ?? 'eFTP',
    criticalPower: labels?.criticalPower ?? 'Potencia crítica',
    wPrime: labels?.wPrime ?? "W'",
    pMax: labels?.pMax ?? 'Pmax',
    weight: labels?.weight ?? 'Peso',
    weightUnit: labels?.weightUnit ?? 'kg',
    weightUnitLb: labels?.weightUnitLb ?? 'lb',
    joulesUnit: labels?.joulesUnit ?? 'J',
    duration: labels?.duration ?? 'Duración',
    power: labels?.power ?? 'Potencia (W)',
    wattsPerKg: labels?.wattsPerKg ?? 'W/kg',
    bestEffortsTitle: labels?.bestEffortsTitle ?? 'Mejores esfuerzos',
    bestEffortsEmpty: labels?.bestEffortsEmpty ?? MISSING,
    noChartData: labels?.noChartData ?? 'Sin datos de curva',
    secondsSuffix: labels?.secondsSuffix ?? 's',
    minutesSuffix: labels?.minutesSuffix ?? 'min',
    hoursSuffix: labels?.hoursSuffix ?? 'h',
    footerNote: labels?.footerNote ?? 'Estimado a partir de tus mejores esfuerzos',
  }

  useEffect(() => {
    const controller = new AbortController()
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    const isStale = () =>
      controller.signal.aborted || requestIdRef.current !== requestId

    void (async () => {
      try {
        const raw = await apiRequest<unknown>(POWER_CURVES_PATH, {
          signal: controller.signal,
        })
        if (isStale()) return
        setCurves(parseCurves(raw))
        setSelectedIndex(0)
        setStatus('ok')
      } catch (caught) {
        if (isStale()) return
        if (caught instanceof Error && caught.name === 'AbortError') return
        setCurves([])
        setStatus('error')
      }
    })()

    return () => {
      controller.abort()
    }
  }, [reloadNonce])

  const retry = () => {
    setStatus('loading')
    setReloadNonce((value) => value + 1)
  }

  if (status === 'loading') {
    return (
      <ChartCard
        icon={Zap}
        iconGradient="from-blue-500 to-indigo-600"
        title={t.title}
        description={t.description}
      >
        <p aria-live="polite" className="py-8 text-center text-sm text-slate-500">
          {t.loading}
        </p>
      </ChartCard>
    )
  }

  if (status === 'error') {
    return (
      <ChartCard
        icon={Zap}
        iconGradient="from-blue-500 to-indigo-600"
        title={t.title}
        description={t.description}
      >
        <div className="py-8 text-center">
          <p role="alert" className="text-sm text-red-600">
            {t.error}
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-4 rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
          >
            {t.retry}
          </button>
        </div>
      </ChartCard>
    )
  }

  if (curves.length === 0) {
    return (
      <ChartCard
        icon={Zap}
        iconGradient="from-blue-500 to-indigo-600"
        title={t.title}
        description={t.description}
      >
        <p className="py-8 text-center text-sm text-slate-500">{t.empty}</p>
      </ChartCard>
    )
  }

  const clampedIndex = Math.min(Math.max(selectedIndex, 0), curves.length - 1)
  const selectedCurve = curves[clampedIndex] ?? curves[0]
  // Con curvas validadas y length > 0 siempre hay curva; el guard mantiene TS contento.
  if (selectedCurve === undefined) {
    return (
      <ChartCard
        icon={Zap}
        iconGradient="from-blue-500 to-indigo-600"
        title={t.title}
        description={t.description}
      >
        <p className="py-8 text-center text-sm text-slate-500">{t.empty}</p>
      </ChartCard>
    )
  }

  const suffixes: DurationSuffixes = {
    secondsSuffix: t.secondsSuffix,
    minutesSuffix: t.minutesSuffix,
    hoursSuffix: t.hoursSuffix,
  }

  const curveOptionLabel = (curve: PowerCurve, index: number): string => {
    const label = curve.label?.trim()
    if (label) return label
    const fallback = t.curveFallback.replace('{index}', String(index + 1))
    if (curve.days !== null && Number.isFinite(curve.days)) {
      return `${fallback} · ${formatNumber(curve.days, 0, locale)} ${t.curveDaysSuffix}`
    }
    if (curve.startDate !== null || curve.endDate !== null) {
      const range =
        curve.startDate !== null && curve.endDate !== null
          ? `${formatCurveDate(curve.startDate, locale)} – ${formatCurveDate(curve.endDate, locale)}`
          : formatCurveDate(curve.startDate ?? curve.endDate ?? '', locale)
      return `${fallback} · ${range}`
    }
    return fallback
  }

  const metaParts: string[] = []
  const selectedLabel = selectedCurve.label?.trim()
  if (curves.length === 1 && selectedLabel) metaParts.push(selectedLabel)
  if (selectedCurve.days !== null && Number.isFinite(selectedCurve.days)) {
    metaParts.push(`${formatNumber(selectedCurve.days, 0, locale)} ${t.curveDaysSuffix}`)
  }
  if (selectedCurve.startDate !== null && selectedCurve.endDate !== null) {
    metaParts.push(
      `${formatCurveDate(selectedCurve.startDate, locale)} – ${formatCurveDate(selectedCurve.endDate, locale)}`,
    )
  } else if (selectedCurve.startDate !== null) {
    metaParts.push(formatCurveDate(selectedCurve.startDate, locale))
  } else if (selectedCurve.endDate !== null) {
    metaParts.push(formatCurveDate(selectedCurve.endDate, locale))
  }

  // secs.map((sec, i) => ({ sec, watts: watts[i] ?? null,
  //   wkg: wattsPerKg[i] ?? watts[i] / weightKg ?? null })), solo con sec > 0 (eje log).
  const chartData: PowerChartPoint[] = []
  selectedCurve.secs.forEach((sec, index) => {
    if (sec === null || !Number.isFinite(sec) || sec <= 0) return
    const wattsRaw = selectedCurve.watts[index] ?? null
    const watts = wattsRaw !== null && Number.isFinite(wattsRaw) ? wattsRaw : null
    const wkgRaw = selectedCurve.wattsPerKg[index] ?? null
    const wkg =
      wkgRaw !== null && Number.isFinite(wkgRaw)
        ? wkgRaw
        : watts !== null &&
            selectedCurve.weightKg !== null &&
            Number.isFinite(selectedCurve.weightKg) &&
            selectedCurve.weightKg > 0
          ? watts / selectedCurve.weightKg
          : null
    chartData.push({ sec, watts, wkg })
  })
  chartData.sort((a, b) => a.sec - b.sec)

  const maxSec = chartData.length > 0 ? chartData[chartData.length - 1].sec : 0
  const ticks: number[] = X_TICKS.filter((tick) => tick <= maxSec)
  if (ticks.length === 0 && maxSec > 0) ticks.push(maxSec)

  const eftp = pickModelValue(selectedCurve.models, 'ftp')
  const criticalPower = pickModelValue(selectedCurve.models, 'criticalPower')
  const wPrime = pickModelValue(selectedCurve.models, 'wPrime')
  const pMax = pickModelValue(selectedCurve.models, 'pMax')
  const displayWeight = convertWeight(selectedCurve.weightKg, units)

  interface StatItem {
    key: string
    icon: LucideIcon
    title: string
    value: string
    unit: string
  }
  const formatStatValue = (value: number | null, fractionDigits: number): string =>
    value !== null ? formatNumber(value, fractionDigits, locale) : MISSING
  const stats: StatItem[] = [
    {
      key: 'eftp',
      icon: Gauge,
      title: t.eftp,
      value: formatStatValue(eftp, 0),
      unit: eftp !== null ? t.wattsUnit : '',
    },
    {
      key: 'criticalPower',
      icon: Flame,
      title: t.criticalPower,
      value: formatStatValue(criticalPower, 0),
      unit: criticalPower !== null ? t.wattsUnit : '',
    },
    {
      key: 'wPrime',
      icon: BatteryCharging,
      title: t.wPrime,
      value: formatStatValue(wPrime, 0),
      unit: wPrime !== null ? t.joulesUnit : '',
    },
    {
      key: 'pMax',
      icon: Zap,
      title: t.pMax,
      value: formatStatValue(pMax, 0),
      unit: pMax !== null ? t.wattsUnit : '',
    },
  ]
  if (displayWeight !== null) {
    stats.push({
      key: 'weight',
      icon: Scale,
      title: t.weight,
      value: formatNumber(displayWeight.value, 1, locale),
      unit: displayWeight.unit === 'lb' ? t.weightUnitLb : t.weightUnit,
    })
  }

  const bestEfforts = deriveBestEfforts(selectedCurve)
  const activeUnit = mode === 'watts' ? t.wattsUnit : t.wattsPerKgUnit
  const activeDigits = mode === 'watts' ? 0 : 2
  const axisDigits = mode === 'watts' ? 0 : 1

  const modeOptions: Array<{ value: PowerMode; label: string }> = [
    { value: 'watts', label: t.toggleWatts },
    { value: 'wkg', label: t.toggleWattsPerKg },
  ]

  return (
    <section aria-label={t.title} className="space-y-6">
      <ChartCard
        icon={Zap}
        iconGradient="from-blue-500 to-indigo-600"
        title={t.title}
        description={t.description}
      >
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          {curves.length > 1 ? (
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <span>{t.curveSelector}</span>
              <select
                value={clampedIndex}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  setSelectedIndex(Number.isFinite(next) ? next : 0)
                }}
                className="rounded-lg border border-slate-200 bg-white/70 px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
              >
                {curves.map((curve, index) => (
                  <option key={curve.id ?? `${curve.label ?? t.curve}-${index}`} value={index}>
                    {curveOptionLabel(curve, index)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="text-sm font-medium text-slate-700">
              {selectedLabel ? `${t.curve}: ${selectedLabel}` : t.curve}
            </span>
          )}
          <div
            role="group"
            aria-label={t.powerUnitToggle}
            className="ml-auto flex rounded-full border border-slate-200 bg-white/70 p-0.5"
          >
            {modeOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={mode === option.value}
                onClick={() => setMode(option.value)}
                className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${
                  mode === option.value
                    ? 'bg-blue-600 text-white shadow-sm hover:bg-blue-700'
                    : 'text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {metaParts.length > 0 && (
          <p className="mb-4 text-sm text-slate-600">{metaParts.join(' · ')}</p>
        )}

        <div
          className={`mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 ${
            stats.length >= 5 ? 'xl:grid-cols-5' : 'xl:grid-cols-4'
          }`}
        >
          {stats.map((stat) => {
            const Icon = stat.icon
            return (
              <article
                key={stat.key}
                className="rounded-2xl border border-blue-100 bg-blue-50/50 p-3"
              >
                <div className="flex items-center gap-2 text-slate-500">
                  <Icon className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
                  <p className="truncate text-xs font-semibold tracking-wide uppercase">
                    {stat.title}
                  </p>
                </div>
                <p className="mt-1 text-xl font-bold text-slate-800 tabular-nums">
                  {stat.value}
                  {stat.unit.length > 0 && (
                    <span className="ml-1 text-sm font-semibold text-slate-500">{stat.unit}</span>
                  )}
                </p>
              </article>
            )
          })}
        </div>

        {chartData.length > 0 ? (
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={chartData} margin={{ top: 8, right: 24, left: 8, bottom: 8 }}>
              <CartesianGrid strokeDasharray={CHART_GRID_DASH} stroke={CHART_GRID_STROKE} />
              <XAxis
                dataKey="sec"
                type="number"
                scale="log"
                domain={[1, 'dataMax']}
                allowDataOverflow
                ticks={ticks}
                tickFormatter={(value: number) => formatDuration(value, suffixes)}
                tick={CHART_TICK_STYLE}
                tickLine={false}
                label={xAxisLabel(t.duration)}
              />
              <YAxis
                tick={CHART_TICK_STYLE}
                tickLine={false}
                width={44}
                tickFormatter={(value: number) => formatNumber(value, axisDigits, locale)}
                label={yAxisLabel(activeUnit)}
              />
              <Tooltip
                contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                labelFormatter={(label) =>
                  formatDuration(
                    typeof label === 'number' ? label : Number(label),
                    suffixes,
                  )
                }
                formatter={(value) => {
                  const numeric =
                    typeof value === 'number'
                      ? value
                      : typeof value === 'string'
                        ? Number(value)
                        : null
                  if (numeric === null || !Number.isFinite(numeric)) return MISSING
                  return `${formatNumber(numeric, activeDigits, locale)} ${activeUnit}`
                }}
              />
              <Line
                type="monotone"
                dataKey={mode}
                name={t.powerCurve}
                stroke={CHART_PRIMARY_COLOR}
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 4 }}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <p className="py-8 text-center text-sm text-slate-500">{t.noChartData}</p>
        )}

        <p className="mt-3 text-xs text-slate-500">{t.footerNote}</p>
      </ChartCard>

      <div className="overflow-hidden rounded-2xl border border-gray-200/50 bg-white/90 shadow-lg backdrop-blur-xl sm:rounded-3xl">
        <div className="flex items-center gap-2 border-b border-slate-200/70 px-4 py-3">
          <Trophy className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <h4 className="text-sm font-semibold text-slate-800">{t.bestEffortsTitle}</h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-200/70 bg-slate-50/70">
                <th
                  scope="col"
                  className="px-4 py-3 text-xs font-semibold tracking-wide whitespace-nowrap text-slate-600 uppercase"
                >
                  {t.duration}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-xs font-semibold tracking-wide whitespace-nowrap text-slate-600 uppercase"
                >
                  {t.power}
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-xs font-semibold tracking-wide whitespace-nowrap text-slate-600 uppercase"
                >
                  {t.wattsPerKg}
                </th>
              </tr>
            </thead>
            <tbody>
              {bestEfforts.length > 0 ? (
                bestEfforts.map((effort) => {
                  const highlighted = HIGHLIGHTED_BEST_EFFORT_SECONDS.has(effort.seconds)
                  return (
                    <tr
                      key={effort.seconds}
                      className={`border-b border-slate-100 transition-colors last:border-b-0 hover:bg-blue-50/50 ${
                        highlighted ? 'bg-blue-50/80 font-semibold' : ''
                      }`}
                    >
                      <td className="px-4 py-3 text-sm whitespace-nowrap text-slate-800 tabular-nums">
                        {formatDuration(effort.seconds, suffixes)}
                      </td>
                      <td className="px-4 py-3 text-sm whitespace-nowrap text-slate-700 tabular-nums">
                        {formatNumber(effort.watts, 0, locale)}
                      </td>
                      <td className="px-4 py-3 text-sm whitespace-nowrap text-slate-700 tabular-nums">
                        {formatNumber(effort.wattsPerKg, 2, locale)}
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td
                    colSpan={3}
                    className="px-4 py-10 text-center text-sm text-slate-500"
                  >
                    {t.bestEffortsEmpty}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

export default IntervalsPowerProfile
