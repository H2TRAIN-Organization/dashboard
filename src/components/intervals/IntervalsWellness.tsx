'use client'

import { useState } from 'react'
import {
  Activity,
  BatteryCharging,
  ChevronLeft,
  ChevronRight,
  Footprints,
  HeartPulse,
  Moon,
  Scale,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import ChartCard from '@/components/analytics/ChartCard'
import StatCard from '@/components/analytics/StatCard'
import {
  CHART_GRID_DASH,
  CHART_GRID_STROKE,
  CHART_TICK_STYLE,
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  seriesColor,
} from '@/components/analytics/chart-theme'
import Pagination from '@/components/intervals/Pagination'
import type { PaginationLabels } from '@/components/intervals/Pagination'
import type { IntervalsActivity, IntervalsLabels, IntervalsWellnessDay } from '@/lib/intervals/types'
import { convertWeight, METRIC_UNITS } from '@/lib/intervals/units'
import type { IntervalsUnits } from '@/lib/intervals/units'

const PAGE_SIZE = 15
const CHART_RANGE_OPTIONS = [30, 90] as const
type ChartRange = (typeof CHART_RANGE_OPTIONS)[number]
const DEFAULT_CHART_RANGE: ChartRange = 90
const WEEKLY_PAGE_SIZE = 8
const DAY_MS = 86_400_000
const MISSING = '—'
/** Actividades listadas por día en el tooltip de la PMC (resto: «+N más»). */
const TOOLTIP_MAX_ACTIVITIES = 5

type TsbZoneKey = 'transition' | 'fresh' | 'optimal' | 'highLoad' | 'highRisk'

/**
 * Bandas de forma sobre el eje TSB (cortes contiguos): Transición ≥ 20;
 * Fresco de 5 a < 20; Zona óptima de −10 a < 5; Carga alta de −30 a < −10;
 * Alto riesgo < −30. `y1`/`y2` ausentes = hasta el borde superior/inferior
 * del dominio. El índice resuelve el color con `seriesColor` (chart-theme).
 */
const TSB_ZONE_BANDS: Array<{
  key: TsbZoneKey
  colorIndex: number
  y1?: number
  y2?: number
}> = [
  { key: 'transition', colorIndex: 0, y1: 20 },
  { key: 'fresh', colorIndex: 1, y1: 5, y2: 20 },
  { key: 'optimal', colorIndex: 7, y1: -10, y2: 5 },
  { key: 'highLoad', colorIndex: 2, y1: -30, y2: -10 },
  { key: 'highRisk', colorIndex: 3, y2: -30 },
]

/**
 * Etiquetas propias de esta vista. El contrato de etiquetas no fija claves
 * de wellness en `IntervalsLabels`, así que se aceptan como extensión
 * opcional junto a `Partial<IntervalsLabels>` y con defaults en español.
 */
export interface IntervalsWellnessLabels {
  locale?: string
  dayByDay?: string
  noResults?: string
  noWellnessData?: string
  date?: string
  restingHR?: string
  restingHr?: string
  restingHRUnit?: string
  hrv?: string
  hrvUnit?: string
  sleep?: string
  sleepScore?: string
  readiness?: string
  motivation?: string
  fatigue?: string
  soreness?: string
  steps?: string
  weight?: string
  weightUnit?: string
  /** Sufijo de peso imperial (T32); solo se usa con `units.weight === 'lb'`. */
  weightUnitLb?: string
  spO2?: string
  spo2?: string
  respiration?: string
  atl?: string
  ctl?: string
  atlCtl?: string
  /** @deprecated Título anterior (30 días); sustituido por `pmcTitle`. */
  atlVsCtl?: string
  rampRate?: string
  latestDay?: string
  /** Título de la PMC; plantilla con `{days}` (p. ej. «últimos {days} días»). */
  pmcTitle?: string
  tsb?: string
  chartRange?: string
  chartRange30?: string
  chartRange90?: string
  weeklySummary?: string
  /** aria-label de la paginación de semanas del resumen semanal. */
  weeklyPagination?: string
  /** Plantilla del indicador de página de semanas; `{from}`, `{to}`, `{total}`, `{page}` y `{pages}`. */
  weeklyPageInfo?: string
  /** aria-label/title del botón a las semanas anteriores (más antiguas). */
  weeklyPreviousPage?: string
  /** aria-label/title del botón a las semanas siguientes (más recientes). */
  weeklyNextPage?: string
  daysWithDataSuffix?: string
  /** Leyenda (aria) de las bandas de forma del TSB en la PMC. */
  formZones?: string
  tsbZoneTransition?: string
  tsbZoneFresh?: string
  tsbZoneOptimal?: string
  tsbZoneHighLoad?: string
  tsbZoneHighRisk?: string
  /** Encabezado de actividades del día en el tooltip de la PMC. */
  tooltipActivities?: string
  /** Plantilla «+N más» del tooltip; `{count}` = actividades ocultas. */
  tooltipMoreActivities?: string
  /** Etiqueta de carga (`icu_training_load`) en el tooltip. */
  activityLoad?: string
  untitledActivity?: string
}

export interface IntervalsWellnessProps {
  days: IntervalsWellnessDay[]
  /**
   * Actividades para el tooltip de la PMC (join por día de
   * `start_date_local`, fallback `start_date`). Sin prop (`undefined`)
   * el tooltip se comporta como hasta hoy (tooltip por defecto).
   */
  activities?: IntervalsActivity[]
  labels?: Partial<IntervalsLabels> & IntervalsWellnessLabels
  /**
   * Unidades de visualización (T32). Por defecto `METRIC_UNITS`: la API
   * da el peso en kg y, sin prop, se pinta tal cual (salida histórica).
   */
  units?: IntervalsUnits
}

interface PmcPoint {
  /** Id del día (`YYYY-MM-DD`); join del tooltip con actividades. */
  id: string
  date: string
  atl: number | null
  ctl: number | null
  tsb: number | null
}

interface WeekSummary {
  /** Lunes de la semana ISO (`YYYY-MM-DD`); clave de agrupación. */
  mondayId: string
  startId: string
  endId: string
  ctl: number | null
  atl: number | null
  rampRateMean: number | null
  daysWithData: number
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

function formatAuto(value: number | null | undefined, locale: string): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING
  return formatNumber(value, Number.isInteger(value) ? 0 : 1, locale)
}

/** Segundos a `h:mm` (p. ej. 27000 → "7:30"). */
function formatDurationSecs(secs: number | null | undefined): string {
  if (secs === null || secs === undefined || !Number.isFinite(secs) || secs < 0) return MISSING
  const totalMinutes = Math.round(secs / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${hours}:${String(minutes).padStart(2, '0')}`
}

/** Segundos de sueño a `h:mm` (p. ej. 27000 → "7:30"). */
function formatSleepSecs(secs: number | null | undefined): string {
  return formatDurationSecs(secs)
}

/** Parte `YYYY-MM-DD` de un inicio ISO, o `null` si no empieza así. */
function dayIdFromStart(start: string | null | undefined): string | null {
  if (start === null || start === undefined) return null
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(start)
  return match === null ? null : match[1]
}

/** Día (`YYYY-MM-DD`) de una actividad: `start_date_local`, fallback `start_date`. */
function activityDayId(activity: IntervalsActivity): string | null {
  return dayIdFromStart(activity.start_date_local) ?? dayIdFromStart(activity.start_date)
}

/** Duración en segundos de una actividad (`moving_time`, fallback `elapsed_time`). */
function activityDurationSecs(activity: IntervalsActivity): number | null {
  if (activity.moving_time != null && Number.isFinite(activity.moving_time) && activity.moving_time >= 0) {
    return activity.moving_time
  }
  if (activity.elapsed_time != null && Number.isFinite(activity.elapsed_time) && activity.elapsed_time >= 0) {
    return activity.elapsed_time
  }
  return null
}

function formatSleepCell(day: IntervalsWellnessDay, locale: string): string {
  const parts: string[] = []
  const score = formatNumber(day.sleepScore, 0, locale)
  if (score !== MISSING) parts.push(score)
  const duration = formatSleepSecs(day.sleepSecs)
  if (duration !== MISSING) parts.push(duration)
  return parts.length > 0 ? parts.join(' · ') : MISSING
}

function parseDayId(id: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(id)
  if (match === null) return null
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return Number.isNaN(date.getTime()) ? null : date
}

function formatDate(id: string, style: 'long' | 'short', locale: string): string {
  const date = parseDayId(id)
  if (date === null) return id
  return date.toLocaleDateString(
    locale,
    style === 'long'
      ? { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }
      : { day: '2-digit', month: '2-digit', timeZone: 'UTC' },
  )
}

/** `YYYY-MM-DD` de una fecha UTC (para ids de día). */
function toDayId(date: Date): string {
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

/** Lunes (UTC) de la semana ISO del día dado, o `null` si el id no es fecha. */
function mondayIdOf(id: string): string | null {
  const date = parseDayId(id)
  if (date === null) return null
  const daysSinceMonday = (date.getUTCDay() + 6) % 7
  return toDayId(new Date(date.getTime() - daysSinceMonday * DAY_MS))
}

function addDaysToId(id: string, days: number): string {
  const date = parseDayId(id)
  if (date === null) return id
  return toDayId(new Date(date.getTime() + days * DAY_MS))
}

function hrvOf(day: IntervalsWellnessDay): number | null {
  return day.hrv ?? day.hrvSDNN ?? null
}

interface PmcTooltipPayloadEntry {
  /** Punto original de la PMC (con `id`, `atl`, `ctl` y `tsb`). */
  payload?: PmcPoint
}

interface PmcTooltipLabels {
  atl: string
  ctl: string
  tsb: string
  activities: string
  moreActivities: string
  load: string
  untitled: string
}

interface PmcTooltipProps {
  /** Recharts inyecta estas props al clonar el elemento `content`. */
  active?: boolean
  payload?: readonly PmcTooltipPayloadEntry[]
  locale: string
  labels: PmcTooltipLabels
  activitiesByDay?: ReadonlyMap<string, readonly IntervalsActivity[]>
}

/**
 * Tooltip propio de la PMC: fecha localizada, ATL/CTL/TSB del día y
 * (si hay) hasta `TOOLTIP_MAX_ACTIVITIES` actividades de ese día con
 * nombre, duración `h:mm` y carga; el resto se resume con «+N más».
 */
function PmcTooltip({ active, payload, locale, labels, activitiesByDay }: PmcTooltipProps) {
  if (active !== true || payload === undefined) return null
  const point = payload.find((entry) => entry.payload !== undefined)?.payload
  if (point === undefined) return null

  const rows = [
    { label: labels.atl, value: point.atl, color: seriesColor(0) },
    { label: labels.ctl, value: point.ctl, color: seriesColor(1) },
    { label: labels.tsb, value: point.tsb, color: seriesColor(2) },
  ]
  const dayActivities = activitiesByDay?.get(point.id) ?? []
  const visibleActivities = dayActivities.slice(0, TOOLTIP_MAX_ACTIVITIES)
  const extraCount = dayActivities.length - visibleActivities.length

  return (
    <div style={CHART_TOOLTIP_CONTENT_STYLE} className="max-w-[260px] px-3 py-2 text-xs">
      <p className="mb-1 font-semibold" style={CHART_TOOLTIP_LABEL_STYLE}>
        {formatDate(point.id, 'long', locale)}
      </p>
      {rows.map((row) => (
        <p
          key={row.label}
          style={CHART_TOOLTIP_ITEM_STYLE}
          className="flex items-center gap-2"
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: row.color }}
            aria-hidden="true"
          />
          <span>{row.label}</span>
          <span className="ml-auto pl-3 font-semibold tabular-nums">
            {formatAuto(row.value, locale)}
          </span>
        </p>
      ))}
      {visibleActivities.length > 0 && (
        <div className="mt-2 border-t border-slate-200 pt-2">
          <p className="mb-1 font-semibold" style={CHART_TOOLTIP_ITEM_STYLE}>
            {labels.activities}
          </p>
          <ul className="space-y-1.5">
            {visibleActivities.map((activity, index) => {
              const name = activity.name?.trim() ? activity.name : labels.untitled
              const details: string[] = []
              const duration = formatDurationSecs(activityDurationSecs(activity))
              if (duration !== MISSING) details.push(duration)
              const load = formatAuto(activity.icu_training_load, locale)
              if (load !== MISSING) details.push(`${labels.load}: ${load}`)
              return (
                <li key={`${activity.id}-${index}`} className="leading-snug">
                  <p className="font-medium break-words text-slate-800">{name}</p>
                  {details.length > 0 && (
                    <p className="text-slate-500 tabular-nums">{details.join(' · ')}</p>
                  )}
                </li>
              )
            })}
          </ul>
          {extraCount > 0 && (
            <p className="mt-1.5 text-slate-500">
              {labels.moreActivities.replace('{count}', String(extraCount))}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Bloque "Tu día" (wellness): KPIs del último día disponible, PMC
 * (CTL/ATL en el eje izquierdo y TSB = CTL − ATL como área en el eje
 * derecho) con rango 30/90 días (90 por defecto), bandas de forma del
 * TSB y tooltip con las actividades del día si se pasa `activities`,
 * tira semanal paginada por semanas ISO (8 por página; por defecto, la
 * página más reciente) y tabla diaria paginada
 * (15 días por página, más recientes primero). Los valores ausentes
 * se muestran como "—".
 */
export default function IntervalsWellness({ days, activities, labels, units = METRIC_UNITS }: IntervalsWellnessProps) {
  // Página en base 0, como espera `Pagination` (0 = primera página).
  const [page, setPage] = useState(0)
  const [chartRange, setChartRange] = useState<ChartRange>(DEFAULT_CHART_RANGE)
  // Página de semanas en base 0; `null` = última página (más reciente).
  const [weekPage, setWeekPage] = useState<number | null>(null)

  const locale = labels?.locale ?? 'es-ES'

  const t = {
    dayByDay: labels?.dayByDay ?? 'Tu día',
    latestDay: labels?.latestDay ?? 'Último día',
    noResults: labels?.noWellnessData ?? labels?.noResults ?? 'Sin resultados',
    date: labels?.date ?? 'Fecha',
    restingHR: labels?.restingHR ?? labels?.restingHr ?? 'FC reposo',
    restingHRUnit: labels?.restingHRUnit ?? 'lpm',
    hrv: labels?.hrv ?? 'HRV',
    hrvUnit: labels?.hrvUnit ?? 'ms',
    sleep: labels?.sleep ?? 'Sueño',
    sleepScore: labels?.sleepScore ?? 'Sueño (score)',
    readiness: labels?.readiness ?? 'Readiness',
    motivation: labels?.motivation ?? 'Motivación',
    fatigue: labels?.fatigue ?? 'Fatiga',
    soreness: labels?.soreness ?? 'Soreness',
    steps: labels?.steps ?? 'Pasos',
    weight: labels?.weight ?? 'Peso',
    weightUnit: labels?.weightUnit ?? 'kg',
    weightUnitLb: labels?.weightUnitLb ?? 'lb',
    spO2: labels?.spO2 ?? labels?.spo2 ?? 'SpO2',
    respiration: labels?.respiration ?? 'Respiración',
    atl: labels?.atl ?? 'ATL',
    ctl: labels?.ctl ?? 'CTL',
    atlCtl: labels?.atlCtl ?? 'ATL / CTL',
    rampRate: labels?.rampRate ?? 'Ramp rate',
    pmcTitle: labels?.pmcTitle ?? 'PMC — ATL, CTL y TSB (últimos {days} días)',
    tsb: labels?.tsb ?? 'TSB (forma)',
    chartRange: labels?.chartRange ?? 'Rango de la gráfica',
    chartRange30: labels?.chartRange30 ?? '30 días',
    chartRange90: labels?.chartRange90 ?? '90 días',
    weeklySummary: labels?.weeklySummary ?? 'Resumen semanal',
    weeklyPagination: labels?.weeklyPagination ?? 'Paginación del resumen semanal',
    weeklyPageInfo:
      labels?.weeklyPageInfo ?? 'Semanas {from}–{to} de {total} · Página {page} de {pages}',
    weeklyPreviousPage: labels?.weeklyPreviousPage ?? 'Semanas anteriores',
    weeklyNextPage: labels?.weeklyNextPage ?? 'Semanas siguientes',
    daysWithDataSuffix: labels?.daysWithDataSuffix ?? 'días con datos',
    formZones: labels?.formZones ?? 'Zonas de forma',
    tsbZoneTransition: labels?.tsbZoneTransition ?? 'Transición',
    tsbZoneFresh: labels?.tsbZoneFresh ?? 'Fresco',
    tsbZoneOptimal: labels?.tsbZoneOptimal ?? 'Zona óptima',
    tsbZoneHighLoad: labels?.tsbZoneHighLoad ?? 'Carga alta',
    tsbZoneHighRisk: labels?.tsbZoneHighRisk ?? 'Alto riesgo',
    tooltipActivities: labels?.tooltipActivities ?? 'Actividades',
    tooltipMoreActivities: labels?.tooltipMoreActivities ?? '+{count} más',
    activityLoad: labels?.activityLoad ?? 'Carga',
    untitledActivity: labels?.untitledActivity ?? 'Sin título',
  }

  const tsbZoneLabels: Record<TsbZoneKey, string> = {
    transition: t.tsbZoneTransition,
    fresh: t.tsbZoneFresh,
    optimal: t.tsbZoneOptimal,
    highLoad: t.tsbZoneHighLoad,
    highRisk: t.tsbZoneHighRisk,
  }

  // Solo se reenvían las etiquetas definidas: un `undefined` explícito
  // sobrescribiría los defaults en español de Pagination al hacer spread.
  const paginationLabels: Partial<PaginationLabels> = {}
  if (labels?.previous) paginationLabels.previous = labels.previous
  if (labels?.next) paginationLabels.next = labels.next
  if (labels?.first) paginationLabels.first = labels.first
  if (labels?.last) paginationLabels.last = labels.last
  if (labels?.page) paginationLabels.page = labels.page
  if (labels?.of) paginationLabels.of = labels.of
  if (labels?.showing) paginationLabels.showing = labels.showing
  if (labels?.pageSize) paginationLabels.pageSize = labels.pageSize

  const sortedDesc = [...days].sort((a, b) => b.id.localeCompare(a.id))
  const latest: IntervalsWellnessDay | undefined = sortedDesc[0]
  const latestHrv = latest !== undefined ? hrvOf(latest) : null
  const latestSleepDuration = latest !== undefined ? formatSleepSecs(latest.sleepSecs) : MISSING

  const chartData: PmcPoint[] = [...sortedDesc]
    .slice(0, chartRange)
    .reverse()
    .map((day) => {
      const atl = day.atl ?? null
      const ctl = day.ctl ?? null
      const tsb =
        atl !== null && ctl !== null && Number.isFinite(atl) && Number.isFinite(ctl)
          ? Math.round((ctl - atl) * 10) / 10
          : null
      return { id: day.id, date: formatDate(day.id, 'short', locale), atl, ctl, tsb }
    })
  const hasChartData = chartData.some(
    (point) => point.atl !== null || point.ctl !== null || point.tsb !== null,
  )

  // Índice día → actividades para el tooltip; solo si se pasa la prop
  // (sin prop se conserva el tooltip por defecto de Recharts).
  const activitiesByDay = (() => {
    if (activities === undefined) return undefined
    const byDay = new Map<string, IntervalsActivity[]>()
    for (const activity of activities) {
      const dayId = activityDayId(activity)
      if (dayId === null) continue
      const list = byDay.get(dayId)
      if (list === undefined) byDay.set(dayId, [activity])
      else list.push(activity)
    }
    return byDay
  })()

  // Tira semanal: todas las semanas ISO (lunes–domingo) con datos, en
  // orden cronológico ascendente; se muestran paginadas de 8 en 8.
  // CTL/ATL son el último valor disponible de la
  // semana (`sortedDesc` va de más reciente a más antiguo: gana el
  // primero no nulo); rampRate es la media de la semana.
  const weekAccumulators = new Map<
    string,
    {
      ctl: number | null
      atl: number | null
      rampSum: number
      rampCount: number
      daysWithData: number
    }
  >()
  for (const day of sortedDesc) {
    const mondayId = mondayIdOf(day.id)
    if (mondayId === null) continue
    let week = weekAccumulators.get(mondayId)
    if (week === undefined) {
      week = { ctl: null, atl: null, rampSum: 0, rampCount: 0, daysWithData: 0 }
      weekAccumulators.set(mondayId, week)
    }
    week.daysWithData += 1
    if (week.ctl === null && day.ctl != null && Number.isFinite(day.ctl)) week.ctl = day.ctl
    if (week.atl === null && day.atl != null && Number.isFinite(day.atl)) week.atl = day.atl
    if (day.rampRate != null && Number.isFinite(day.rampRate)) {
      week.rampSum += day.rampRate
      week.rampCount += 1
    }
  }
  const allWeeklySummaries: WeekSummary[] = [...weekAccumulators.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([mondayId, week]) => ({
      mondayId,
      startId: mondayId,
      endId: addDaysToId(mondayId, 6),
      ctl: week.ctl,
      atl: week.atl,
      rampRateMean: week.rampCount > 0 ? week.rampSum / week.rampCount : null,
      daysWithData: week.daysWithData,
    }))
  const totalWeekPages = Math.max(1, Math.ceil(allWeeklySummaries.length / WEEKLY_PAGE_SIZE))
  // Las páginas se cuentan desde la más reciente: la página 0 (por defecto,
  // `weekPage === null`) muestra siempre las últimas 8 semanas, igual que la
  // vista anterior; las páginas siguientes van hacia atrás en el tiempo.
  const effectiveWeekPage =
    weekPage === null
      ? 0
      : Math.min(Math.max(weekPage, 0), totalWeekPages - 1)
  const weeklyPageEnd = Math.max(
    0,
    allWeeklySummaries.length - effectiveWeekPage * WEEKLY_PAGE_SIZE,
  )
  const weeklyPageStart = Math.max(0, weeklyPageEnd - WEEKLY_PAGE_SIZE)
  const pagedWeeklySummaries = allWeeklySummaries.slice(weeklyPageStart, weeklyPageEnd)
  const latestWeekMondayId = allWeeklySummaries[allWeeklySummaries.length - 1]?.mondayId
  const weeklyPageInfoText = t.weeklyPageInfo
    .replace('{from}', String(weeklyPageStart + 1))
    .replace('{to}', String(weeklyPageEnd))
    .replace('{total}', String(allWeeklySummaries.length))
    .replace('{page}', String(effectiveWeekPage + 1))
    .replace('{pages}', String(totalWeekPages))

  const totalPages = Math.max(1, Math.ceil(sortedDesc.length / PAGE_SIZE))
  const currentPage = Math.min(Math.max(page, 0), totalPages - 1)
  const pageDays = sortedDesc.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)

  const kpis: Array<{
    key: string
    icon: LucideIcon
    iconGradient: string
    accent: string
    title: string
    value: string
    description?: string
  }> = [
    {
      key: 'restingHR',
      icon: HeartPulse,
      iconGradient: 'from-red-500 to-red-600',
      accent: 'text-red-600',
      title: t.restingHR,
      value: formatNumber(latest?.restingHR, 0, locale),
      description: latest?.restingHR != null ? t.restingHRUnit : undefined,
    },
    {
      key: 'hrv',
      icon: Activity,
      iconGradient: 'from-violet-500 to-violet-600',
      accent: 'text-violet-600',
      title: t.hrv,
      value: formatAuto(latestHrv, locale),
      description: latestHrv !== null ? t.hrvUnit : undefined,
    },
    {
      key: 'sleepScore',
      icon: Moon,
      iconGradient: 'from-indigo-500 to-indigo-600',
      accent: 'text-indigo-600',
      title: t.sleepScore,
      value: formatNumber(latest?.sleepScore, 0, locale),
      description: latestSleepDuration !== MISSING ? latestSleepDuration : undefined,
    },
    {
      key: 'readiness',
      icon: BatteryCharging,
      iconGradient: 'from-emerald-500 to-emerald-600',
      accent: 'text-emerald-600',
      title: t.readiness,
      value: formatNumber(latest?.readiness, 0, locale),
    },
    {
      key: 'atlCtl',
      icon: TrendingUp,
      iconGradient: 'from-blue-500 to-blue-600',
      accent: 'text-blue-600',
      title: t.atlCtl,
      value: `${formatAuto(latest?.atl, locale)} / ${formatAuto(latest?.ctl, locale)}`,
      description:
        latest?.rampRate != null
          ? `${t.rampRate}: ${formatNumber(latest.rampRate, 1, locale)}`
          : undefined,
    },
    {
      key: 'steps',
      icon: Footprints,
      iconGradient: 'from-cyan-500 to-cyan-600',
      accent: 'text-cyan-600',
      title: t.steps,
      value: formatNumber(latest?.steps, 0, locale),
    },
    {
      key: 'weight',
      icon: Scale,
      iconGradient: 'from-amber-500 to-amber-600',
      accent: 'text-amber-600',
      title: t.weight,
      value: (() => {
        const displayWeight = convertWeight(latest?.weight, units)
        if (displayWeight === null) return MISSING
        const unit = displayWeight.unit === 'lb' ? t.weightUnitLb : t.weightUnit
        return `${formatNumber(displayWeight.value, 1, locale)} ${unit}`
      })(),
    },
  ]

  const columns: Array<{
    key: string
    label: string
    render: (day: IntervalsWellnessDay) => string
    cellClassName?: string
  }> = [
    {
      key: 'date',
      label: t.date,
      render: (day) => formatDate(day.id, 'long', locale),
      cellClassName: 'font-medium text-slate-900',
    },
    {
      key: 'restingHR',
      label: t.restingHR,
      render: (day) => formatNumber(day.restingHR, 0, locale),
    },
    { key: 'hrv', label: t.hrv, render: (day) => formatAuto(hrvOf(day), locale) },
    { key: 'sleep', label: t.sleep, render: (day) => formatSleepCell(day, locale) },
    { key: 'readiness', label: t.readiness, render: (day) => formatAuto(day.readiness, locale) },
    { key: 'motivation', label: t.motivation, render: (day) => formatAuto(day.motivation, locale) },
    { key: 'fatigue', label: t.fatigue, render: (day) => formatAuto(day.fatigue, locale) },
    { key: 'soreness', label: t.soreness, render: (day) => formatAuto(day.soreness, locale) },
    { key: 'steps', label: t.steps, render: (day) => formatNumber(day.steps, 0, locale) },
    {
      key: 'weight',
      label: t.weight,
      // En métrico la celda queda sin sufijo, como históricamente; en
      // imperial se convierte a lb y se añade el sufijo para no mostrar
      // un número ambiguo bajo el mismo encabezado "Peso".
      render: (day) => {
        const displayWeight = convertWeight(day.weight, units)
        if (displayWeight === null) return MISSING
        const formatted = formatNumber(displayWeight.value, 1, locale)
        return displayWeight.unit === 'lb' ? `${formatted} ${t.weightUnitLb}` : formatted
      },
    },
    { key: 'spO2', label: t.spO2, render: (day) => formatNumber(day.spO2, 0, locale) },
    {
      key: 'respiration',
      label: t.respiration,
      render: (day) => formatAuto(day.respiration, locale),
    },
    { key: 'atl', label: t.atl, render: (day) => formatNumber(day.atl, 1, locale) },
    { key: 'ctl', label: t.ctl, render: (day) => formatNumber(day.ctl, 1, locale) },
    { key: 'rampRate', label: t.rampRate, render: (day) => formatNumber(day.rampRate, 1, locale) },
  ]

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold text-gray-900">{t.dayByDay}</h3>
        {latest !== undefined && (
          <p className="text-sm text-slate-600">
            {t.latestDay}: {formatDate(latest.id, 'long', locale)}
          </p>
        )}
      </div>

      <div className="flex flex-wrap justify-center gap-4 sm:gap-6">
        {kpis.map((kpi) => (
          <StatCard
            key={kpi.key}
            icon={kpi.icon}
            iconGradient={kpi.iconGradient}
            accent={kpi.accent}
            title={kpi.title}
            value={kpi.value}
            description={kpi.description}
          />
        ))}
      </div>

      <ChartCard
        icon={TrendingUp}
        iconGradient="from-blue-500 to-indigo-600"
        title={t.pmcTitle.replace('{days}', String(chartRange))}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <ul aria-label={t.formZones} className="flex flex-wrap items-center gap-1.5">
            {TSB_ZONE_BANDS.map((zone) => (
              <li
                key={zone.key}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/70 px-2 py-0.5 text-[11px] font-medium text-slate-600"
              >
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-[4px] border border-slate-300/60"
                  style={{ backgroundColor: `${seriesColor(zone.colorIndex)}2E` }}
                />
                {tsbZoneLabels[zone.key]}
              </li>
            ))}
          </ul>
          <div
            role="group"
            aria-label={t.chartRange}
            className="flex rounded-full border border-slate-200 bg-white/70 p-0.5"
          >
            {CHART_RANGE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={chartRange === option}
                onClick={() => setChartRange(option)}
                className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${
                  chartRange === option
                    ? 'bg-blue-600 text-white shadow-sm hover:bg-blue-700'
                    : 'text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                }`}
              >
                {option === 30 ? t.chartRange30 : t.chartRange90}
              </button>
            ))}
          </div>
        </div>
        {hasChartData ? (
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={chartData} margin={{ top: 8, right: 24, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray={CHART_GRID_DASH} stroke={CHART_GRID_STROKE} />
              <XAxis dataKey="date" tick={CHART_TICK_STYLE} tickLine={false} minTickGap={32} />
              <YAxis yAxisId="load" tick={CHART_TICK_STYLE} tickLine={false} width={36} />
              <YAxis
                yAxisId="tsb"
                orientation="right"
                domain={['dataMin', 'dataMax']}
                tick={CHART_TICK_STYLE}
                tickLine={false}
                width={36}
              />
              {activitiesByDay !== undefined ? (
                <Tooltip
                  content={
                    <PmcTooltip
                      locale={locale}
                      labels={{
                        atl: t.atl,
                        ctl: t.ctl,
                        tsb: t.tsb,
                        activities: t.tooltipActivities,
                        moreActivities: t.tooltipMoreActivities,
                        load: t.activityLoad,
                        untitled: t.untitledActivity,
                      }}
                      activitiesByDay={activitiesByDay}
                    />
                  }
                />
              ) : (
                <Tooltip
                  contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                  itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                  labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                />
              )}
              <Legend wrapperStyle={{ paddingTop: '12px', fontSize: '13px' }} />
              {/* Bandas de forma: sin x1/x2 la banda cubre todo el ancho;
                  ifOverflow="hidden" recorta a la zona de dibujo en vez de
                  descartar la banda si un corte queda fuera del dominio. */}
              {TSB_ZONE_BANDS.map((zone) => (
                <ReferenceArea
                  key={zone.key}
                  yAxisId="tsb"
                  y1={zone.y1}
                  y2={zone.y2}
                  fill={seriesColor(zone.colorIndex)}
                  fillOpacity={0.08}
                  stroke="none"
                  ifOverflow="hidden"
                  zIndex={0}
                />
              ))}
              <ReferenceLine
                yAxisId="tsb"
                y={0}
                stroke={seriesColor(2)}
                strokeOpacity={0.6}
                strokeDasharray="4 4"
              />
              <Area
                yAxisId="tsb"
                type="monotone"
                dataKey="tsb"
                name={t.tsb}
                stroke={seriesColor(2)}
                strokeWidth={2}
                fill={seriesColor(2)}
                fillOpacity={0.16}
                dot={false}
                activeDot={{ r: 4 }}
                connectNulls={false}
              />
              <Line
                yAxisId="load"
                type="monotone"
                dataKey="atl"
                name={t.atl}
                stroke={seriesColor(0)}
                strokeWidth={2.5}
                dot={chartRange === 90 ? false : { r: 2, strokeWidth: 1 }}
                activeDot={{ r: 4 }}
                connectNulls={false}
              />
              <Line
                yAxisId="load"
                type="monotone"
                dataKey="ctl"
                name={t.ctl}
                stroke={seriesColor(1)}
                strokeWidth={2.5}
                dot={chartRange === 90 ? false : { r: 2, strokeWidth: 1 }}
                activeDot={{ r: 4 }}
                connectNulls={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <p className="py-8 text-center text-sm text-slate-500">{t.noResults}</p>
        )}
      </ChartCard>

      {allWeeklySummaries.length > 0 && (
        <section
          aria-label={t.weeklySummary}
          className="rounded-2xl border border-gray-200/50 bg-white/90 p-4 shadow-lg backdrop-blur-xl sm:rounded-3xl"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h4 className="text-sm font-semibold text-slate-800">{t.weeklySummary}</h4>
            {totalWeekPages > 1 && (
              <nav
                aria-label={t.weeklyPagination}
                className="flex flex-wrap items-center gap-2"
              >
                <button
                  type="button"
                  aria-label={t.weeklyPreviousPage}
                  title={t.weeklyPreviousPage}
                  disabled={effectiveWeekPage >= totalWeekPages - 1}
                  onClick={() => setWeekPage(Math.min(totalWeekPages - 1, effectiveWeekPage + 1))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                </button>
                <span aria-live="polite" className="text-xs text-slate-600 tabular-nums">
                  {weeklyPageInfoText}
                </span>
                <button
                  type="button"
                  aria-label={t.weeklyNextPage}
                  title={t.weeklyNextPage}
                  disabled={effectiveWeekPage === 0}
                  onClick={() => setWeekPage(Math.max(0, effectiveWeekPage - 1))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronRight aria-hidden="true" className="h-4 w-4" />
                </button>
              </nav>
            )}
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {pagedWeeklySummaries.map((week) => {
              const isLatestWeek = week.mondayId === latestWeekMondayId
              return (
                <article
                  key={week.mondayId}
                  className={`min-w-[190px] flex-1 rounded-2xl border p-3 ${
                    isLatestWeek
                      ? 'border-blue-300 bg-blue-50/70'
                      : 'border-slate-200/70 bg-slate-50/70'
                  }`}
                >
                  <p className="text-sm leading-snug font-semibold text-slate-800">
                    {formatDate(week.startId, 'long', locale)} –{' '}
                    {formatDate(week.endId, 'long', locale)}
                  </p>
                  <div className="mt-2 space-y-1 text-sm text-slate-600">
                    <p className="flex items-baseline justify-between gap-2">
                      <span>{t.ctl}</span>
                      <span className="font-medium text-slate-800 tabular-nums">
                        {formatNumber(week.ctl, 1, locale)}
                      </span>
                    </p>
                    <p className="flex items-baseline justify-between gap-2">
                      <span>{t.atl}</span>
                      <span className="font-medium text-slate-800 tabular-nums">
                        {formatNumber(week.atl, 1, locale)}
                      </span>
                    </p>
                    <p className="flex items-baseline justify-between gap-2">
                      <span>{t.rampRate}</span>
                      <span className="font-medium text-slate-800 tabular-nums">
                        {formatNumber(week.rampRateMean, 1, locale)}
                      </span>
                    </p>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    {formatNumber(week.daysWithData, 0, locale)} {t.daysWithDataSuffix}
                  </p>
                </article>
              )
            })}
          </div>
        </section>
      )}

      <div className="bg-white/90 backdrop-blur-xl border border-gray-200/50 rounded-2xl sm:rounded-3xl shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-200/70 bg-slate-50/70">
                {columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className="px-4 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap text-slate-600"
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageDays.length > 0 ? (
                pageDays.map((day) => (
                  <tr
                    key={day.id}
                    className="border-b border-slate-100 transition-colors last:border-b-0 hover:bg-blue-50/50"
                  >
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={`px-4 py-3 text-sm whitespace-nowrap text-slate-700 tabular-nums ${column.cellClassName ?? ''}`}
                      >
                        {column.render(day)}
                      </td>
                    ))}
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-4 py-10 text-center text-sm text-slate-500"
                  >
                    {t.noResults}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-200/70 px-4 py-3">
          <Pagination
            page={currentPage}
            pageSize={PAGE_SIZE}
            totalItems={sortedDesc.length}
            onPageChange={(newPage) =>
              setPage(Math.min(Math.max(0, newPage), totalPages - 1))
            }
            labels={paginationLabels}
          />
        </div>
      </div>
    </section>
  )
}
