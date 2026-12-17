'use client'

import { Fragment, useMemo, useState } from 'react'
import type { ComponentType, KeyboardEvent } from 'react'
import {
  Activity,
  Bike,
  CalendarDays,
  ChevronDown,
  Clock,
  Dumbbell,
  Gauge,
  Info,
  MapPin,
  PersonStanding,
  Ruler,
  Scale,
  Search,
  User,
  Waves,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { RunningPersonIcon } from '@/components/intervals/activity-type-icons'
import { Pagination } from '@/components/intervals/Pagination'
import type { PaginationLabels } from '@/components/intervals/Pagination'
import type {
  IntervalsAthlete,
  IntervalsFieldRow,
  IntervalsLabels,
  IntervalsSportSettings,
  IntervalsZone,
} from '@/lib/intervals/types'
import {
  convertHeight,
  convertWeight,
  deriveUnitsFromAthlete,
  formatPaceFromSecondsPerKm,
  formatPaceFromSpeed,
  METRIC_UNITS,
  resolvePaceKind,
} from '@/lib/intervals/units'
import type { IntervalsUnits, PaceKind } from '@/lib/intervals/units'

export interface IntervalsPersonaLabels {
  sportSettingsTitle: string
  sportSettingsSubtitle: string
  sportSettingsAriaLabel: string
  sportSettingsInfoTitle: string
  sportSettingsInfoBody: string
  sportSettingsEmpty: string
  noThresholdsDefined: string
  noZonesDefined: string
  powerZonesTitle: string
  hrZonesTitle: string
  paceZonesTitle: string
  zonesCountSuffix: string
  zoneFallbackPrefix: string
  weightLabel: string
  heightLabel: string
  bmiLabel: string
  bmiSub: string
  ageLabel: string
  ageSuffix: string
  timezoneLabel: string
  sexLabel: string
  birthDateLabel: string
  athleteIdLabel: string
  noName: string
  noGroup: string
  fieldsCountSuffix: string
  noFieldsAvailable: string
  bodyDataAriaLabel: string
  booleanYes: string
  booleanNo: string
  sexMale: string
  sexFemale: string
  sportNoType: string
  sportRide: string
  sportVirtualRide: string
  sportRun: string
  sportVirtualRun: string
  sportSwim: string
  sportWalk: string
  sportHike: string
  sportWeightTraining: string
  metricFtp: string
  metricIndoorFtp: string
  metricLthr: string
  metricMaxHr: string
  metricThresholdPace: string
  metricWPrime: string
  locale?: string
  hrUnit?: string
  /** Sufijo de peso imperial (T32); el métrico sigue siendo 'kg'. */
  weightUnitLb?: string
  /** Sufijo de altura imperial (T32); el métrico sigue siendo 'cm'. */
  heightUnitIn?: string
  /** Aviso de perfil incompleto; opcionales por retrocompatibilidad. */
  profileIncompleteTitle?: string
  profileIncompleteMissingHeight?: string
  profileIncompleteMissingBirth?: string
  profileIncompleteMissingBoth?: string
}

export interface IntervalsPersonaProps {
  athlete: IntervalsAthlete
  /**
   * Filas del explorador "Todos los campos". Si no viene, se derivan unas
   * pocas filas básicas del propio atleta.
   */
  allFields?: IntervalsFieldRow[]
  /** Textos visibles; los que falten usan los defaults en español de abajo. */
  labels?: Partial<IntervalsLabels & IntervalsPersonaLabels>
  /**
   * Unidades de visualización. La página manda: si viene, se usa tal cual.
   * Si no viene, se derivan del propio `athlete` con
   * `deriveUnitsFromAthlete` (un atleta métrico o sin preferencias
   * reconocidas obtiene `METRIC_UNITS`, salida idéntica a la histórica).
   * La API siempre da valores métricos; aquí solo se convierten al pintar.
   */
  units?: IntervalsUnits
}

const EMPTY_VALUE = '—'
const DEFAULT_PAGE_SIZE = 15
const PAGE_SIZE_OPTIONS = [15, 25, 50, 100]

const CARD_CLASS =
  'bg-white/90 backdrop-blur-xl border border-gray-200/50 rounded-2xl sm:rounded-3xl shadow-xl'

const DEFAULT_PERSONA_LABELS: IntervalsPersonaLabels = {
  sportSettingsTitle: 'Ajustes por deporte',
  sportSettingsSubtitle: 'Umbrales y zonas de cada deporte, en su propia ficha.',
  sportSettingsAriaLabel: 'Ajustes por deporte',
  sportSettingsInfoTitle: 'Cada deporte tiene su propia ficha:',
  sportSettingsInfoBody:
    'el FTP de ciclismo no describe tu carrera a pie. Cada FTP, LTHR y zona solo vale para su deporte.',
  sportSettingsEmpty: 'Este perfil no incluye ajustes por deporte.',
  noThresholdsDefined: 'Sin umbrales definidos para este deporte.',
  noZonesDefined: 'Sin zonas definidas para este deporte.',
  powerZonesTitle: 'Zonas de potencia',
  hrZonesTitle: 'Zonas de FC',
  paceZonesTitle: 'Zonas de ritmo',
  zonesCountSuffix: 'zonas',
  zoneFallbackPrefix: 'Zona',
  weightLabel: 'Peso',
  heightLabel: 'Altura',
  bmiLabel: 'IMC',
  bmiSub: 'kg/m² · orientativo',
  ageLabel: 'Edad',
  ageSuffix: 'años',
  timezoneLabel: 'Zona horaria',
  sexLabel: 'Sexo',
  birthDateLabel: 'Fecha de nacimiento',
  athleteIdLabel: 'ID de atleta:',
  noName: 'Sin nombre',
  noGroup: 'Sin grupo',
  fieldsCountSuffix: 'campos',
  noFieldsAvailable: 'Sin campos disponibles para este perfil.',
  bodyDataAriaLabel: 'Datos corporales',
  booleanYes: 'Sí',
  booleanNo: 'No',
  sexMale: 'Masculino',
  sexFemale: 'Femenino',
  sportNoType: 'Deporte sin tipo',
  sportRide: 'Ciclismo',
  sportVirtualRide: 'Ciclismo virtual',
  sportRun: 'Carrera',
  sportVirtualRun: 'Carrera en cinta',
  sportSwim: 'Natación',
  sportWalk: 'Caminata',
  sportHike: 'Senderismo',
  sportWeightTraining: 'Entrenamiento de fuerza',
  metricFtp: 'FTP',
  metricIndoorFtp: 'FTP indoor',
  metricLthr: 'LTHR',
  metricMaxHr: 'FC máx.',
  metricThresholdPace: 'Ritmo umbral',
  metricWPrime: "W'",
  locale: 'es-ES',
  hrUnit: 'lpm',
  weightUnitLb: 'lb',
  heightUnitIn: 'in',
  profileIncompleteTitle: 'Perfil incompleto',
  profileIncompleteMissingHeight:
    'Completa tu altura en Intervals.icu (Ajustes) para desbloquear los perfiles de potencia.',
  profileIncompleteMissingBirth:
    'Completa tu fecha de nacimiento en Intervals.icu (Ajustes) para desbloquear los perfiles de potencia.',
  profileIncompleteMissingBoth:
    'Completa tu altura y fecha de nacimiento en Intervals.icu (Ajustes) para desbloquear los perfiles de potencia.',
}

const ZONE_COLORS = [
  'bg-blue-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-orange-500',
  'bg-red-500',
  'bg-violet-500',
  'bg-pink-500',
  'bg-teal-500',
  'bg-indigo-500',
] as const

/** Filas básicas cuando el llamante no aporta `allFields`. */
const BASIC_FIELD_DEFS: Array<{ key: string; group: string }> = [
  { key: 'id', group: 'Cuenta' },
  { key: 'name', group: 'Datos personales' },
  { key: 'firstname', group: 'Datos personales' },
  { key: 'lastname', group: 'Datos personales' },
  { key: 'sex', group: 'Datos personales' },
  { key: 'icu_date_of_birth', group: 'Datos personales' },
  { key: 'weight', group: 'Medidas' },
  { key: 'icu_weight', group: 'Medidas' },
  { key: 'height', group: 'Medidas' },
  { key: 'country', group: 'Ubicación' },
  { key: 'city', group: 'Ubicación' },
  { key: 'state', group: 'Ubicación' },
  { key: 'timezone', group: 'Ubicación' },
  { key: 'currency', group: 'Cuenta' },
  { key: 'bio', group: 'Datos personales' },
]

function formatNumber(
  value: number,
  maximumFractionDigits = 1,
  locale?: string,
): string {
  if (!Number.isFinite(value)) return EMPTY_VALUE
  return new Intl.NumberFormat(locale ?? DEFAULT_PERSONA_LABELS.locale, {
    maximumFractionDigits,
  }).format(value)
}

/**
 * Número finito desde un valor de la API: acepta número o string numérico
 * (tras trim, con punto o coma decimal). Cualquier otra cosa es null.
 */
function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/\s+/g, '')
    if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(cleaned)) return null
    const parsed = Number(cleaned.replace(',', '.'))
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/**
 * Peso del atleta: `weight` si viene; si no, `icu_weight`
 * (p. ej. `weight: null` con `icu_weight` presente).
 */
function resolveAthleteWeight(athlete: IntervalsAthlete): number | null {
  return toFiniteNumber(athlete.weight) ?? toFiniteNumber(athlete.icu_weight) ?? null
}

/** Valor crudo de un campo (cualquier tipo de la API) listo para pintar. */
function formatRawValue(
  value: unknown,
  labels: IntervalsPersonaLabels = DEFAULT_PERSONA_LABELS,
): string {
  if (value === null || value === undefined) return EMPTY_VALUE
  if (typeof value === 'string') return value.trim() || EMPTY_VALUE
  if (typeof value === 'number') {
    return Number.isFinite(value) ? formatNumber(value, 2, labels.locale) : EMPTY_VALUE
  }
  if (typeof value === 'boolean') return value ? labels.booleanYes : labels.booleanNo
  if (Array.isArray(value)) {
    if (value.length === 0) return EMPTY_VALUE
    return value.map((item) => formatRawValue(item, labels)).join(', ')
  }
  if (typeof value === 'object') {
    const name = (value as { name?: unknown }).name
    if (typeof name === 'string' && name) return name
    try {
      return JSON.stringify(value)
    } catch {
      return EMPTY_VALUE
    }
  }
  return EMPTY_VALUE
}

function formatSex(
  value: string | null | undefined,
  labels: IntervalsPersonaLabels = DEFAULT_PERSONA_LABELS,
): string {
  if (!value) return EMPTY_VALUE
  const key = value.trim().toLowerCase()
  if (key === 'm' || key === 'male' || key === 'masculino') return labels.sexMale
  if (key === 'f' || key === 'female' || key === 'femenino') return labels.sexFemale
  return value
}

/**
 * Ritmo umbral / de zonas de Intervals.
 *
 * La API da el ritmo de carrera en segundos por km si es >= 60 (p. ej.
 * 300 → "5:00 /km"); si fuera m/s (< 60) se muestra tal cual con su unidad
 * en métrico. Vía `units.ts` (T32): en imperial el ritmo por distancia se
 * convierte a min/milla; en métrico la salida es la histórica.
 *
 * Natación (`paceKind === 'swim_secs_100m'`, `pace_units: 'SECS_100M'` de
 * la API): se deja EXACTAMENTE como estaba —los valores ya vienen en
 * segundos/100 m y convertirlos a min/milla o /100 yd no estaba en
 * alcance—, así que esta rama conserva el formato anterior incluso en
 * imperial. Ver el riesgo documentado en `units.ts`.
 */
function formatPace(
  value: number,
  locale?: string,
  units: IntervalsUnits = METRIC_UNITS,
  paceKind: PaceKind = 'run',
): string {
  if (!Number.isFinite(value)) return EMPTY_VALUE
  if (paceKind === 'swim_secs_100m') {
    if (value >= 60) {
      const totalSeconds = Math.round(value)
      const minutes = Math.floor(totalSeconds / 60)
      const seconds = totalSeconds % 60
      return `${minutes}:${String(seconds).padStart(2, '0')} /km`
    }
    return `${formatNumber(value, 2, locale)} m/s`
  }
  if (value >= 60) {
    return formatPaceFromSecondsPerKm(value, units, 'run', locale)
  }
  // Valor en m/s: en métrico se pinta tal cual (histórico); en imperial
  // se expresa como ritmo por milla.
  return units.distance === 'mi'
    ? formatPaceFromSpeed(value, units, 'run', locale)
    : formatPaceFromSpeed(value, units, 'speed_ms', locale)
}

interface BirthInfo {
  formatted: string
  age: number | null
}

function buildBirthInfo(
  year: number,
  month: number,
  day: number,
  locale?: string,
): BirthInfo | null {
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  const today = new Date()
  let age = today.getFullYear() - year
  const monthDiff = today.getMonth() - date.getMonth()
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < date.getDate())) {
    age -= 1
  }
  return {
    formatted: date.toLocaleDateString(locale ?? DEFAULT_PERSONA_LABELS.locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
    age: age >= 0 && age < 150 ? age : null,
  }
}

function birthInfoFromDate(
  date: Date,
  useUtc: boolean,
  locale?: string,
): BirthInfo | null {
  if (!Number.isFinite(date.getTime())) return null
  const year = useUtc ? date.getUTCFullYear() : date.getFullYear()
  const month = (useUtc ? date.getUTCMonth() : date.getMonth()) + 1
  const day = useUtc ? date.getUTCDate() : date.getDate()
  return buildBirthInfo(year, month, day, locale)
}

/** Timestamp epoch (segundos si es < 1e11, milisegundos si no). */
function birthInfoFromTimestamp(
  value: number,
  locale?: string,
): BirthInfo | null {
  // Umbral anti año-suelto: un epoch de nacimiento plausible
  // está muy por encima de 1e6 en segundos o milisegundos.
  if (!Number.isFinite(value) || Math.abs(value) < 1_000_000) return null
  const ms = Math.abs(value) < 1e11 ? value * 1000 : value
  return birthInfoFromDate(new Date(ms), true, locale)
}

/**
 * Fecha de nacimiento de la API. Formatos aceptados: 'YYYY-MM-DD' (y
 * 'YYYY/MM/DD'), ISO con hora ('YYYY-MM-DDTHH:mm:ssZ', con o sin zona) y
 * timestamp numérico (número o string numérico, en segundos o ms).
 */
function parseBirthDate(
  value: string | number | null | undefined,
  locale?: string,
): BirthInfo | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return birthInfoFromTimestamp(value, locale)
  const trimmed = value.trim()
  if (!trimmed) return null
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return birthInfoFromTimestamp(Number(trimmed), locale)
  }
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(trimmed)
  if (match) {
    return buildBirthInfo(Number(match[1]), Number(match[2]), Number(match[3]), locale)
  }
  const parsed = new Date(trimmed)
  if (!Number.isFinite(parsed.getTime())) return null
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
  return birthInfoFromDate(parsed, hasTimezone, locale)
}

function getInitials(name: string, fallbackId?: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length > 0) {
    return words
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join('')
  }
  const fallback = (fallbackId ?? '').trim()
  return fallback ? fallback.slice(0, 2).toUpperCase() : '?'
}

/**
 * La API guarda la altura en cm, pero se tolera que venga en metros (< 3) o
 * como string numérico ('178', '1.78', '1,78') tras trim.
 */
function heightToCm(
  height: number | string | null | undefined,
): number | null {
  const value = toFiniteNumber(height)
  if (value === null || value <= 0) return null
  return value < 3 ? value * 100 : value
}

function computeBmi(
  weight: number | string | null | undefined,
  height: number | string | null | undefined,
): number | null {
  const weightValue = toFiniteNumber(weight)
  const heightCm = heightToCm(height)
  if (!weightValue || !heightCm || weightValue <= 0) return null
  const heightMeters = heightCm / 100
  return weightValue / (heightMeters * heightMeters)
}

function sportCode(settings: IntervalsSportSettings): string | undefined {
  return settings.type ?? settings.types?.[0]
}

function sportLabel(
  settings: IntervalsSportSettings,
  labels: IntervalsPersonaLabels = DEFAULT_PERSONA_LABELS,
): string {
  const code = sportCode(settings)
  if (code) {
    const sportLabels: Record<string, string> = {
      Ride: labels.sportRide,
      VirtualRide: labels.sportVirtualRide,
      Run: labels.sportRun,
      VirtualRun: labels.sportVirtualRun,
      Swim: labels.sportSwim,
      Walk: labels.sportWalk,
      Hike: labels.sportHike,
      WeightTraining: labels.sportWeightTraining,
    }
    return sportLabels[code] ?? code
  }
  if (settings.types && settings.types.length > 0) {
    return settings.types.join(', ')
  }
  return labels.sportNoType
}

/** Icono de deporte: lucide en general, RunningPersonIcon para correr. */
type SportIconComponent = ComponentType<{
  className?: string
  'aria-hidden'?: boolean | 'true' | 'false'
}>

function sportIcon(code: string | undefined): SportIconComponent {
  switch (code) {
    case 'Ride':
    case 'VirtualRide':
    case 'Bike':
      return Bike
    case 'Run':
    case 'VirtualRun':
    case 'TrailRun':
      return RunningPersonIcon
    case 'Swim':
      return Waves
    case 'Walk':
    case 'Hike':
      return PersonStanding
    case 'WeightTraining':
      return Dumbbell
    default:
      return Activity
  }
}

interface SportMetric {
  key: string
  label: string
  value: string
}

/** Solo se pintan los umbrales que el deporte realmente tenga. */
function buildSportMetrics(
  settings: IntervalsSportSettings,
  labels: IntervalsPersonaLabels = DEFAULT_PERSONA_LABELS,
  units: IntervalsUnits = METRIC_UNITS,
  paceKind: PaceKind = 'run',
): SportMetric[] {
  const metrics: SportMetric[] = []
  const hrUnit = labels.hrUnit ?? DEFAULT_PERSONA_LABELS.hrUnit
  if (settings.ftp != null) {
    metrics.push({
      key: 'ftp',
      label: labels.metricFtp,
      value: `${formatNumber(settings.ftp, 1, labels.locale)} W`,
    })
  }
  if (settings.indoor_ftp != null) {
    metrics.push({
      key: 'indoor_ftp',
      label: labels.metricIndoorFtp,
      value: `${formatNumber(settings.indoor_ftp, 1, labels.locale)} W`,
    })
  }
  if (settings.lthr != null) {
    metrics.push({
      key: 'lthr',
      label: labels.metricLthr,
      value: `${formatNumber(settings.lthr, 1, labels.locale)} ${hrUnit}`,
    })
  }
  if (settings.max_hr != null) {
    metrics.push({
      key: 'max_hr',
      label: labels.metricMaxHr,
      value: `${formatNumber(settings.max_hr, 1, labels.locale)} ${hrUnit}`,
    })
  }
  if (settings.threshold_pace != null) {
    metrics.push({
      key: 'threshold_pace',
      label: labels.metricThresholdPace,
      value: formatPace(settings.threshold_pace, labels.locale, units, paceKind),
    })
  }
  if (settings.w_prime != null) {
    metrics.push({
      key: 'w_prime',
      label: labels.metricWPrime,
      value:
        settings.w_prime >= 1000
          ? `${formatNumber(settings.w_prime / 1000, 1, labels.locale)} kJ`
          : `${formatNumber(settings.w_prime, 1, labels.locale)} J`,
    })
  }
  return metrics
}

export interface NormalizedSportZone {
  min: number | null
  max: number | null
}

/**
 * Normaliza las zonas de un deporte a `{ min, max }`.
 *
 * La API real de Intervals devuelve arrays de números con el límite
 * superior de cada zona (p. ej. potencia en % de FTP:
 * `[55, 75, 90, 105, 120, 150, 999]`; FC en bpm: `[127, 160, 178]`), mientras
 * que el mock usa objetos `{ min, max }`. Si hay números, la zona i tiene
 * `min = bounds[i - 1]` (0 para la primera) y `max = bounds[i]`; si
 * `openEndedThreshold` viene dado (potencia: 900) y el último límite lo
 * alcanza o supera (999 = «sin límite» de la API), esa última zona queda
 * abierta (`max: null`) y se pinta como `min+`. Los objetos se conservan
 * tal cual. `fromNumericBounds` indica qué formato llegó para que el
 * llamante elija la unidad (p. ej. % de FTP frente a W en potencia).
 */
export function normalizeSportZones(
  zones: ReadonlyArray<IntervalsZone | number> | null | undefined,
  options?: { openEndedThreshold?: number },
): { zones: NormalizedSportZone[]; fromNumericBounds: boolean } | null {
  if (!zones || zones.length === 0) return null
  const bounds = zones.filter(
    (zone): zone is number => typeof zone === 'number' && Number.isFinite(zone),
  )
  if (bounds.length > 0) {
    const threshold = options?.openEndedThreshold
    return {
      fromNumericBounds: true,
      zones: bounds.map((bound, index) => {
        const isLast = index === bounds.length - 1
        return {
          min: index === 0 ? 0 : bounds[index - 1],
          max:
            isLast && threshold != null && bound >= threshold ? null : bound,
        }
      }),
    }
  }
  return {
    fromNumericBounds: false,
    zones: zones.map((zone) => {
      if (typeof zone === 'number') return { min: null, max: null }
      const objectZone = zone as IntervalsZone | null
      return { min: objectZone?.min ?? null, max: objectZone?.max ?? null }
    }),
  }
}

function zoneRangeLabel(
  zone: IntervalsZone,
  formatValue: (value: number) => string,
): string {
  if (zone.min != null && zone.max != null) {
    return `${formatValue(zone.min)}–${formatValue(zone.max)}`
  }
  if (zone.min != null) return `${formatValue(zone.min)}+`
  if (zone.max != null) return `≤ ${formatValue(zone.max)}`
  return ''
}

/**
 * Rango de zonas numéricas de la API con la unidad una sola vez al final
 * (`0–55 %`, `150 %+`, `0–127 bpm`): los límites ya vienen en esa unidad
 * (% de FTP en potencia, bpm/lpm en FC), a diferencia de los objetos del
 * mock, que conservan `zoneRangeLabel` (unidad en ambos límites).
 */
export function formatUnitRangeLabel(
  zone: NormalizedSportZone,
  locale: string | undefined,
  unit: string,
): string {
  if (zone.min != null && zone.max != null) {
    return `${formatNumber(zone.min, 1, locale)}–${formatNumber(zone.max, 1, locale)} ${unit}`
  }
  if (zone.min != null) return `${formatNumber(zone.min, 1, locale)} ${unit}+`
  if (zone.max != null) return `≤ ${formatNumber(zone.max, 1, locale)} ${unit}`
  return ''
}

/**
 * Barra de zonas con un segmento de igual ancho por zona (flex),
 * coloreado con la misma paleta que los puntos de la leyenda, y leyenda
 * de nombres y rangos debajo. Las zonas se normalizan con
 * `normalizeSportZones` (objetos `{min,max}` o límites superiores
 * numéricos de la API); `formatNumericRange` elige el rango para estos
 * últimos (p. ej. % de FTP en potencia, FC en bpm/lpm) y, si se omite, se
 * usa `formatValue` vía `zoneRangeLabel` (p. ej. ritmo con `formatPace`).
 */
function ZoneBar({
  title,
  zones,
  names,
  formatValue,
  formatNumericRange,
  numericOpenEndedThreshold,
  zoneFallbackPrefix,
  zonesCountSuffix,
}: {
  title: string
  zones: ReadonlyArray<IntervalsZone | number> | null | undefined
  names?: string[] | null
  formatValue: (value: number) => string
  formatNumericRange?: (zone: NormalizedSportZone) => string
  numericOpenEndedThreshold?: number
  zoneFallbackPrefix: string
  zonesCountSuffix: string
}) {
  const normalized = normalizeSportZones(zones, {
    openEndedThreshold: numericOpenEndedThreshold,
  })
  if (!normalized || normalized.zones.length === 0) return null

  const segments = normalized.zones.map((zone, index) => {
    const rawName = names?.[index]
    const name =
      rawName && rawName.trim()
        ? rawName
        : `${zoneFallbackPrefix} ${index + 1}`
    return {
      key: `${name}-${index}`,
      name,
      range:
        normalized.fromNumericBounds && formatNumericRange
          ? formatNumericRange(zone)
          : zoneRangeLabel(zone, formatValue),
      color: ZONE_COLORS[index % ZONE_COLORS.length],
    }
  })

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-xs font-semibold tracking-wide text-gray-500 uppercase">
          {title}
        </h4>
        <span className="text-xs text-gray-400">
          {normalized.zones.length} {zonesCountSuffix}
        </span>
      </div>
      <div
        role="img"
        aria-label={segments
          .map((segment) =>
            segment.range ? `${segment.name}: ${segment.range}` : segment.name,
          )
          .join('; ')}
        className="mt-2 flex h-3 overflow-hidden rounded-full"
      >
        {segments.map((segment) => (
          <span
            key={segment.key}
            title={segment.range ? `${segment.name}: ${segment.range}` : segment.name}
            className={`h-full flex-1 ${segment.color}`}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {segments.map((segment) => (
          <li
            key={segment.key}
            className="flex items-center gap-1.5 text-xs text-gray-600"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${segment.color}`}
            />
            <span className="font-medium">{segment.name}</span>
            {segment.range ? (
              <span className="text-gray-400">{segment.range}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

interface PersonaKpi {
  key: string
  label: string
  value: string
  sub?: string
  icon: LucideIcon
}

type PageEntry =
  | { type: 'group'; group: string }
  | { type: 'field'; row: IntervalsFieldRow; group: string; fieldIndex: number }

export function IntervalsPersona({ athlete, allFields, labels, units }: IntervalsPersonaProps) {
  const [query, setQuery] = useState('')
  // Pagination trabaja en base 0 (0 = primera página).
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  // Plegados por defecto: ajustes por deporte y todos los campos solo se
  // muestran cuando el usuario los despliega.
  const [sportSettingsOpen, setSportSettingsOpen] = useState(false)
  const [allFieldsOpen, setAllFieldsOpen] = useState(false)
  // Índice global (en `filteredFields`) de la única fila de campo expandida.
  const [expandedFieldIndex, setExpandedFieldIndex] = useState<number | null>(null)

  const personaLabel = labels?.persona || 'Persona'
  const allFieldsLabel = labels?.allFields || 'Todos los campos'
  const searchFieldsLabel = labels?.searchFields || 'Buscar por clave, valor o grupo…'
  const noResultsLabel =
    labels?.noResults || 'Sin resultados para esta búsqueda.'
  const fieldLabel = labels?.field || 'Clave'
  const groupLabel = labels?.group || 'Grupo'
  const valueLabel = labels?.value || 'Valor'
  const viewFieldDetailsLabel = labels?.viewDetails || 'Ver detalle'
  const hideFieldDetailsLabel = labels?.hideDetails || 'Ocultar detalle'

  const personaLabels = useMemo<IntervalsPersonaLabels>(
    () => ({
      sportSettingsTitle:
        labels?.sportSettingsTitle || DEFAULT_PERSONA_LABELS.sportSettingsTitle,
      sportSettingsSubtitle:
        labels?.sportSettingsSubtitle || DEFAULT_PERSONA_LABELS.sportSettingsSubtitle,
      sportSettingsAriaLabel:
        labels?.sportSettingsAriaLabel || DEFAULT_PERSONA_LABELS.sportSettingsAriaLabel,
      sportSettingsInfoTitle:
        labels?.sportSettingsInfoTitle || DEFAULT_PERSONA_LABELS.sportSettingsInfoTitle,
      sportSettingsInfoBody:
        labels?.sportSettingsInfoBody || DEFAULT_PERSONA_LABELS.sportSettingsInfoBody,
      sportSettingsEmpty:
        labels?.sportSettingsEmpty || DEFAULT_PERSONA_LABELS.sportSettingsEmpty,
      noThresholdsDefined:
        labels?.noThresholdsDefined || DEFAULT_PERSONA_LABELS.noThresholdsDefined,
      noZonesDefined: labels?.noZonesDefined || DEFAULT_PERSONA_LABELS.noZonesDefined,
      powerZonesTitle:
        labels?.powerZonesTitle || DEFAULT_PERSONA_LABELS.powerZonesTitle,
      hrZonesTitle: labels?.hrZonesTitle || DEFAULT_PERSONA_LABELS.hrZonesTitle,
      paceZonesTitle: labels?.paceZonesTitle || DEFAULT_PERSONA_LABELS.paceZonesTitle,
      zonesCountSuffix:
        labels?.zonesCountSuffix || DEFAULT_PERSONA_LABELS.zonesCountSuffix,
      zoneFallbackPrefix:
        labels?.zoneFallbackPrefix || DEFAULT_PERSONA_LABELS.zoneFallbackPrefix,
      weightLabel: labels?.weightLabel || DEFAULT_PERSONA_LABELS.weightLabel,
      heightLabel: labels?.heightLabel || DEFAULT_PERSONA_LABELS.heightLabel,
      bmiLabel: labels?.bmiLabel || DEFAULT_PERSONA_LABELS.bmiLabel,
      bmiSub: labels?.bmiSub || DEFAULT_PERSONA_LABELS.bmiSub,
      ageLabel: labels?.ageLabel || DEFAULT_PERSONA_LABELS.ageLabel,
      ageSuffix: labels?.ageSuffix || DEFAULT_PERSONA_LABELS.ageSuffix,
      timezoneLabel: labels?.timezoneLabel || DEFAULT_PERSONA_LABELS.timezoneLabel,
      sexLabel: labels?.sexLabel || DEFAULT_PERSONA_LABELS.sexLabel,
      birthDateLabel:
        labels?.birthDateLabel || DEFAULT_PERSONA_LABELS.birthDateLabel,
      athleteIdLabel:
        labels?.athleteIdLabel || DEFAULT_PERSONA_LABELS.athleteIdLabel,
      noName: labels?.noName || DEFAULT_PERSONA_LABELS.noName,
      noGroup: labels?.noGroup || DEFAULT_PERSONA_LABELS.noGroup,
      fieldsCountSuffix:
        labels?.fieldsCountSuffix || DEFAULT_PERSONA_LABELS.fieldsCountSuffix,
      noFieldsAvailable:
        labels?.noFieldsAvailable || DEFAULT_PERSONA_LABELS.noFieldsAvailable,
      bodyDataAriaLabel:
        labels?.bodyDataAriaLabel || DEFAULT_PERSONA_LABELS.bodyDataAriaLabel,
      booleanYes: labels?.booleanYes || DEFAULT_PERSONA_LABELS.booleanYes,
      booleanNo: labels?.booleanNo || DEFAULT_PERSONA_LABELS.booleanNo,
      sexMale: labels?.sexMale || DEFAULT_PERSONA_LABELS.sexMale,
      sexFemale: labels?.sexFemale || DEFAULT_PERSONA_LABELS.sexFemale,
      sportNoType: labels?.sportNoType || DEFAULT_PERSONA_LABELS.sportNoType,
      sportRide: labels?.sportRide || DEFAULT_PERSONA_LABELS.sportRide,
      sportVirtualRide:
        labels?.sportVirtualRide || DEFAULT_PERSONA_LABELS.sportVirtualRide,
      sportRun: labels?.sportRun || DEFAULT_PERSONA_LABELS.sportRun,
      sportVirtualRun:
        labels?.sportVirtualRun || DEFAULT_PERSONA_LABELS.sportVirtualRun,
      sportSwim: labels?.sportSwim || DEFAULT_PERSONA_LABELS.sportSwim,
      sportWalk: labels?.sportWalk || DEFAULT_PERSONA_LABELS.sportWalk,
      sportHike: labels?.sportHike || DEFAULT_PERSONA_LABELS.sportHike,
      sportWeightTraining:
        labels?.sportWeightTraining || DEFAULT_PERSONA_LABELS.sportWeightTraining,
      metricFtp: labels?.metricFtp || DEFAULT_PERSONA_LABELS.metricFtp,
      metricIndoorFtp:
        labels?.metricIndoorFtp || DEFAULT_PERSONA_LABELS.metricIndoorFtp,
      metricLthr: labels?.metricLthr || DEFAULT_PERSONA_LABELS.metricLthr,
      metricMaxHr: labels?.metricMaxHr || DEFAULT_PERSONA_LABELS.metricMaxHr,
      metricThresholdPace:
        labels?.metricThresholdPace || DEFAULT_PERSONA_LABELS.metricThresholdPace,
      metricWPrime: labels?.metricWPrime || DEFAULT_PERSONA_LABELS.metricWPrime,
      locale: labels?.locale || DEFAULT_PERSONA_LABELS.locale,
      hrUnit: labels?.hrUnit || DEFAULT_PERSONA_LABELS.hrUnit,
      weightUnitLb: labels?.weightUnitLb || DEFAULT_PERSONA_LABELS.weightUnitLb,
      heightUnitIn: labels?.heightUnitIn || DEFAULT_PERSONA_LABELS.heightUnitIn,
      profileIncompleteTitle:
        labels?.profileIncompleteTitle || DEFAULT_PERSONA_LABELS.profileIncompleteTitle,
      profileIncompleteMissingHeight:
        labels?.profileIncompleteMissingHeight ||
        DEFAULT_PERSONA_LABELS.profileIncompleteMissingHeight,
      profileIncompleteMissingBirth:
        labels?.profileIncompleteMissingBirth ||
        DEFAULT_PERSONA_LABELS.profileIncompleteMissingBirth,
      profileIncompleteMissingBoth:
        labels?.profileIncompleteMissingBoth ||
        DEFAULT_PERSONA_LABELS.profileIncompleteMissingBoth,
    }),
    [labels],
  )

  const derivedFields = useMemo<IntervalsFieldRow[]>(
    () =>
      BASIC_FIELD_DEFS.map((def) => ({
        key: def.key,
        group: def.group,
        // La fila `weight` usa el peso resuelto (weight ?? icu_weight).
        value: formatRawValue(
          def.key === 'weight' ? resolveAthleteWeight(athlete) : athlete[def.key],
          personaLabels,
        ),
      })),
    [athlete, personaLabels],
  )

  const sourceFields = useMemo<IntervalsFieldRow[]>(() => {
    const baseFields = allFields ?? derivedFields
    const resolvedWeight = resolveAthleteWeight(athlete)
    if (resolvedWeight == null) return baseFields
    const formattedWeight = formatRawValue(resolvedWeight, personaLabels)
    // `allFields` externo puede traer `weight` crudo/vacío (p. ej. weight
    // null con icu_weight presente): se resuelve igual que el KPI sin
    // duplicar filas ni tocar una fila `weight` que ya tenga valor.
    return baseFields.map((row) => {
      if (row.key !== 'weight') return row
      if (formatRawValue(row.value, personaLabels) !== EMPTY_VALUE) return row
      return { ...row, value: formattedWeight }
    })
  }, [allFields, athlete, derivedFields, personaLabels])

  const filteredFields = useMemo(() => {
    const sorted = [...sourceFields].sort((a, b) => {
      const groupCmp = (a.group || personaLabels.noGroup).localeCompare(
        b.group || personaLabels.noGroup,
        personaLabels.locale,
      )
      if (groupCmp !== 0) return groupCmp
      return (a.key || '').localeCompare(b.key || '', personaLabels.locale)
    })
    const normalizedQuery = query.trim().toLowerCase()
    if (!normalizedQuery) return sorted
    return sorted.filter((row) =>
      `${row.key ?? ''} ${row.group ?? ''} ${formatRawValue(row.value, personaLabels)}`
        .toLowerCase()
        .includes(normalizedQuery),
    )
  }, [query, sourceFields, personaLabels])

  const totalPages = Math.max(
    1,
    Math.ceil(filteredFields.length / pageSize),
  )
  const effectivePage = Math.min(page, totalPages - 1)
  const pageRows = filteredFields.slice(
    effectivePage * pageSize,
    (effectivePage + 1) * pageSize,
  )

  // Cabeceras de grupo dentro de la página visible, en orden de aparición.
  const pageEntries: PageEntry[] = []
  let lastGroup: string | null = null
  pageRows.forEach((row, rowIndex) => {
    const group = row.group?.trim() ? row.group : personaLabels.noGroup
    if (group !== lastGroup) {
      pageEntries.push({ type: 'group', group })
      lastGroup = group
    }
    pageEntries.push({
      type: 'field',
      row,
      group,
      fieldIndex: effectivePage * pageSize + rowIndex,
    })
  })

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

  const fullName =
    athlete.name?.trim() ||
    [athlete.firstname?.trim(), athlete.lastname?.trim()].filter(Boolean).join(' ') ||
    personaLabels.noName
  const initials = getInitials(
    fullName === personaLabels.noName ? '' : fullName,
    athlete.id,
  )
  const location =
    [athlete.city?.trim(), athlete.state?.trim(), athlete.country?.trim()]
      .filter(Boolean)
      .join(' · ') || EMPTY_VALUE
  const birth = parseBirthDate(athlete.icu_date_of_birth, personaLabels.locale)
  const athleteWeight = resolveAthleteWeight(athlete)
  // La página manda: si no pasa `units`, se derivan del propio atleta.
  const effectiveUnits = units ?? deriveUnitsFromAthlete(athlete)
  // El IMC se calcula siempre con kg/m (valores crudos de la API) y se
  // muestra igual; solo cambia la unidad pintada del peso/altura.
  const bmi = computeBmi(athleteWeight, athlete.height)
  const heightCm = heightToCm(athlete.height)
  const displayWeight = convertWeight(athleteWeight, effectiveUnits)
  const displayHeight = convertHeight(heightCm, effectiveUnits)
  const bio = athlete.bio?.trim() || null
  const missingHeight = heightCm == null
  const missingBirth = birth == null
  const profileIncompleteMessage =
    missingHeight && missingBirth
      ? (personaLabels.profileIncompleteMissingBoth ??
        DEFAULT_PERSONA_LABELS.profileIncompleteMissingBoth)
      : missingHeight
        ? (personaLabels.profileIncompleteMissingHeight ??
          DEFAULT_PERSONA_LABELS.profileIncompleteMissingHeight)
        : missingBirth
          ? (personaLabels.profileIncompleteMissingBirth ??
            DEFAULT_PERSONA_LABELS.profileIncompleteMissingBirth)
          : null

  const kpis: PersonaKpi[] = [
    {
      key: 'weight',
      label: personaLabels.weightLabel,
      icon: Scale,
      value:
        displayWeight != null
          ? `${formatNumber(displayWeight.value, 1, personaLabels.locale)} ${
              displayWeight.unit === 'lb'
                ? personaLabels.weightUnitLb ?? DEFAULT_PERSONA_LABELS.weightUnitLb
                : 'kg'
            }`
          : EMPTY_VALUE,
    },
    {
      key: 'height',
      label: personaLabels.heightLabel,
      icon: Ruler,
      value:
        displayHeight != null
          ? `${formatNumber(displayHeight.value, 1, personaLabels.locale)} ${
              displayHeight.unit === 'in'
                ? personaLabels.heightUnitIn ?? DEFAULT_PERSONA_LABELS.heightUnitIn
                : 'cm'
            }`
          : EMPTY_VALUE,
    },
    {
      key: 'bmi',
      label: personaLabels.bmiLabel,
      icon: Gauge,
      value: bmi != null ? formatNumber(bmi, 1, personaLabels.locale) : EMPTY_VALUE,
      sub: bmi != null ? personaLabels.bmiSub : undefined,
    },
    {
      key: 'age',
      label: personaLabels.ageLabel,
      icon: CalendarDays,
      value: birth?.age != null ? `${birth.age} ${personaLabels.ageSuffix}` : EMPTY_VALUE,
      sub: birth?.formatted,
    },
    {
      key: 'timezone',
      label: personaLabels.timezoneLabel,
      icon: Clock,
      value: athlete.timezone?.trim() || EMPTY_VALUE,
    },
  ]

  const details: Array<{ key: string; label: string; value: string }> = [
    { key: 'sex', label: personaLabels.sexLabel, value: formatSex(athlete.sex, personaLabels) },
    {
      key: 'dob',
      label: personaLabels.birthDateLabel,
      value:
        birth?.formatted ??
        (typeof athlete.icu_date_of_birth === 'string' &&
        athlete.icu_date_of_birth.trim()
          ? athlete.icu_date_of_birth
          : EMPTY_VALUE),
    },
    {
      key: 'timezone',
      label: personaLabels.timezoneLabel,
      value: athlete.timezone?.trim() || EMPTY_VALUE,
    },
  ]

  const sportSettings: IntervalsSportSettings[] = athlete.sportSettings ?? []

  return (
    <div className="space-y-10 sm:space-y-12">
      {/* 1) Ficha principal */}
      <section aria-label={personaLabel} className={`${CARD_CLASS} p-5 sm:p-8`}>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div
            aria-hidden="true"
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-blue-600 text-2xl font-bold text-white shadow-lg sm:h-20 sm:w-20"
          >
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-blue-600 uppercase">
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              {personaLabel}
            </p>
            <h2 className="mt-1 truncate text-2xl font-bold text-gray-900 sm:text-3xl">
              {fullName}
            </h2>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-gray-600">
              <MapPin className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
              {location}
            </p>
            {athlete.id ? (
              <p className="mt-1 text-xs text-gray-500">
                {personaLabels.athleteIdLabel}{' '}
                <span className="font-mono break-all">{athlete.id}</span>
              </p>
            ) : null}
            {bio ? (
              <p className="mt-3 max-w-3xl text-sm leading-relaxed text-gray-700">
                {bio}
              </p>
            ) : null}
          </div>
        </div>

        {profileIncompleteMessage ? (
          <div className="mt-5 flex gap-3 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
            <Info
              className="mt-0.5 h-5 w-5 shrink-0 text-blue-500"
              aria-hidden="true"
            />
            <p>
              <strong>
                {personaLabels.profileIncompleteTitle ??
                  DEFAULT_PERSONA_LABELS.profileIncompleteTitle}
              </strong>{' '}
              {profileIncompleteMessage}
            </p>
          </div>
        ) : null}

        <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-gray-100 pt-5 sm:grid-cols-3">
          {details.map((detail) => (
            <div key={detail.key}>
              <dt className="text-xs font-medium tracking-wide text-gray-500 uppercase">
                {detail.label}
              </dt>
              <dd className="mt-1 font-medium break-words text-gray-900">
                {detail.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* KPIs corporales */}
      <section
        aria-label={personaLabels.bodyDataAriaLabel}
        className="grid grid-cols-2 gap-4 lg:grid-cols-5"
      >
        {kpis.map((kpi) => (
          <div
            key={kpi.key}
            className="bg-white/90 backdrop-blur-xl border border-gray-200/50 rounded-2xl p-4 shadow-lg transition-shadow hover:shadow-xl"
          >
            <div className="flex items-center gap-3">
              <div className="shrink-0 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 p-2 shadow-lg">
                <kpi.icon className="h-5 w-5 text-white" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium tracking-wide text-gray-500 uppercase">
                  {kpi.label}
                </p>
                <p className="font-bold break-all text-gray-900">{kpi.value}</p>
                {kpi.sub ? (
                  <p className="text-xs text-gray-500">{kpi.sub}</p>
                ) : null}
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* 2) Explorador: todos los campos */}
      <section aria-label={allFieldsLabel} className={`${CARD_CLASS} p-5 sm:p-6`}>
        <button
          type="button"
          onClick={() => {
            setAllFieldsOpen((open) => !open)
            setExpandedFieldIndex(null)
          }}
          aria-expanded={allFieldsOpen}
          className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          <span className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-gray-900">{allFieldsLabel}</h2>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
              {sourceFields.length} {personaLabels.fieldsCountSuffix}
            </span>
          </span>
          <ChevronDown
            className={`h-6 w-6 shrink-0 text-blue-600 transition-transform duration-300 ${allFieldsOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {allFieldsOpen && (
          <>

        <div className="relative mt-4">
          <Search
            className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(0)
              setExpandedFieldIndex(null)
            }}
            placeholder={searchFieldsLabel}
            aria-label={searchFieldsLabel}
            className="w-full rounded-xl border border-gray-300 bg-white py-2.5 pr-4 pl-10 text-sm text-gray-900 shadow-sm transition-colors outline-none hover:border-blue-300 focus-visible:border-blue-500 focus-visible:ring-3 focus-visible:ring-blue-500/40"
          />
        </div>

        {sourceFields.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-500">
            {personaLabels.noFieldsAvailable}
          </p>
        ) : pageRows.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-500">{noResultsLabel}</p>
        ) : (
          <div className="mt-4">
            <table className="w-full table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[30%]" />
                <col className="w-[20%]" />
                <col className="w-[50%]" />
              </colgroup>
              <thead>
                <tr className="border-b border-gray-200 text-xs tracking-wide text-gray-500 uppercase">
                  <th scope="col" className="truncate px-3 py-2.5 font-semibold">
                    {fieldLabel}
                  </th>
                  <th scope="col" className="truncate px-3 py-2.5 font-semibold">
                    {groupLabel}
                  </th>
                  <th scope="col" className="truncate px-3 py-2.5 font-semibold">
                    {valueLabel}
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageEntries.map((entry) => {
                  if (entry.type === 'group') {
                    return (
                      <tr key={`group-${entry.group}`} className="bg-blue-50/60">
                        <th
                          scope="colgroup"
                          colSpan={3}
                          className="px-3 py-2 text-xs font-semibold tracking-wide text-blue-900 uppercase"
                        >
                          <span className="block truncate" title={entry.group}>
                            {entry.group}
                          </span>
                        </th>
                      </tr>
                    )
                  }

                  const keyText = entry.row.key?.trim() ? entry.row.key : EMPTY_VALUE
                  const valueText = formatRawValue(entry.row.value, personaLabels)
                  const isExpanded = expandedFieldIndex === entry.fieldIndex
                  const detailId = `intervals-field-detail-${entry.fieldIndex}`
                  const toggleLabel = isExpanded
                    ? hideFieldDetailsLabel
                    : viewFieldDetailsLabel
                  const toggleField = () =>
                    setExpandedFieldIndex((current) =>
                      current === entry.fieldIndex ? null : entry.fieldIndex,
                    )
                  // La fila solo responde si el foco está en ella misma;
                  // si viene del botón chevron anidado, manda su
                  // activación nativa (sin doble toggle).
                  const onRowKeyDown = (
                    event: KeyboardEvent<HTMLTableRowElement>,
                  ) => {
                    if (event.target !== event.currentTarget) return
                    if (event.key !== 'Enter' && event.key !== ' ') return
                    event.preventDefault()
                    toggleField()
                  }

                  return (
                    <Fragment key={`${entry.fieldIndex}-${entry.row.key ?? ''}`}>
                      <tr
                        tabIndex={0}
                        onClick={toggleField}
                        onKeyDown={onRowKeyDown}
                        aria-expanded={isExpanded}
                        aria-controls={isExpanded ? detailId : undefined}
                        className={`cursor-pointer border-b border-gray-100 last:border-0 outline-none hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/60 ${isExpanded ? 'bg-blue-50/50' : ''}`}
                      >
                        <td className="max-w-0 overflow-hidden px-3 py-2.5 text-gray-900">
                          <span
                            className="block truncate font-mono text-xs"
                            title={keyText}
                          >
                            {keyText}
                          </span>
                        </td>
                        <td className="max-w-0 overflow-hidden px-3 py-2.5 text-gray-600">
                          <span className="block truncate" title={entry.group}>
                            {entry.group}
                          </span>
                        </td>
                        <td className="max-w-0 overflow-hidden px-3 py-2.5 text-gray-700">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="min-w-0 flex-1 truncate"
                              title={valueText}
                            >
                              {valueText}
                            </span>
                            <button
                              type="button"
                              id={`intervals-field-toggle-${entry.fieldIndex}`}
                              onClick={(event) => {
                                event.stopPropagation()
                                toggleField()
                              }}
                              aria-expanded={isExpanded}
                              aria-controls={isExpanded ? detailId : undefined}
                              aria-label={`${toggleLabel}: ${keyText}`}
                              title={toggleLabel}
                              className="shrink-0 rounded-full p-1 text-gray-400 transition-colors outline-none hover:bg-gray-100 hover:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500/60"
                            >
                              <ChevronDown
                                className={`h-4 w-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded ? (
                        <tr
                          id={detailId}
                          className="border-b border-gray-100 bg-blue-50/40"
                        >
                          <td colSpan={3} className="px-3 py-3">
                            <dl className="grid gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,5fr)]">
                              <div className="min-w-0">
                                <dt className="text-[11px] font-semibold tracking-wide text-gray-500 uppercase">
                                  {fieldLabel}
                                </dt>
                                <dd className="mt-0.5 text-sm break-all text-gray-900">
                                  {keyText}
                                </dd>
                              </div>
                              <div className="min-w-0">
                                <dt className="text-[11px] font-semibold tracking-wide text-gray-500 uppercase">
                                  {groupLabel}
                                </dt>
                                <dd className="mt-0.5 text-sm break-words text-gray-700">
                                  {entry.group}
                                </dd>
                              </div>
                              <div className="min-w-0">
                                <dt className="text-[11px] font-semibold tracking-wide text-gray-500 uppercase">
                                  {valueLabel}
                                </dt>
                                <dd className="mt-0.5 text-sm break-words text-gray-700">
                                  {valueText}
                                </dd>
                              </div>
                            </dl>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4">
          <Pagination
            page={effectivePage}
            pageSize={pageSize}
            totalItems={filteredFields.length}
            onPageChange={(nextPage) => {
              setPage(nextPage)
              setExpandedFieldIndex(null)
            }}
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setExpandedFieldIndex(null)
            }}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            labels={paginationLabels}
          />
        </div>
          </>
        )}
      </section>

      {/* 3) Ajustes por deporte */}
      <section
        aria-label={personaLabels.sportSettingsAriaLabel}
        className={`${CARD_CLASS} p-5 sm:p-6`}
      >
        <button
          type="button"
          onClick={() => setSportSettingsOpen((open) => !open)}
          aria-expanded={sportSettingsOpen}
          className="flex w-full flex-wrap items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          <div className="shrink-0 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 p-2 shadow-lg">
            <Gauge className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900">
              {personaLabels.sportSettingsTitle}
            </h2>
            <p className="text-sm text-gray-600">{personaLabels.sportSettingsSubtitle}</p>
          </div>
          <ChevronDown
            className={`ml-auto h-6 w-6 shrink-0 text-blue-600 transition-transform duration-300 ${sportSettingsOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {sportSettingsOpen && (
          <>

        <div className="mt-3 flex gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <Info
            className="mt-0.5 h-5 w-5 shrink-0 text-blue-500"
            aria-hidden="true"
          />
          <p>
            <strong>{personaLabels.sportSettingsInfoTitle}</strong>{' '}
            {personaLabels.sportSettingsInfoBody}
          </p>
        </div>

        {sportSettings.length === 0 ? (
          <div className={`${CARD_CLASS} mt-4 p-5 text-sm text-gray-600`}>
            {personaLabels.sportSettingsEmpty}
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {sportSettings.map((settings, index) => {
              const label = sportLabel(settings, personaLabels)
              const code = sportCode(settings)
              const SportIcon = sportIcon(code)
              // `pace_units` por deporte de la API (no tipado en el
              // contrato): 'MINS_KM' run, 'SECS_100M' swim, null ride.
              const paceKind = resolvePaceKind(
                (settings as { pace_units?: unknown }).pace_units,
                code,
              )
              const metrics = buildSportMetrics(settings, personaLabels, effectiveUnits, paceKind)
              const subtitle =
                settings.types && settings.types.length > 0
                  ? settings.types.join(' · ')
                  : code
              const hasZones =
                (settings.power_zones?.length ?? 0) > 0 ||
                (settings.hr_zones?.length ?? 0) > 0 ||
                (settings.pace_zones?.length ?? 0) > 0

              return (
                <article
                  key={settings.id ?? `${label}-${index}`}
                  className={`${CARD_CLASS} p-5`}
                >
                  <header className="flex items-center gap-3">
                    <div className="shrink-0 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 p-2.5 shadow-lg">
                      <SportIcon className="h-6 w-6 text-white" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-lg font-bold text-gray-900">
                        {label}
                      </h3>
                      {subtitle && subtitle !== label ? (
                        <p className="truncate text-xs text-gray-500">{subtitle}</p>
                      ) : null}
                    </div>
                  </header>

                  {metrics.length > 0 ? (
                    <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {metrics.map((metric) => (
                        <div
                          key={metric.key}
                          className="rounded-xl bg-blue-50/60 px-3 py-2.5"
                        >
                          <dt className="text-[11px] font-medium tracking-wide text-gray-500 uppercase">
                            {metric.label}
                          </dt>
                          <dd className="mt-0.5 font-semibold text-gray-900">
                            {metric.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className="mt-4 text-sm text-gray-500">
                      {personaLabels.noThresholdsDefined}
                    </p>
                  )}

                  {hasZones ? (
                    <div className="mt-5 space-y-4">
                      <ZoneBar
                        title={personaLabels.powerZonesTitle}
                        zones={settings.power_zones}
                        names={settings.power_zone_names}
                        formatValue={(value) =>
                          `${formatNumber(value, 1, personaLabels.locale)} W`
                        }
                        formatNumericRange={(zone) =>
                          formatUnitRangeLabel(zone, personaLabels.locale, '%')
                        }
                        numericOpenEndedThreshold={900}
                        zoneFallbackPrefix={personaLabels.zoneFallbackPrefix}
                        zonesCountSuffix={personaLabels.zonesCountSuffix}
                      />
                      <ZoneBar
                        title={personaLabels.hrZonesTitle}
                        zones={settings.hr_zones}
                        names={settings.hr_zone_names}
                        formatValue={(value) =>
                          `${formatNumber(value, 1, personaLabels.locale)} ${
                            personaLabels.hrUnit ?? DEFAULT_PERSONA_LABELS.hrUnit
                          }`
                        }
                        formatNumericRange={(zone) =>
                          formatUnitRangeLabel(
                            zone,
                            personaLabels.locale,
                            personaLabels.hrUnit ?? DEFAULT_PERSONA_LABELS.hrUnit ?? 'bpm',
                          )
                        }
                        zoneFallbackPrefix={personaLabels.zoneFallbackPrefix}
                        zonesCountSuffix={personaLabels.zonesCountSuffix}
                      />
                      <ZoneBar
                        title={personaLabels.paceZonesTitle}
                        zones={settings.pace_zones}
                        names={settings.pace_zone_names}
                        formatValue={(value) =>
                          formatPace(value, personaLabels.locale, effectiveUnits, paceKind)
                        }
                        zoneFallbackPrefix={personaLabels.zoneFallbackPrefix}
                        zonesCountSuffix={personaLabels.zonesCountSuffix}
                      />
                    </div>
                  ) : (
                    <p className="mt-4 text-xs text-gray-500">
                      {personaLabels.noZonesDefined}
                    </p>
                  )}
                </article>
              )
            })}
          </div>
        )}
          </>
        )}
      </section>
    </div>
  )
}

export default IntervalsPersona
