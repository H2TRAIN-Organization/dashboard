'use client'

import { useState } from 'react'
import {
  Activity,
  CalendarDays,
  Clock,
  Dumbbell,
  Flame,
  Gauge,
  HeartPulse,
  Mountain,
  Route,
  TrendingUp,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { ActivityTypeIcon } from '@/components/intervals/activity-type-icons'
import type { IntervalsActivity, IntervalsAthlete } from '@/lib/intervals/types'
import { METRIC_UNITS, metersToKmOrMi } from '@/lib/intervals/units'
import type { IntervalsUnits } from '@/lib/intervals/units'

const MISSING = '—'
const CARD_CLASS =
  'rounded-2xl border border-gray-200/50 bg-white/90 shadow-lg backdrop-blur-xl sm:rounded-3xl'

/** Paleta de zonas (misma familia que el detalle de actividades). */
const ZONE_BAR_CLASSES = [
  'bg-blue-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-orange-500',
  'bg-red-500',
  'bg-violet-500',
  'bg-cyan-500',
  'bg-pink-500',
] as const

/**
 * Etiquetas propias de la vista "Totals". El contrato de etiquetas no fija
 * claves de totales en `IntervalsLabels`, así que se aceptan como extensión
 * propia con defaults en español.
 */
export interface IntervalsTotalsLabels {
  locale?: string
  title?: string
  filtersLabel?: string
  filterAll?: string
  filterIndoor?: string
  filterOutdoor?: string
  filterCommute?: string
  /** Plantilla con `{count}` (p. ej. «{count} actividades»). */
  filteredCount?: string
  kpiActivities?: string
  kpiActiveDays?: string
  kpiDistance?: string
  kpiMovingTime?: string
  kpiElevation?: string
  kpiTrainingLoad?: string
  kpiCalories?: string
  kpiWork?: string
  kpiWeightLifted?: string
  bySportTitle?: string
  sportColumn?: string
  activitiesColumn?: string
  distanceColumn?: string
  timeColumn?: string
  loadColumn?: string
  noActivities?: string
  unknownSport?: string
  hrZonesTitle?: string
  powerZonesTitle?: string
  noZoneData?: string
  totalLabel?: string
  zonePrefix?: string
  elevationUnit?: string
  caloriesUnit?: string
  workUnit?: string
  weightLiftedUnit?: string
  intensityTitle?: string
  intensityEmpty?: string
  intensityLow?: string
  intensityModerate?: string
  intensityHigh?: string
  intensityBasedOnHr?: string
  intensityBasedOnPower?: string
  intensityPolarized?: string
  intensityPyramidal?: string
  intensityThreshold?: string
  intensityHIIT?: string
  intensityPolarizedDesc?: string
  intensityPyramidalDesc?: string
  intensityThresholdDesc?: string
  intensityHIITDesc?: string
  intensityCurrent?: string
}

export interface IntervalsTotalsProps {
  activities: IntervalsActivity[]
  athlete: IntervalsAthlete
  units?: IntervalsUnits
  labels?: Partial<IntervalsTotalsLabels>
}

type TotalsFilter = 'all' | 'indoor' | 'outdoor' | 'commute'
type IntensityKind = 'polarized' | 'pyramidal' | 'threshold' | 'hiit'

interface PowerZoneEntry {
  id: string
  secs: number
}

interface SportSummary {
  typeLabel: string
  typeForIcon: string | undefined
  count: number
  distanceMeters: number | null
  movingSecs: number | null
  load: number | null
}

interface IntensitySplit {
  low: number
  moderate: number
  high: number
  total: number
  source: 'hr' | 'power'
}

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Lee un campo numérico extra de la actividad (la API lo expone por el
 * índice abierto de `IntervalsActivity`). Devuelve `null` si falta o no
 * es un número finito.
 */
function numField(activity: IntervalsActivity, key: string): number | null {
  const value: unknown = activity[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function isTrueField(activity: IntervalsActivity, key: string): boolean {
  return activity[key] === true
}

/** Suma de un campo numérico; `null` si ninguna actividad lo aporta. */
function sumNullableField(
  activities: IntervalsActivity[],
  key: string,
): number | null {
  let total = 0
  let hasValue = false
  for (const activity of activities) {
    const value = numField(activity, key)
    if (value !== null) {
      total += value
      hasValue = true
    }
  }
  return hasValue ? total : null
}

function normalizeTypeKey(type: string | null | undefined): string {
  return (type ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * Indoor: `trainer === true` o tipo `Virtual*` (VirtualRide, VirtualRun…).
 * `WeightTraining` también cuenta como indoor aunque falte el flag,
 * porque esa sesión siempre se hace en interior.
 */
function isIndoorActivity(activity: IntervalsActivity): boolean {
  if (isTrueField(activity, 'trainer')) return true
  const key = normalizeTypeKey(activity.type)
  return key.startsWith('virtual') || key === 'weighttraining'
}

function dayKeyOf(activity: IntervalsActivity): string | null {
  const raw = activity.start_date_local ?? activity.start_date
  if (!raw) return null
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim())
  return match ? match[1] : null
}

function formatNumber(
  value: number | null | undefined,
  fractionDigits: number,
  locale: string,
): string {
  if (!isFiniteNumber(value)) return MISSING
  return value.toLocaleString(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })
}

function formatAuto(value: number | null | undefined, locale: string): string {
  if (!isFiniteNumber(value)) return MISSING
  return formatNumber(value, Number.isInteger(value) ? 0 : 1, locale)
}

function formatPercent(
  secs: number,
  total: number,
  locale: string,
): string {
  if (total <= 0) return formatNumber(0, 1, locale) + ' %'
  return formatNumber((secs / total) * 100, 1, locale) + ' %'
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** Segundos totales → `h:mm` (horas sin tope, p. ej. 5400 → "1:30"). */
function formatMovingTime(secs: number | null | undefined): string {
  if (!isFiniteNumber(secs) || secs < 0) return MISSING
  const totalMinutes = Math.round(secs / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${hours}:${pad2(minutes)}`
}

/** Segundos totales → `Xh Ym` (p. ej. 5400 → "1h 30m"). */
function formatMovingTimeAlt(secs: number | null | undefined): string | null {
  if (!isFiniteNumber(secs) || secs < 0) return null
  const totalMinutes = Math.round(secs / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`
}

/** Como en el detalle de actividades: `h:mm:ss` si llega a 1 h, si no `m:ss`. */
function formatZoneTime(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds)
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return `${hours}:${pad2(minutes)}:${pad2(seconds % 60)}`
  }
  return `${Math.floor(seconds / 60)}:${pad2(seconds % 60)}`
}

/**
 * Distancia en metros (API) → km o mi según `units`, vía
 * `metersToKmOrMi`, con decimales según magnitud (2 por debajo de
 * 100, 1 hasta 1000 y 0 desde ahí).
 */
function formatDistance(
  meters: number | null | undefined,
  units: IntervalsUnits,
  locale: string,
): string {
  const converted = metersToKmOrMi(meters, units)
  if (converted === null) return MISSING
  const fractionDigits =
    converted.value >= 1000 ? 0 : converted.value >= 100 ? 1 : 2
  return `${formatNumber(converted.value, fractionDigits, locale)} ${converted.unit}`
}

/** Segundos de una entrada de zona: número directo u objeto con secs/time/value. */
function secsFromZoneEntry(entry: unknown): number {
  if (typeof entry === 'number') {
    return Number.isFinite(entry) && entry > 0 ? entry : 0
  }
  if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
    const record = entry as Record<string, unknown>
    for (const key of ['secs', 'seconds', 'time_secs', 'time', 'value']) {
      const value = record[key]
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return value
      }
    }
  }
  return 0
}

function parseZoneSeconds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return []
  return raw.map((entry) => secsFromZoneEntry(entry))
}

/**
 * Tiempos por zona de FC de una actividad. Fuente principal:
 * `icu_hr_zone_times` (array por índice, 3 o 7 posiciones según la
 * actividad); si falta, se usa `icu_hr_zones` (mismo formato, campo de
 * los datos tipados actuales).
 */
function hrZoneTimesFor(activity: IntervalsActivity): number[] {
  const primary = parseZoneSeconds(activity['icu_hr_zone_times'])
  if (primary.length > 0) return primary
  return parseZoneSeconds(activity.icu_hr_zones)
}

/** Agrega `icu_hr_zone_times` por índice recortando ceros finales. */
function aggregateHrZones(activities: IntervalsActivity[]): number[] {
  const totals: number[] = []
  for (const activity of activities) {
    hrZoneTimesFor(activity).forEach((secs, index) => {
      totals[index] = (totals[index] ?? 0) + secs
    })
  }
  while (totals.length > 0 && (totals[totals.length - 1] ?? 0) <= 0) {
    totals.pop()
  }
  return totals
}

const POWER_ZONE_IDS = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'Z7', 'SS'] as const

function powerZoneOrder(id: string): number {
  const numeric = POWER_ZONE_IDS.indexOf(id as (typeof POWER_ZONE_IDS)[number])
  if (numeric >= 0) return numeric
  const match = /^Z(\d+)$/.exec(id)
  return match ? Number(match[1]) : 100
}

/**
 * Zonas de potencia de una actividad desde `icu_zone_times`, que puede
 * venir como objetos `{ id: 'Z1'..'Z7' | 'SS', secs }` o como array
 * numérico por índice. Sin `icu_zone_times` se cae a `icu_power_zones`.
 */
function powerZoneEntriesFor(activity: IntervalsActivity): PowerZoneEntry[] {
  const raw: unknown = activity['icu_zone_times']
  const entries: PowerZoneEntry[] = []
  if (Array.isArray(raw) && raw.length > 0) {
    raw.forEach((entry, index) => {
      const secs = secsFromZoneEntry(entry)
      if (secs <= 0) return
      if (typeof entry === 'number') {
        entries.push({ id: `Z${index + 1}`, secs })
        return
      }
      if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
        const record = entry as Record<string, unknown>
        const idRaw = record['id'] ?? record['zone'] ?? record['name']
        const id =
          typeof idRaw === 'string' && idRaw.trim()
            ? idRaw.trim().toUpperCase()
            : typeof idRaw === 'number' && Number.isFinite(idRaw)
              ? `Z${idRaw}`
              : `Z${index + 1}`
        entries.push({ id, secs })
      }
    })
    if (entries.length > 0) return entries
  }

  return parseZoneSeconds(activity.icu_power_zones).flatMap((secs, index) =>
    secs > 0 ? [{ id: `Z${index + 1}`, secs }] : [],
  )
}

/** Suma `icu_zone_times` agrupando por id, en orden Z1..Z7 y SS al final. */
function aggregatePowerZones(activities: IntervalsActivity[]): PowerZoneEntry[] {
  const byId = new Map<string, number>()
  for (const activity of activities) {
    for (const entry of powerZoneEntriesFor(activity)) {
      byId.set(entry.id, (byId.get(entry.id) ?? 0) + entry.secs)
    }
  }
  return [...byId.entries()]
    .filter(([, secs]) => secs > 0)
    .map(([id, secs]) => ({ id, secs }))
    .sort((a, b) => {
      const diff = powerZoneOrder(a.id) - powerZoneOrder(b.id)
      return diff !== 0 ? diff : a.id.localeCompare(b.id)
    })
}

/**
 * Reparto de zonas en baja/moderada/alta según el número de zonas:
 * 3 zonas → Z1 baja, Z2 moderada, Z3 alta; 7 → Z1-2 baja, Z3-4 moderada,
 * Z5-7 alta. Intermedios habituales: 5 → 2/1/2 y 4 → 1/2/1; el resto,
 * tercios con el resto en la franja moderada.
 */
function zoneBuckets(count: number): { low: number; moderate: number; high: number } {
  switch (count) {
    case 0:
      return { low: 0, moderate: 0, high: 0 }
    case 1:
      return { low: 1, moderate: 0, high: 0 }
    case 2:
      return { low: 1, moderate: 0, high: 1 }
    case 3:
      return { low: 1, moderate: 1, high: 1 }
    case 4:
      return { low: 1, moderate: 2, high: 1 }
    case 5:
      return { low: 2, moderate: 1, high: 2 }
    case 6:
      return { low: 2, moderate: 2, high: 2 }
    case 7:
      return { low: 2, moderate: 2, high: 3 }
    default: {
      const low = Math.max(1, Math.floor(count / 3))
      const high = Math.max(1, Math.floor(count / 3))
      return { low, moderate: Math.max(0, count - low - high), high }
    }
  }
}

function splitZoneSeconds(values: number[]): {
  low: number
  moderate: number
  high: number
} {
  const buckets = zoneBuckets(values.length)
  let low = 0
  let moderate = 0
  let high = 0
  values.forEach((secs, index) => {
    if (index < buckets.low) low += secs
    else if (index < buckets.low + buckets.moderate) moderate += secs
    else high += secs
  })
  return { low, moderate, high }
}

/**
 * Reglas de clasificación (porcentajes sobre el tiempo en zonas):
 * HIIT si alta ≥ 25 %; Polarized si baja ≥ 75 %, alta ≥ 10 % y moderada
 * ≤ 15 %; Pyramidal si baja ≥ moderada ≥ alta; Threshold en otro caso.
 */
function classifyIntensity(
  lowPct: number,
  moderatePct: number,
  highPct: number,
): IntensityKind {
  if (highPct >= 25) return 'hiit'
  if (lowPct >= 75 && highPct >= 10 && moderatePct <= 15) return 'polarized'
  if (lowPct >= moderatePct && moderatePct >= highPct) return 'pyramidal'
  return 'threshold'
}

/**
 * Intensidad desde las zonas de FC; sin datos de FC se deriva de las
 * zonas de potencia (`icu_zone_times`): Z1-2 y SS cuentan según el
 * reparto por número de zonas numéricas, con SS sumando a la alta.
 */
function intensitySplitFrom(
  hrTotals: number[],
  powerEntries: PowerZoneEntry[],
): IntensitySplit | null {
  const hrTotal = hrTotals.reduce((sum, secs) => sum + secs, 0)
  if (hrTotal > 0) {
    return { ...splitZoneSeconds(hrTotals), total: hrTotal, source: 'hr' }
  }

  const powerTotal = powerEntries.reduce((sum, entry) => sum + entry.secs, 0)
  if (powerTotal > 0) {
    const numeric = powerEntries.filter((entry) => /^Z\d+$/.test(entry.id))
    const sprintSecs = powerEntries
      .filter((entry) => entry.id === 'SS')
      .reduce((sum, entry) => sum + entry.secs, 0)
    if (numeric.length === 0) {
      return {
        low: 0,
        moderate: 0,
        high: sprintSecs,
        total: powerTotal,
        source: 'power',
      }
    }
    const split = splitZoneSeconds(numeric.map((entry) => entry.secs))
    return {
      low: split.low,
      moderate: split.moderate,
      high: split.high + sprintSecs,
      total: powerTotal,
      source: 'power',
    }
  }

  return null
}

function summarizeSports(
  activities: IntervalsActivity[],
  unknownLabel: string,
  locale: string,
): SportSummary[] {
  const groups = new Map<
    string,
    {
      typeLabel: string
      typeForIcon: string | undefined
      count: number
      distanceMeters: number | null
      movingSecs: number | null
      load: number | null
    }
  >()

  for (const activity of activities) {
    const trimmed = activity.type?.trim() ?? ''
    const key = trimmed || '__unknown__'
    let group = groups.get(key)
    if (group === undefined) {
      group = {
        typeLabel: trimmed || unknownLabel,
        typeForIcon: trimmed || undefined,
        count: 0,
        distanceMeters: null,
        movingSecs: null,
        load: null,
      }
      groups.set(key, group)
    }
    group.count += 1
    const distance = numField(activity, 'distance')
    if (distance !== null) {
      group.distanceMeters = (group.distanceMeters ?? 0) + distance
    }
    const moving = numField(activity, 'moving_time')
    if (moving !== null) {
      group.movingSecs = (group.movingSecs ?? 0) + moving
    }
    const load = numField(activity, 'icu_training_load')
    if (load !== null) {
      group.load = (group.load ?? 0) + load
    }
  }

  return [...groups.values()].sort((a, b) => {
    const timeDiff = (b.movingSecs ?? -1) - (a.movingSecs ?? -1)
    if (timeDiff !== 0) return timeDiff
    return a.typeLabel.localeCompare(b.typeLabel, locale)
  })
}

function KpiCard({
  icon: Icon,
  iconGradient,
  accent,
  title,
  value,
  description,
}: {
  icon: LucideIcon
  iconGradient: string
  accent: string
  title: string
  value: string
  description?: string
}) {
  return (
    <div
      className={`${CARD_CLASS} p-3 shadow-lg sm:p-4`}
    >
      <div className="flex items-center gap-2.5">
        <div
          className={`shrink-0 rounded-xl bg-gradient-to-br p-2 shadow-md ${iconGradient}`}
        >
          <Icon className="size-5 text-white" aria-hidden="true" />
        </div>
        <p className="text-xs leading-tight font-semibold tracking-wide text-slate-500 uppercase">
          {title}
        </p>
      </div>
      <p className={`mt-2 text-xl font-bold tabular-nums sm:text-2xl ${accent}`}>
        {value}
      </p>
      {description !== undefined && (
        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{description}</p>
      )}
    </div>
  )
}

function ZoneSummary({
  icon: Icon,
  iconGradient,
  title,
  entries,
  locale,
  noDataLabel,
  totalLabel,
}: {
  icon: LucideIcon
  iconGradient: string
  title: string
  entries: Array<{ id: string; secs: number }>
  locale: string
  noDataLabel: string
  totalLabel: string
}) {
  const total = entries.reduce((sum, entry) => sum + entry.secs, 0)
  const hasData = total > 0

  return (
    <section className={`${CARD_CLASS} p-4 sm:p-6`} aria-label={title}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center text-base font-semibold text-slate-800">
          <span
            className={`mr-3 rounded-lg bg-gradient-to-br p-2 ${iconGradient}`}
          >
            <Icon className="size-5 text-white" aria-hidden="true" />
          </span>
          {title}
        </h3>
        {hasData && (
          <p className="text-sm text-slate-600 tabular-nums">
            {totalLabel}: {formatZoneTime(total)}
          </p>
        )}
      </div>

      {hasData ? (
        <div>
          <div
            className="mb-4 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-200/80"
            role="img"
            aria-label={title}
          >
            {entries.map((entry, index) => (
              <div
                key={entry.id}
                className={`h-full ${ZONE_BAR_CLASSES[index % ZONE_BAR_CLASSES.length]}`}
                style={{
                  width: `${Math.min(100, Math.max(0, (entry.secs / total) * 100))}%`,
                }}
              />
            ))}
          </div>
          <ul className="space-y-1.5">
            {entries.map((entry, index) => (
              <li
                key={entry.id}
                className="flex items-center gap-2 text-sm text-slate-700"
              >
                <span
                  aria-hidden="true"
                  className={`size-2.5 shrink-0 rounded-full ${ZONE_BAR_CLASSES[index % ZONE_BAR_CLASSES.length]}`}
                />
                <span className="w-10 shrink-0 font-medium text-slate-800">
                  {entry.id}
                </span>
                <span className="ml-auto tabular-nums">
                  {formatZoneTime(entry.secs)}
                </span>
                <span className="w-16 text-right text-slate-500 tabular-nums">
                  {formatPercent(entry.secs, total, locale)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-slate-500">{noDataLabel}</p>
      )}
    </section>
  )
}

/**
 * Totales agregados de las actividades de Intervals: filtros indoor /
 * outdoor / commute, KPIs de volumen y carga, desglose por deporte,
 * tiempo en zonas de FC y potencia e clasificación de intensidad
 * (Polarized / Pyramidal / Threshold / HIIT). Las unidades de
 * distancia respetan `units` (por defecto `METRIC_UNITS`).
 */
export function IntervalsTotals({
  activities,
  athlete,
  units = METRIC_UNITS,
  labels,
}: IntervalsTotalsProps) {
  const [filter, setFilter] = useState<TotalsFilter>('all')

  const locale = labels?.locale ?? 'es-ES'

  const t = {
    title: labels?.title ?? 'Totales',
    filtersLabel: labels?.filtersLabel ?? 'Filtro',
    filterAll: labels?.filterAll ?? 'Todo',
    filterIndoor: labels?.filterIndoor ?? 'Indoor',
    filterOutdoor: labels?.filterOutdoor ?? 'Outdoor',
    filterCommute: labels?.filterCommute ?? 'Commute',
    filteredCount: labels?.filteredCount ?? '{count} actividades',
    kpiActivities: labels?.kpiActivities ?? 'Actividades',
    kpiActiveDays: labels?.kpiActiveDays ?? 'Días activos',
    kpiDistance: labels?.kpiDistance ?? 'Distancia',
    kpiMovingTime: labels?.kpiMovingTime ?? 'Tiempo en movimiento',
    kpiElevation: labels?.kpiElevation ?? 'Desnivel positivo',
    kpiTrainingLoad: labels?.kpiTrainingLoad ?? 'Carga de entrenamiento',
    kpiCalories: labels?.kpiCalories ?? 'Calorías',
    kpiWork: labels?.kpiWork ?? 'Trabajo',
    kpiWeightLifted: labels?.kpiWeightLifted ?? 'Peso levantado',
    bySportTitle: labels?.bySportTitle ?? 'Desglose por deporte',
    sportColumn: labels?.sportColumn ?? 'Deporte',
    activitiesColumn: labels?.activitiesColumn ?? 'Actividades',
    distanceColumn: labels?.distanceColumn ?? 'Distancia',
    timeColumn: labels?.timeColumn ?? 'Tiempo',
    loadColumn: labels?.loadColumn ?? 'Carga',
    noActivities: labels?.noActivities ?? 'Sin actividades con este filtro',
    unknownSport: labels?.unknownSport ?? 'Sin tipo',
    hrZonesTitle: labels?.hrZonesTitle ?? 'Tiempo en zonas de FC',
    powerZonesTitle: labels?.powerZonesTitle ?? 'Tiempo en zonas de potencia',
    noZoneData: labels?.noZoneData ?? 'Sin datos de zonas',
    totalLabel: labels?.totalLabel ?? 'Total',
    zonePrefix: labels?.zonePrefix ?? 'Z',
    elevationUnit: labels?.elevationUnit ?? 'm',
    caloriesUnit: labels?.caloriesUnit ?? 'kcal',
    workUnit: labels?.workUnit ?? 'kJ',
    weightLiftedUnit: labels?.weightLiftedUnit ?? 'kg',
    intensityTitle: labels?.intensityTitle ?? 'Clasificación de intensidad',
    intensityEmpty:
      labels?.intensityEmpty ?? 'Sin datos de zonas para calcular la clasificación',
    intensityLow: labels?.intensityLow ?? 'Baja',
    intensityModerate: labels?.intensityModerate ?? 'Moderada',
    intensityHigh: labels?.intensityHigh ?? 'Alta',
    intensityBasedOnHr:
      labels?.intensityBasedOnHr ?? 'Calculado a partir de las zonas de FC',
    intensityBasedOnPower:
      labels?.intensityBasedOnPower ?? 'Calculado a partir de las zonas de potencia',
    intensityPolarized: labels?.intensityPolarized ?? 'Polarized',
    intensityPyramidal: labels?.intensityPyramidal ?? 'Pyramidal',
    intensityThreshold: labels?.intensityThreshold ?? 'Threshold',
    intensityHIIT: labels?.intensityHIIT ?? 'HIIT',
    intensityPolarizedDesc:
      labels?.intensityPolarizedDesc ??
      'Mucho trabajo suave con picos de alta intensidad y poco en el medio.',
    intensityPyramidalDesc:
      labels?.intensityPyramidalDesc ??
      'Predomina la intensidad baja, seguida de la moderada y la alta.',
    intensityThresholdDesc:
      labels?.intensityThresholdDesc ??
      'Gran parte del tiempo se concentra cerca del umbral.',
    intensityHIITDesc:
      labels?.intensityHIITDesc ??
      'Porcentaje alto de trabajo de alta intensidad.',
    intensityCurrent: labels?.intensityCurrent ?? 'Actual',
  }

  const athleteName =
    athlete?.name?.trim() ||
    [athlete?.firstname, athlete?.lastname]
      .map((part) => part?.trim() ?? '')
      .filter(Boolean)
      .join(' ') ||
    null

  let indoorCount = 0
  let commuteCount = 0
  for (const activity of activities) {
    if (isIndoorActivity(activity)) indoorCount += 1
    if (isTrueField(activity, 'commute')) commuteCount += 1
  }

  const filterOptions: Array<{
    key: TotalsFilter
    label: string
    count: number
  }> = [
    { key: 'all', label: t.filterAll, count: activities.length },
    { key: 'indoor', label: t.filterIndoor, count: indoorCount },
    {
      key: 'outdoor',
      label: t.filterOutdoor,
      count: activities.length - indoorCount,
    },
    { key: 'commute', label: t.filterCommute, count: commuteCount },
  ]

  const filtered = activities.filter((activity) => {
    switch (filter) {
      case 'indoor':
        return isIndoorActivity(activity)
      case 'outdoor':
        return !isIndoorActivity(activity)
      case 'commute':
        return isTrueField(activity, 'commute')
      default:
        return true
    }
  })

  const activeDays = new Set<string>()
  for (const activity of filtered) {
    const day = dayKeyOf(activity)
    if (day !== null) activeDays.add(day)
  }

  const distanceMeters = sumNullableField(filtered, 'distance')
  const movingSecs = sumNullableField(filtered, 'moving_time')
  const elevationMeters = sumNullableField(filtered, 'total_elevation_gain')
  const trainingLoad = sumNullableField(filtered, 'icu_training_load')
  const calories = sumNullableField(filtered, 'calories')
  const workJoules = sumNullableField(filtered, 'icu_joules')
  const weightLiftedKg = sumNullableField(filtered, 'kg_lifted')

  const sports = summarizeSports(filtered, t.unknownSport, locale)
  const maxSportSecs = sports.reduce(
    (max, sport) => Math.max(max, sport.movingSecs ?? 0),
    0,
  )

  const hrTotals = aggregateHrZones(filtered)
  const hrEntries = hrTotals.map((secs, index) => ({
    id: `${t.zonePrefix}${index + 1}`,
    secs,
  }))
  const powerEntries = aggregatePowerZones(filtered)

  const intensity = intensitySplitFrom(hrTotals, powerEntries)
  const intensityKind: IntensityKind | null =
    intensity !== null && intensity.total > 0
      ? classifyIntensity(
          (intensity.low / intensity.total) * 100,
          (intensity.moderate / intensity.total) * 100,
          (intensity.high / intensity.total) * 100,
        )
      : null

  const intensityOptions: Array<{
    kind: IntensityKind
    label: string
    description: string
    barClass: string
    trackClass: string
    percent: number
  }> =
    intensity !== null && intensity.total > 0
      ? [
          {
            kind: 'polarized',
            label: t.intensityPolarized,
            description: t.intensityPolarizedDesc,
            barClass: 'bg-violet-500',
            trackClass: 'text-violet-700',
            percent: (intensity.low / intensity.total) * 100,
          },
          {
            kind: 'pyramidal',
            label: t.intensityPyramidal,
            description: t.intensityPyramidalDesc,
            barClass: 'bg-blue-500',
            trackClass: 'text-blue-700',
            percent: (intensity.low / intensity.total) * 100,
          },
          {
            kind: 'threshold',
            label: t.intensityThreshold,
            description: t.intensityThresholdDesc,
            barClass: 'bg-amber-500',
            trackClass: 'text-amber-700',
            percent: (intensity.moderate / intensity.total) * 100,
          },
          {
            kind: 'hiit',
            label: t.intensityHIIT,
            description: t.intensityHIITDesc,
            barClass: 'bg-red-500',
            trackClass: 'text-red-700',
            percent: (intensity.high / intensity.total) * 100,
          },
        ]
      : []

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
      key: 'activities',
      icon: Activity,
      iconGradient: 'from-blue-500 to-blue-600',
      accent: 'text-blue-600',
      title: t.kpiActivities,
      value: formatNumber(filtered.length, 0, locale),
    },
    {
      key: 'activeDays',
      icon: CalendarDays,
      iconGradient: 'from-indigo-500 to-indigo-600',
      accent: 'text-indigo-600',
      title: t.kpiActiveDays,
      value: formatNumber(activeDays.size, 0, locale),
    },
    {
      key: 'distance',
      icon: Route,
      iconGradient: 'from-cyan-500 to-cyan-600',
      accent: 'text-cyan-600',
      title: t.kpiDistance,
      value: formatDistance(distanceMeters, units, locale),
    },
    {
      key: 'movingTime',
      icon: Clock,
      iconGradient: 'from-violet-500 to-violet-600',
      accent: 'text-violet-600',
      title: t.kpiMovingTime,
      value: formatMovingTime(movingSecs),
      description:
        movingSecs !== null
          ? (formatMovingTimeAlt(movingSecs) ?? undefined)
          : undefined,
    },
    {
      key: 'elevation',
      icon: Mountain,
      iconGradient: 'from-emerald-500 to-emerald-600',
      accent: 'text-emerald-600',
      title: t.kpiElevation,
      value:
        elevationMeters !== null
          ? `${formatNumber(elevationMeters, 0, locale)} ${t.elevationUnit}`
          : MISSING,
    },
    {
      key: 'trainingLoad',
      icon: Gauge,
      iconGradient: 'from-amber-500 to-amber-600',
      accent: 'text-amber-600',
      title: t.kpiTrainingLoad,
      value: formatAuto(trainingLoad, locale),
    },
    {
      key: 'calories',
      icon: Flame,
      iconGradient: 'from-orange-500 to-orange-600',
      accent: 'text-orange-600',
      title: t.kpiCalories,
      value: formatNumber(calories, 0, locale),
      description: calories !== null ? t.caloriesUnit : undefined,
    },
    {
      key: 'work',
      icon: Zap,
      iconGradient: 'from-sky-500 to-blue-600',
      accent: 'text-sky-600',
      title: t.kpiWork,
      value:
        workJoules !== null
          ? `${formatNumber(
              workJoules / 1000,
              workJoules / 1000 >= 100 ? 0 : 1,
              locale,
            )} ${t.workUnit}`
          : MISSING,
    },
    {
      key: 'weightLifted',
      icon: Dumbbell,
      iconGradient: 'from-slate-600 to-slate-700',
      accent: 'text-slate-700',
      title: t.kpiWeightLifted,
      value:
        weightLiftedKg !== null
          ? `${formatNumber(weightLiftedKg, 0, locale)} ${t.weightLiftedUnit}`
          : MISSING,
    },
  ]

  return (
    <section aria-label={t.title} className="space-y-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold text-gray-900 sm:text-lg">
          {t.title}
        </h2>
        {athleteName !== null && (
          <p className="text-sm text-slate-600">{athleteName}</p>
        )}
      </div>

      <div className={`${CARD_CLASS} p-4 sm:p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label={t.filtersLabel}
            className="flex flex-wrap gap-2"
          >
            {filterOptions.map((option) => {
              const isActive = filter === option.key
              return (
                <button
                  key={option.key}
                  type="button"
                  aria-label={option.label}
                  aria-pressed={isActive}
                  onClick={() => setFilter(option.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 focus-visible:outline-none ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm hover:bg-blue-700'
                      : 'border border-slate-200 bg-white/70 text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {option.label}
                  <span
                    aria-hidden="true"
                    className={`rounded-full px-1.5 py-px text-[11px] font-bold tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-blue-50 text-blue-700'
                    }`}
                  >
                    {formatNumber(option.count, 0, locale)}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="text-sm text-slate-600 tabular-nums">
            {t.filteredCount.replace(
              '{count}',
              formatNumber(filtered.length, 0, locale),
            )}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
        {kpis.map((kpi) => (
          <KpiCard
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

      <div className={`${CARD_CLASS} overflow-hidden`}>
        <div className="p-4 pb-0 sm:p-6 sm:pb-0">
          <h3 className="flex items-center text-base font-semibold text-slate-800">
            <span className="mr-3 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 p-2">
              <TrendingUp className="size-5 text-white" aria-hidden="true" />
            </span>
            {t.bySportTitle}
          </h3>
        </div>
        <div className="overflow-x-auto p-4 sm:p-6 sm:pt-4">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-200/70">
                <th
                  scope="col"
                  className="px-2 py-2 text-xs font-semibold tracking-wide whitespace-nowrap text-slate-600 uppercase"
                >
                  {t.sportColumn}
                </th>
                <th
                  scope="col"
                  className="px-2 py-2 text-right text-xs font-semibold tracking-wide whitespace-nowrap text-slate-600 uppercase"
                >
                  {t.activitiesColumn}
                </th>
                <th
                  scope="col"
                  className="px-2 py-2 text-right text-xs font-semibold tracking-wide whitespace-nowrap text-slate-600 uppercase"
                >
                  {t.distanceColumn}
                </th>
                <th
                  scope="col"
                  className="px-2 py-2 text-right text-xs font-semibold tracking-wide whitespace-nowrap text-slate-600 uppercase"
                >
                  {t.timeColumn}
                </th>
                <th
                  scope="col"
                  className="px-2 py-2 text-right text-xs font-semibold tracking-wide whitespace-nowrap text-slate-600 uppercase"
                >
                  {t.loadColumn}
                </th>
              </tr>
            </thead>
            <tbody>
              {sports.length > 0 ? (
                sports.map((sport) => {
                  const timeShare =
                    maxSportSecs > 0 && sport.movingSecs !== null
                      ? (sport.movingSecs / maxSportSecs) * 100
                      : 0
                  return (
                    <tr
                      key={sport.typeLabel}
                      className="border-b border-slate-100 transition-colors last:border-b-0 hover:bg-blue-50/50"
                    >
                      <td className="px-2 py-3 whitespace-nowrap">
                        <span className="flex items-center gap-2 font-medium text-slate-900">
                          <ActivityTypeIcon
                            type={sport.typeForIcon}
                            className="size-5 shrink-0 text-blue-600"
                          />
                          {sport.typeLabel}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-slate-700 tabular-nums">
                        {formatNumber(sport.count, 0, locale)}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-slate-700 tabular-nums">
                        {formatDistance(sport.distanceMeters, units, locale)}
                      </td>
                      <td className="min-w-36 px-2 py-3 text-right whitespace-nowrap text-slate-700 tabular-nums">
                        {formatMovingTime(sport.movingSecs)}
                        <span
                          aria-hidden="true"
                          className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-slate-200/80"
                        >
                          <span
                            className="block h-full rounded-full bg-blue-500"
                            style={{
                              width: `${Math.min(100, Math.max(0, timeShare))}%`,
                            }}
                          />
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap text-slate-700 tabular-nums">
                        {formatAuto(sport.load, locale)}
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td
                    colSpan={5}
                    className="px-2 py-10 text-center text-sm text-slate-500"
                  >
                    {t.noActivities}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ZoneSummary
          icon={HeartPulse}
          iconGradient="from-red-500 to-red-600"
          title={t.hrZonesTitle}
          entries={hrEntries}
          locale={locale}
          noDataLabel={t.noZoneData}
          totalLabel={t.totalLabel}
        />
        <ZoneSummary
          icon={Zap}
          iconGradient="from-amber-500 to-amber-600"
          title={t.powerZonesTitle}
          entries={powerEntries}
          locale={locale}
          noDataLabel={t.noZoneData}
          totalLabel={t.totalLabel}
        />
      </div>

      <section
        className={`${CARD_CLASS} p-4 sm:p-6`}
        aria-label={t.intensityTitle}
      >
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center text-base font-semibold text-slate-800">
            <span className="mr-3 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 p-2">
              <Gauge className="size-5 text-white" aria-hidden="true" />
            </span>
            {t.intensityTitle}
          </h3>
          {intensity !== null && (
            <p className="text-xs text-slate-500">
              {intensity.source === 'hr'
                ? t.intensityBasedOnHr
                : t.intensityBasedOnPower}
            </p>
          )}
        </div>

        {intensity !== null && intensityKind !== null ? (
          <div className="mt-4 space-y-5">
            <div>
              <div
                className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-200/80"
                role="img"
                aria-label={t.intensityTitle}
              >
                <div
                  className="h-full bg-blue-500"
                  style={{
                    width: `${Math.min(100, Math.max(0, (intensity.low / intensity.total) * 100))}%`,
                  }}
                />
                <div
                  className="h-full bg-amber-500"
                  style={{
                    width: `${Math.min(100, Math.max(0, (intensity.moderate / intensity.total) * 100))}%`,
                  }}
                />
                <div
                  className="h-full bg-red-500"
                  style={{
                    width: `${Math.min(100, Math.max(0, (intensity.high / intensity.total) * 100))}%`,
                  }}
                />
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-slate-700">
                <li className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full bg-blue-500"
                  />
                  <span className="font-medium text-slate-800">
                    {t.intensityLow}
                  </span>
                  <span className="tabular-nums">
                    {formatZoneTime(intensity.low)}
                  </span>
                  <span className="text-slate-500 tabular-nums">
                    {formatPercent(intensity.low, intensity.total, locale)}
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full bg-amber-500"
                  />
                  <span className="font-medium text-slate-800">
                    {t.intensityModerate}
                  </span>
                  <span className="tabular-nums">
                    {formatZoneTime(intensity.moderate)}
                  </span>
                  <span className="text-slate-500 tabular-nums">
                    {formatPercent(intensity.moderate, intensity.total, locale)}
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full bg-red-500"
                  />
                  <span className="font-medium text-slate-800">
                    {t.intensityHigh}
                  </span>
                  <span className="tabular-nums">
                    {formatZoneTime(intensity.high)}
                  </span>
                  <span className="text-slate-500 tabular-nums">
                    {formatPercent(intensity.high, intensity.total, locale)}
                  </span>
                </li>
              </ul>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {intensityOptions.map((option) => {
                const isActive = option.kind === intensityKind
                return (
                  <div
                    key={option.kind}
                    aria-current={isActive ? 'true' : undefined}
                    className={`rounded-2xl border p-3 ${
                      isActive
                        ? 'border-blue-400 bg-blue-50/80 ring-1 ring-blue-300'
                        : 'border-slate-200/70 bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-800">
                        {option.label}
                      </p>
                      {isActive && (
                        <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-bold text-white">
                          {t.intensityCurrent}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {option.description}
                    </p>
                    <div
                      aria-hidden="true"
                      className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200/80"
                    >
                      <div
                        className={`h-full rounded-full ${option.barClass} ${
                          isActive ? '' : 'opacity-40'
                        }`}
                        style={{
                          width: `${Math.min(100, Math.max(0, option.percent))}%`,
                        }}
                      />
                    </div>
                    <p
                      className={`mt-1.5 text-right text-xs font-medium tabular-nums ${option.trackClass}`}
                    >
                      {formatNumber(option.percent, 1, locale)} %
                    </p>
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-slate-500">
            {t.intensityEmpty}
          </p>
        )}
      </section>
    </section>
  )
}

export default IntervalsTotals
