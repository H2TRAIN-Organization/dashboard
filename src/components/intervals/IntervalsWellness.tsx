'use client'

import { useState } from 'react'
import {
  Activity,
  BatteryCharging,
  Footprints,
  HeartPulse,
  Moon,
  Scale,
  TrendingUp,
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
import type { IntervalsLabels, IntervalsWellnessDay } from '@/lib/intervals/types'
import { convertWeight, METRIC_UNITS } from '@/lib/intervals/units'
import type { IntervalsUnits } from '@/lib/intervals/units'

const PAGE_SIZE = 15
const CHART_DAYS = 30
const MISSING = '—'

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
  atlVsCtl?: string
  rampRate?: string
  latestDay?: string
}

export interface IntervalsWellnessProps {
  days: IntervalsWellnessDay[]
  labels?: Partial<IntervalsLabels> & IntervalsWellnessLabels
  /**
   * Unidades de visualización (T32). Por defecto `METRIC_UNITS`: la API
   * da el peso en kg y, sin prop, se pinta tal cual (salida histórica).
   */
  units?: IntervalsUnits
}

interface AtlCtlPoint {
  date: string
  atl: number | null
  ctl: number | null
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

/** Segundos de sueño a `h:mm` (p. ej. 27000 → "7:30"). */
function formatSleepSecs(secs: number | null | undefined): string {
  if (secs === null || secs === undefined || !Number.isFinite(secs) || secs < 0) return MISSING
  const totalMinutes = Math.round(secs / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${hours}:${String(minutes).padStart(2, '0')}`
}

function formatSleepCell(day: IntervalsWellnessDay, locale: string): string {
  const parts: string[] = []
  const score = formatNumber(day.sleepScore, 0, locale)
  if (score !== MISSING) parts.push(score)
  const duration = formatSleepSecs(day.sleepSecs)
  if (duration !== MISSING) parts.push(duration)
  return parts.length > 0 ? parts.join(' · ') : MISSING
}

function formatDate(id: string, style: 'long' | 'short', locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(id)
  if (match === null) return id
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (Number.isNaN(date.getTime())) return id
  return date.toLocaleDateString(
    locale,
    style === 'long'
      ? { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }
      : { day: '2-digit', month: '2-digit', timeZone: 'UTC' },
  )
}

function hrvOf(day: IntervalsWellnessDay): number | null {
  return day.hrv ?? day.hrvSDNN ?? null
}

/**
 * Bloque "Tu día" (wellness): KPIs del último día disponible, gráfica
 * ATL vs CTL de los últimos 30 días recibidos y tabla diaria paginada
 * (15 días por página, más recientes primero). Los valores ausentes se
 * muestran como "—".
 */
export default function IntervalsWellness({ days, labels, units = METRIC_UNITS }: IntervalsWellnessProps) {
  // Página en base 0, como espera `Pagination` (0 = primera página).
  const [page, setPage] = useState(0)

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
    atlVsCtl: labels?.atlVsCtl ?? 'ATL vs CTL (últimos 30 días)',
    rampRate: labels?.rampRate ?? 'Ramp rate',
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

  const chartData: AtlCtlPoint[] = [...sortedDesc]
    .slice(0, CHART_DAYS)
    .reverse()
    .map((day) => ({
      date: formatDate(day.id, 'short', locale),
      atl: day.atl ?? null,
      ctl: day.ctl ?? null,
    }))
  const hasChartData = chartData.some((point) => point.atl !== null || point.ctl !== null)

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
        title={t.atlVsCtl}
      >
        {hasChartData ? (
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray={CHART_GRID_DASH} stroke={CHART_GRID_STROKE} />
              <XAxis dataKey="date" tick={CHART_TICK_STYLE} tickLine={false} />
              <YAxis tick={CHART_TICK_STYLE} tickLine={false} width={36} />
              <Tooltip
                contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                labelStyle={CHART_TOOLTIP_LABEL_STYLE}
              />
              <Legend wrapperStyle={{ paddingTop: '12px', fontSize: '13px' }} />
              <Line
                type="monotone"
                dataKey="atl"
                name={t.atl}
                stroke={seriesColor(0)}
                strokeWidth={2.5}
                dot={{ r: 2, strokeWidth: 1 }}
                activeDot={{ r: 4 }}
                connectNulls={false}
              />
              <Line
                type="monotone"
                dataKey="ctl"
                name={t.ctl}
                stroke={seriesColor(1)}
                strokeWidth={2.5}
                dot={{ r: 2, strokeWidth: 1 }}
                activeDot={{ r: 4 }}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <p className="py-8 text-center text-sm text-slate-500">{t.noResults}</p>
        )}
      </ChartCard>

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
