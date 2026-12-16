'use client'

import { useMemo, useState } from 'react'
import { CalendarDays, Clock, Sparkles } from 'lucide-react'
import { ActivityTypeIcon } from '@/components/intervals/activity-type-icons'
import Pagination, { type PaginationLabels } from '@/components/intervals/Pagination'
import type {
  IntervalsActivity,
  IntervalsLabels,
  IntervalsPlannedEvent,
  IntervalsWellnessDay,
} from '@/lib/intervals/types'
import { METRIC_UNITS, metersToKmOrMi } from '@/lib/intervals/units'
import type { IntervalsUnits } from '@/lib/intervals/units'

/**
 * Etiquetas propias de esta vista. Se intersectan con `Partial<IntervalsLabels>`
 * (contrato T1) para aceptar el objeto de etiquetas del coordinador sin dejar
 * de poder traducir textos que solo usa la planificación.
 */
export interface IntervalsPlanLabels {
  locale?: string
  weeklyPlanning?: string
  planning?: string
  noPlannedEvents?: string
  dayWithoutEvents?: string
  noDate?: string
  untitledEvent?: string
  showMore?: string
  showLess?: string
  plannedEvent?: string
  plannedEvents?: string
  doneActivities?: string
  noActivityRecord?: string
  untitledActivity?: string
  workoutStep?: string
  workoutSteps?: string
  duration?: string
  restingHR?: string
  restingHRUnit?: string
  readiness?: string
  sleep?: string
  upcoming?: string
  recent?: string
  tsbChip?: string
  tsbTransition?: string
  tsbFresh?: string
  tsbOptimal?: string
  tsbHighLoad?: string
  tsbHighRisk?: string
  plannedLoad?: string
  doneLoad?: string
}

export interface IntervalsPlanProps {
  events: IntervalsPlannedEvent[]
  /**
   * Actividades realizadas para la vista «día unido» (T36). Sin prop
   * (`undefined`) la vista se ve como hasta hoy; un array vacío explícito
   * significa «datos cableados, sin actividades» y activa el chip
   * «sin registro» en los días planificados sin actividad.
   */
  activities?: IntervalsActivity[]
  /** Wellness por día (join por `id` YYYY-MM-DD). Sin prop, sin chips. */
  wellnessDays?: IntervalsWellnessDay[]
  /** Unidades de visualización; por defecto métrico (km). */
  units?: IntervalsUnits
  labels?: Partial<IntervalsLabels> & IntervalsPlanLabels
}

const DEFAULT_DAYS_PER_PAGE = 7
const DAYS_PER_PAGE_OPTIONS: number[] = [7, 14, 28]
const UNDATED_DAY_KEY = '__no_date__'
const LONG_DESCRIPTION_LENGTH = 160

type PlanTab = 'upcoming' | 'recent'

interface DayGroup {
  key: string
  label: string
  events: IntervalsPlannedEvent[]
  activities: IntervalsActivity[]
  wellness: IntervalsWellnessDay | null
}

function dayKeyFromStart(startDateLocal: string | null | undefined): string | null {
  if (!startDateLocal) return null
  const match = startDateLocal.match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : null
}

function timeFromStart(startDateLocal: string | null | undefined): string | null {
  if (!startDateLocal) return null
  const match = startDateLocal.match(/T(\d{2}:\d{2})/)
  if (!match) return null
  return match[1] === '00:00' ? null : match[1]
}

function formatDayLabel(dayKey: string, locale: string): string {
  const [year, month, day] = dayKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  const label = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

function nextDayKey(dayKey: string): string {
  const [year, month, day] = dayKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + 1))
  return date.toISOString().slice(0, 10)
}

function compareEvents(
  left: IntervalsPlannedEvent,
  right: IntervalsPlannedEvent,
  locale: string,
): number {
  const leftTime = timeFromStart(left.start_date_local) ?? '99:99'
  const rightTime = timeFromStart(right.start_date_local) ?? '99:99'
  if (leftTime !== rightTime) return leftTime.localeCompare(rightTime)
  return (left.name ?? '').localeCompare(right.name ?? '', locale)
}

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** Fecha local actual como `YYYY-MM-DD` (comparable por strings con dayKey). */
function todayLocalKey(): string {
  const now = new Date()
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

/** Segundos a `h:mm:ss` si hay horas; si no, `m:ss` (compacto, como zonas). */
function formatCompactDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(rest)}` : `${minutes}:${pad2(rest)}`
}

/** Segundos de sueño a `h:mm` (p. ej. 27000 → "7:30"), como en Wellness. */
function formatSleepDuration(totalSeconds: number): string {
  const totalMinutes = Math.round(totalSeconds / 60)
  return `${Math.floor(totalMinutes / 60)}:${pad2(totalMinutes % 60)}`
}

function formatInteger(value: number, locale: string): string {
  return Math.round(value).toLocaleString(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })
}

function dayKeyFromActivity(activity: IntervalsActivity): string | null {
  return dayKeyFromStart(activity.start_date_local) ?? dayKeyFromStart(activity.start_date)
}

function compareActivities(
  left: IntervalsActivity,
  right: IntervalsActivity,
  locale: string,
): number {
  const leftTime =
    timeFromStart(left.start_date_local) ?? timeFromStart(left.start_date) ?? '99:99'
  const rightTime =
    timeFromStart(right.start_date_local) ?? timeFromStart(right.start_date) ?? '99:99'
  if (leftTime !== rightTime) return leftTime.localeCompare(rightTime)
  const byName = (left.name ?? '').localeCompare(right.name ?? '', locale)
  return byName !== 0 ? byName : left.id.localeCompare(right.id, locale)
}

interface WorkoutDocSummary {
  stepsCount: number | null
  totalSecs: number | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumberValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function positiveFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/** Duración legible de un paso suelto, solo en campos inequívocos de segundos. */
function stepDurationSecs(step: Record<string, unknown>): number | null {
  return (
    positiveFiniteNumber(step.durationSecs) ??
    positiveFiniteNumber(step.duration_secs) ??
    positiveFiniteNumber(step.secs) ??
    positiveFiniteNumber(step.duration)
  )
}

/**
 * Cuenta pasos hoja recorriendo `steps` (los bloques con `steps` anidados no
 * cuentan como paso) y suma duraciones solo si TODOS los pasos aportan una
 * duración legible; en caso contrario el total es `null` (no se inventa una
 * suma parcial). Un bloque con `reps`/`repetitions` legible multiplica; si el
 * multiplicador está presente pero no es legible, el total queda incompleto.
 */
function summarizeStepList(steps: unknown[]): { count: number; totalSecs: number | null } {
  let count = 0
  let totalSecs = 0
  let complete = true

  for (const entry of steps) {
    if (typeof entry === 'string') {
      if (entry.trim()) count += 1
      complete = false
      continue
    }
    if (!isRecord(entry)) {
      complete = false
      continue
    }

    const nestedSteps = entry.steps
    if (Array.isArray(nestedSteps)) {
      const nested = summarizeStepList(nestedSteps)
      count += nested.count
      const reps =
        positiveFiniteNumber(entry.reps) ?? positiveFiniteNumber(entry.repetitions)
      if (reps !== null) {
        if (nested.totalSecs !== null) totalSecs += nested.totalSecs * reps
        else complete = false
      } else if ('reps' in entry || 'repetitions' in entry || entry.type === 'repeat') {
        complete = false
      } else if (nested.totalSecs !== null) {
        totalSecs += nested.totalSecs
      } else {
        complete = false
      }
      continue
    }

    count += 1
    const duration = stepDurationSecs(entry)
    if (duration === null) complete = false
    else totalSecs += duration
  }

  return { count, totalSecs: complete && count > 0 ? totalSecs : null }
}

/**
 * Preview breve de `workout_doc`: nº de pasos de `steps` y duración total
 * solo si se puede derivar sin inventar (el `durationSecs` explícito del
 * documento manda sobre la suma de pasos). Estructura no legible → `null`.
 */
function summarizeWorkoutDoc(workoutDoc: unknown): WorkoutDocSummary {
  if (!isRecord(workoutDoc)) return { stepsCount: null, totalSecs: null }

  const explicitTotal =
    positiveFiniteNumber(workoutDoc.durationSecs) ??
    positiveFiniteNumber(workoutDoc.duration_secs)

  let stepsCount: number | null = null
  let totalSecs = explicitTotal
  if (Array.isArray(workoutDoc.steps) && workoutDoc.steps.length > 0) {
    const summary = summarizeStepList(workoutDoc.steps)
    stepsCount = summary.count > 0 ? summary.count : null
    totalSecs = explicitTotal ?? summary.totalSecs
  }

  return { stepsCount, totalSecs }
}

/**
 * Agrupa por día y genera también los días sin eventos entre el primero y el
 * último día con eventos, para que la semana se lea completa (días libres
 * incluidos) y la paginación cuente días como ítems. Los eventos sin fecha
 * válida cierran la lista en un grupo propio.
 *
 * Vista «día unido» (T36): actividades y wellness se unen por la parte de
 * fecha local (`start_date_local`/`start_date` y el `id` YYYY-MM-DD). Solo se
 * leen al construir cada grupo generado desde los eventos, así que una
 * actividad o wellness fuera del rango primero–último evento nunca crea un
 * día nuevo ni se muestra; dentro del rango sí aparece bajo su día aunque
 * ese día no tenga evento planificado.
 */
function buildDayGroups(
  events: IntervalsPlannedEvent[],
  activities: IntervalsActivity[] | undefined,
  wellnessDays: IntervalsWellnessDay[] | undefined,
  noDateLabel: string,
  locale: string,
): DayGroup[] {
  const byDay = new Map<string, IntervalsPlannedEvent[]>()
  const undated: IntervalsPlannedEvent[] = []

  for (const event of events) {
    const dayKey = dayKeyFromStart(event.start_date_local)
    if (!dayKey) {
      undated.push(event)
      continue
    }
    const dayEvents = byDay.get(dayKey)
    if (dayEvents) {
      dayEvents.push(event)
    } else {
      byDay.set(dayKey, [event])
    }
  }

  const activitiesByDay = new Map<string, IntervalsActivity[]>()
  for (const activity of activities ?? []) {
    const dayKey = dayKeyFromActivity(activity)
    if (!dayKey) continue
    const dayActivities = activitiesByDay.get(dayKey)
    if (dayActivities) {
      dayActivities.push(activity)
    } else {
      activitiesByDay.set(dayKey, [activity])
    }
  }

  const wellnessByDay = new Map<string, IntervalsWellnessDay>()
  for (const day of wellnessDays ?? []) {
    const dayKey = dayKeyFromStart(day.id)
    // Primera entrada por día: el `id` debería ser único por fecha.
    if (!dayKey || wellnessByDay.has(dayKey)) continue
    wellnessByDay.set(dayKey, day)
  }

  const datedKeys = [...byDay.keys()].sort()
  const groups: DayGroup[] = []

  if (datedKeys.length > 0) {
    let dayKey = datedKeys[0]
    const lastDayKey = datedKeys[datedKeys.length - 1]
    while (dayKey <= lastDayKey) {
      const dayEvents = byDay.get(dayKey) ?? []
      groups.push({
        key: dayKey,
        label: formatDayLabel(dayKey, locale),
        events: [...dayEvents].sort((left, right) => compareEvents(left, right, locale)),
        activities: [...(activitiesByDay.get(dayKey) ?? [])].sort((left, right) =>
          compareActivities(left, right, locale),
        ),
        wellness: wellnessByDay.get(dayKey) ?? null,
      })
      dayKey = nextDayKey(dayKey)
    }
  }

  if (undated.length > 0) {
    groups.push({
      key: UNDATED_DAY_KEY,
      label: noDateLabel,
      events: [...undated].sort((left, right) => compareEvents(left, right, locale)),
      // Sin fecha no hay join posible: el grupo «sin fecha» nunca recibe
      // actividades ni wellness.
      activities: [],
      wellness: null,
    })
  }

  return groups
}

/**
 * Separa por `today` (clave local YYYY-MM-DD): `>= today` a próximos y
 * `< today` a recientes. Sin fecha válida no hay pasado que mostrar, así que
 * queda en próximos (donde ya cerraba el grupo «sin fecha»).
 */
function partitionEventsByToday(
  events: IntervalsPlannedEvent[],
  todayKey: string,
): { upcomingEvents: IntervalsPlannedEvent[]; recentEvents: IntervalsPlannedEvent[] } {
  const upcomingEvents: IntervalsPlannedEvent[] = []
  const recentEvents: IntervalsPlannedEvent[] = []
  for (const event of events) {
    const dayKey = dayKeyFromStart(event.start_date_local)
    if (!dayKey || dayKey >= todayKey) upcomingEvents.push(event)
    else recentEvents.push(event)
  }
  return { upcomingEvents, recentEvents }
}

/** TSB del día (CTL − ATL del wellness); sin ambos datos, `null`. */
function tsbFromWellness(day: IntervalsWellnessDay | null): number | null {
  if (!day || !isFiniteNumber(day.ctl) || !isFiniteNumber(day.atl)) return null
  return day.ctl - day.atl
}

interface ResolvedFormLoadLabels {
  tsbChip: string
  tsbTransition: string
  tsbFresh: string
  tsbOptimal: string
  tsbHighLoad: string
  tsbHighRisk: string
  plannedLoad: string
  doneLoad: string
}

/** Zona de forma por TSB, con los cortes de S2/S3 (sin solapes en los bordes). */
function formZoneForTsb(
  tsb: number,
  labels: ResolvedFormLoadLabels,
): { label: string; className: string } {
  if (tsb >= 20) {
    return {
      label: labels.tsbTransition,
      className: 'bg-blue-100 text-blue-800 ring-blue-200/70',
    }
  }
  if (tsb >= 5) {
    return {
      label: labels.tsbFresh,
      className: 'bg-emerald-100 text-emerald-800 ring-emerald-200/70',
    }
  }
  if (tsb >= -10) {
    return {
      label: labels.tsbOptimal,
      className: 'bg-indigo-100 text-indigo-800 ring-indigo-200/70',
    }
  }
  if (tsb >= -30) {
    return {
      label: labels.tsbHighLoad,
      className: 'bg-amber-100 text-amber-800 ring-amber-200/70',
    }
  }
  return {
    label: labels.tsbHighRisk,
    className: 'bg-red-100 text-red-800 ring-red-200/70',
  }
}

function formatTsb(value: number, locale: string): string {
  return value.toLocaleString(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })
}

/**
 * Carga planificada del día: suma en eventos WORKOUT de `icu_training_load`,
 * con `load_target` solo si el primero no es un número finito. Ambos campos
 * llegan en runtime pero aún no están en `IntervalsPlannedEvent`, así que se
 * leen de forma defensiva desde `unknown`.
 */
function plannedLoadForEvents(events: IntervalsPlannedEvent[]): number {
  let total = 0
  for (const event of events) {
    if ((event.category ?? '').trim().toUpperCase() !== 'WORKOUT') continue
    const fields = event as IntervalsPlannedEvent & {
      icu_training_load?: unknown
      load_target?: unknown
    }
    const value =
      finiteNumberValue(fields.icu_training_load) ?? finiteNumberValue(fields.load_target)
    if (value !== null) total += value
  }
  return total
}

/** Carga realizada del día: suma de `icu_training_load` de las actividades. */
function doneLoadForActivities(activities: IntervalsActivity[]): number {
  let total = 0
  for (const activity of activities) {
    const value = finiteNumberValue(activity.icu_training_load)
    if (value !== null) total += value
  }
  return total
}

interface ResolvedPlanLabels {
  untitledEvent: string
  showMore: string
  showLess: string
  workoutStep: string
  workoutSteps: string
  duration: string
  locale: string
  /** El preview solo se pinta con props nuevas (T36); sin ellas, como hoy. */
  showWorkoutPreview: boolean
}

interface ResolvedWellnessLabels {
  restingHR: string
  restingHRUnit: string
  readiness: string
  sleep: string
}

function PlannedEventItem({
  event,
  labels,
}: {
  event: IntervalsPlannedEvent
  labels: ResolvedPlanLabels
}) {
  const [expanded, setExpanded] = useState(false)
  const description = event.description?.trim() ?? ''
  const isLongDescription = description.length > LONG_DESCRIPTION_LENGTH
  const time = timeFromStart(event.start_date_local)
  const workoutSummary = labels.showWorkoutPreview
    ? summarizeWorkoutDoc(event.workout_doc)
    : { stepsCount: null, totalSecs: null }
  const badges = [event.type, event.category]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim())
    .filter((value, index, values) => values.indexOf(value) === index)

  return (
    <li className="rounded-xl border border-gray-200/60 bg-white/70 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium text-gray-900">
          {event.name?.trim() || labels.untitledEvent}
        </span>
        {badges.map((badge, index) => (
          <span
            key={`${badge}-${index}`}
            className={
              index === 0
                ? 'rounded-full bg-gradient-to-r from-blue-500 to-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white'
                : 'rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600'
            }
          >
            {badge}
          </span>
        ))}
        {time ? (
          <span className="inline-flex items-center gap-1 text-xs text-gray-500">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {time}
          </span>
        ) : null}
      </div>
      {workoutSummary.stepsCount !== null || workoutSummary.totalSecs !== null ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {workoutSummary.stepsCount !== null ? (
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 tabular-nums">
              {workoutSummary.stepsCount.toLocaleString(labels.locale)}{' '}
              {workoutSummary.stepsCount === 1 ? labels.workoutStep : labels.workoutSteps}
            </span>
          ) : null}
          {workoutSummary.totalSecs !== null ? (
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 tabular-nums">
              {labels.duration} {formatCompactDuration(workoutSummary.totalSecs)}
            </span>
          ) : null}
        </div>
      ) : null}
      {description ? (
        <div className="mt-1">
          <p
            className={`text-sm whitespace-pre-line text-gray-600 ${
              expanded ? '' : 'line-clamp-3'
            }`}
          >
            {description}
          </p>
          {isLongDescription ? (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              className="mt-1 text-xs font-semibold text-blue-600 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 focus-visible:outline-none"
            >
              {expanded ? labels.showLess : labels.showMore}
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

function DoneActivityItem({
  activity,
  locale,
  units,
  untitledActivity,
}: {
  activity: IntervalsActivity
  locale: string
  units: IntervalsUnits
  untitledActivity: string
}) {
  const effectiveType = activity.type?.trim() || activity.sub_type?.trim() || undefined
  const rawDuration = isFiniteNumber(activity.moving_time)
    ? activity.moving_time
    : activity.elapsed_time
  const metaParts: string[] = []
  if (isFiniteNumber(rawDuration) && rawDuration >= 0) {
    metaParts.push(formatCompactDuration(rawDuration))
  }
  const distance = metersToKmOrMi(activity.distance, units)
  if (distance && distance.value >= 0) {
    metaParts.push(
      `${distance.value.toLocaleString(locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} ${distance.unit}`,
    )
  }

  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-emerald-100 bg-emerald-50/40 px-3 py-2 text-sm">
      <ActivityTypeIcon type={effectiveType} className="size-5 shrink-0 text-emerald-700" />
      <span className="font-medium text-gray-900">
        {activity.name?.trim() || untitledActivity}
      </span>
      {effectiveType ? <span className="text-xs text-gray-500">{effectiveType}</span> : null}
      {metaParts.length > 0 ? (
        <span className="ml-auto text-xs text-gray-600 tabular-nums">
          {metaParts.join(' · ')}
        </span>
      ) : null}
    </li>
  )
}

/** Chip de forma del día; sin CTL/ATL se pinta un guion sin chip. */
function DayFormChip({
  wellness,
  labels,
  locale,
}: {
  wellness: IntervalsWellnessDay | null
  labels: ResolvedFormLoadLabels
  locale: string
}) {
  const tsb = tsbFromWellness(wellness)
  if (tsb === null) {
    return (
      <>
        <span className="text-gray-400" aria-hidden="true">
          —
        </span>
        <span className="sr-only">{labels.tsbChip}: -</span>
      </>
    )
  }
  const zone = formZoneForTsb(tsb, labels)
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset tabular-nums ${zone.className}`}
    >
      {labels.tsbChip} {formatTsb(tsb, locale)} · {zone.label}
    </span>
  )
}

/**
 * Carga planificada vs realizada del día. Sin eventos planificados (día solo
 * con actividades) muestra solo la realizada; sin ninguna de las dos, nada.
 */
function DayLoadIndicator({
  plannedLoad,
  doneLoad,
  hasPlannedEvents,
  hasActivities,
  labels,
  locale,
}: {
  plannedLoad: number
  doneLoad: number
  hasPlannedEvents: boolean
  hasActivities: boolean
  labels: ResolvedFormLoadLabels
  locale: string
}) {
  if (!hasPlannedEvents && !hasActivities) return null

  const text = hasPlannedEvents
    ? `${labels.plannedLoad} ${formatInteger(plannedLoad, locale)} · ${labels.doneLoad} ${formatInteger(doneLoad, locale)}`
    : `${labels.doneLoad} ${formatInteger(doneLoad, locale)}`
  const colorClass =
    plannedLoad > 0
      ? doneLoad >= plannedLoad
        ? 'bg-emerald-50 text-emerald-700 ring-emerald-200/70'
        : 'bg-amber-50 text-amber-700 ring-amber-200/70'
      : 'bg-gray-100 text-gray-600 ring-gray-200/70'

  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset tabular-nums ${colorClass}`}
    >
      {text}
    </span>
  )
}

/** Chips compactos del wellness del día: FC reposo, readiness y sueño. */
function WellnessChips({
  day,
  labels,
  locale,
}: {
  day: IntervalsWellnessDay | null
  labels: ResolvedWellnessLabels
  locale: string
}) {
  if (!day) return null

  const chips: Array<{ key: string; text: string }> = []
  if (isFiniteNumber(day.restingHR)) {
    chips.push({
      key: 'restingHR',
      text: `${labels.restingHR} ${formatInteger(day.restingHR, locale)} ${labels.restingHRUnit}`,
    })
  }
  if (isFiniteNumber(day.readiness)) {
    chips.push({
      key: 'readiness',
      text: `${labels.readiness} ${formatInteger(day.readiness, locale)}`,
    })
  }
  const sleepParts: string[] = []
  if (isFiniteNumber(day.sleepSecs) && day.sleepSecs >= 0) {
    sleepParts.push(formatSleepDuration(day.sleepSecs))
  }
  if (isFiniteNumber(day.sleepScore)) {
    sleepParts.push(formatInteger(day.sleepScore, locale))
  }
  if (sleepParts.length > 0) {
    chips.push({ key: 'sleep', text: `${labels.sleep} ${sleepParts.join(' · ')}` })
  }

  if (chips.length === 0) return null

  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {chips.map((chip) => (
        <span
          key={chip.key}
          className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums"
        >
          {chip.text}
        </span>
      ))}
    </div>
  )
}

export function IntervalsPlan({
  events,
  activities,
  wellnessDays,
  units = METRIC_UNITS,
  labels,
}: IntervalsPlanProps) {
  const locale = labels?.locale ?? 'es-ES'
  const hasActivitiesProp = activities !== undefined
  const resolved: ResolvedPlanLabels = {
    untitledEvent: labels?.untitledEvent ?? 'Entrenamiento sin título',
    showMore: labels?.showMore ?? 'Ver más',
    showLess: labels?.showLess ?? 'Ver menos',
    workoutStep: labels?.workoutStep ?? 'paso',
    workoutSteps: labels?.workoutSteps ?? 'pasos',
    duration: labels?.duration ?? 'Duración',
    locale,
    // Sin ninguna prop nueva la vista queda idéntica a hoy (T36), incluido
    // no pintar el preview de `workout_doc`.
    showWorkoutPreview: activities !== undefined || wellnessDays !== undefined,
  }
  const wellnessLabels: ResolvedWellnessLabels = {
    restingHR: labels?.restingHR ?? 'FC reposo',
    restingHRUnit: labels?.restingHRUnit ?? 'lpm',
    readiness: labels?.readiness ?? 'Readiness',
    sleep: labels?.sleep ?? 'Sueño',
  }
  const title = labels?.weeklyPlanning ?? labels?.planning ?? 'Semana planificada'
  const emptyText =
    labels?.noPlannedEvents ??
    'No hay entrenamientos programados. Cuando planifiques tu próxima semana, aparecerá aquí.'
  const dayWithoutEventsText =
    labels?.dayWithoutEvents ?? 'Día libre: sin entrenamientos programados.'
  const noDateLabel = labels?.noDate ?? 'Sin fecha programada'
  const plannedEventLabel = labels?.plannedEvent ?? 'evento planificado'
  const plannedEventsLabel = labels?.plannedEvents ?? 'eventos planificados'
  const doneActivitiesLabel = labels?.doneActivities ?? 'Hecho'
  const noActivityRecordLabel = labels?.noActivityRecord ?? 'sin registro'
  const untitledActivityLabel = labels?.untitledActivity ?? 'Actividad sin título'
  const upcomingLabel = labels?.upcoming ?? 'Próximos'
  const recentLabel = labels?.recent ?? 'Recientes'
  const formLoadLabels: ResolvedFormLoadLabels = {
    tsbChip: labels?.tsbChip ?? 'TSB',
    tsbTransition: labels?.tsbTransition ?? 'Transición',
    tsbFresh: labels?.tsbFresh ?? 'Fresco',
    tsbOptimal: labels?.tsbOptimal ?? 'Zona óptima',
    tsbHighLoad: labels?.tsbHighLoad ?? 'Carga alta',
    tsbHighRisk: labels?.tsbHighRisk ?? 'Alto riesgo',
    plannedLoad: labels?.plannedLoad ?? 'Carga planificada',
    doneLoad: labels?.doneLoad ?? 'Carga realizada',
  }

  const [tabSelection, setTabSelection] = useState<PlanTab | null>(null)
  const todayKey = todayLocalKey()
  const { upcomingEvents, recentEvents } = useMemo(
    () => partitionEventsByToday(events, todayKey),
    [events, todayKey],
  )
  // Por defecto próximos si hay; si no, recientes (con datos reales sin
  // futuros se ve el historial). Si la pestaña elegida queda vacía, cae a la otra.
  const defaultTab: PlanTab = upcomingEvents.length > 0 ? 'upcoming' : 'recent'
  const requestedTab = tabSelection ?? defaultTab
  const activeTab: PlanTab =
    requestedTab === 'upcoming'
      ? upcomingEvents.length > 0 || recentEvents.length === 0
        ? 'upcoming'
        : 'recent'
      : recentEvents.length > 0 || upcomingEvents.length === 0
        ? 'recent'
        : 'upcoming'
  const activeEvents = activeTab === 'upcoming' ? upcomingEvents : recentEvents

  const dayGroups = useMemo(
    () => buildDayGroups(activeEvents, activities, wellnessDays, noDateLabel, locale),
    [activeEvents, activities, wellnessDays, noDateLabel, locale],
  )
  // Página en base 0, como el contrato de Pagination (T2): 0 = primera página.
  const [page, setPage] = useState(0)
  const [daysPerPage, setDaysPerPage] = useState(DEFAULT_DAYS_PER_PAGE)

  const totalPages = Math.max(1, Math.ceil(dayGroups.length / daysPerPage))
  const currentPage = Math.min(Math.max(page, 0), totalPages - 1)
  const visibleGroups = dayGroups.slice(
    currentPage * daysPerPage,
    (currentPage + 1) * daysPerPage,
  )

  const handleTabChange = (tab: PlanTab) => {
    setTabSelection(tab)
    setPage(0)
  }

  const handlePageSizeChange = (nextSize: number) => {
    setDaysPerPage(nextSize)
    setPage(0)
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

  return (
    <section className="rounded-2xl border border-gray-200/50 bg-white/90 p-4 shadow-sm backdrop-blur-xl sm:rounded-3xl sm:p-6">
      <header className="flex flex-wrap items-center gap-3">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 text-white">
          <CalendarDays className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <p className="text-sm text-gray-500">
            {events.length}{' '}
            {events.length === 1 ? plannedEventLabel : plannedEventsLabel}
          </p>
        </div>
      </header>

      {events.length === 0 ? (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-blue-50 px-4 py-3 text-sm text-gray-600">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" aria-hidden="true" />
          {emptyText}
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-2" role="group">
            <button
              type="button"
              aria-pressed={activeTab === 'upcoming'}
              disabled={upcomingEvents.length === 0}
              onClick={() => handleTabChange('upcoming')}
              className={
                activeTab === 'upcoming'
                  ? 'inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1 text-xs font-semibold text-white shadow-sm focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50'
                  : 'inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-600 transition-colors hover:bg-gray-200 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50'
              }
            >
              {upcomingLabel}{' '}
              <span className="tabular-nums">
                ({upcomingEvents.length.toLocaleString(locale)})
              </span>
            </button>
            <button
              type="button"
              aria-pressed={activeTab === 'recent'}
              disabled={recentEvents.length === 0}
              onClick={() => handleTabChange('recent')}
              className={
                activeTab === 'recent'
                  ? 'inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1 text-xs font-semibold text-white shadow-sm focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50'
                  : 'inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-600 transition-colors hover:bg-gray-200 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50'
              }
            >
              {recentLabel}{' '}
              <span className="tabular-nums">
                ({recentEvents.length.toLocaleString(locale)})
              </span>
            </button>
          </div>
          <div className="mt-4 space-y-4">
            {visibleGroups.map((group) => (
              <article key={group.key}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <h3 className="text-sm font-semibold tracking-wide text-gray-800">
                    {group.label}
                  </h3>
                  <DayFormChip
                    wellness={group.wellness}
                    labels={formLoadLabels}
                    locale={locale}
                  />
                  <DayLoadIndicator
                    plannedLoad={plannedLoadForEvents(group.events)}
                    doneLoad={doneLoadForActivities(group.activities)}
                    hasPlannedEvents={group.events.length > 0}
                    hasActivities={group.activities.length > 0}
                    labels={formLoadLabels}
                    locale={locale}
                  />
                </div>
                <WellnessChips day={group.wellness} labels={wellnessLabels} locale={locale} />
                {group.events.length === 0 ? (
                  <p className="mt-1.5 flex items-center gap-2 rounded-xl border border-dashed border-gray-200 px-3 py-2.5 text-sm text-gray-500">
                    <Sparkles className="h-4 w-4 text-blue-500" aria-hidden="true" />
                    {dayWithoutEventsText}
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-2">
                    {group.events.map((event) => (
                      <PlannedEventItem key={event.id} event={event} labels={resolved} />
                    ))}
                  </ul>
                )}
                {group.activities.length > 0 ? (
                  <div className="mt-2">
                    <h4 className="text-[11px] font-semibold tracking-wide text-gray-500 uppercase">
                      {doneActivitiesLabel}
                    </h4>
                    <ul className="mt-1.5 space-y-1.5">
                      {group.activities.map((activity) => (
                        <DoneActivityItem
                          key={activity.id}
                          activity={activity}
                          locale={locale}
                          units={units}
                          untitledActivity={untitledActivityLabel}
                        />
                      ))}
                    </ul>
                  </div>
                ) : null}
                {hasActivitiesProp &&
                group.key !== UNDATED_DAY_KEY &&
                group.events.length > 0 &&
                group.activities.length === 0 ? (
                  <div className="mt-2">
                    <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200/70">
                      {noActivityRecordLabel}
                    </span>
                  </div>
                ) : null}
              </article>
            ))}
          </div>

          {dayGroups.length > daysPerPage ? (
            <div className="mt-4">
              {/* Cada día completo es un ítem: 7 días por página = una semana visible. */}
              <Pagination
                page={currentPage}
                pageSize={daysPerPage}
                totalItems={dayGroups.length}
                onPageChange={setPage}
                onPageSizeChange={handlePageSizeChange}
                labels={paginationLabels}
                pageSizeOptions={DAYS_PER_PAGE_OPTIONS}
              />
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}

export default IntervalsPlan
