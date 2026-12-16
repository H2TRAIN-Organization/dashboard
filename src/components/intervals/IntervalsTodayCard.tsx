'use client'

import { useId } from 'react'
import {
  Activity,
  BatteryCharging,
  CalendarDays,
  Clock,
  Dumbbell,
  HeartPulse,
  Moon,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react'
import type {
  IntervalsActivity,
  IntervalsPlannedEvent,
  IntervalsWellnessDay,
} from '@/lib/intervals/types'

const MISSING = '—'
const DAY_MS = 86_400_000

/**
 * Etiquetas propias de esta vista. Todo texto visible sale de aquí (con
 * defaults en español); el coordinador añade las claves a EN en
 * `translations.ts`.
 */
export interface IntervalsTodayCardLabels {
  locale?: string
  today?: string
  form?: string
  recovery?: string
  training?: string
  tsb?: string
  atl?: string
  ctl?: string
  zoneTransition?: string
  zoneFresh?: string
  zoneOptimal?: string
  zoneHighLoad?: string
  zoneHighRisk?: string
  readiness?: string
  sleep?: string
  restingHR?: string
  restingHRUnit?: string
  hrv?: string
  hrvUnit?: string
  nextSession?: string
  noUpcoming?: string
  untitledWorkout?: string
  weeklyLoad?: string
  sessions?: string
}

export interface IntervalsTodayCardProps {
  wellness: IntervalsWellnessDay[]
  activities: IntervalsActivity[]
  plannedEvents: IntervalsPlannedEvent[]
  labels?: Partial<IntervalsTodayCardLabels>
}

interface FormZone {
  label: string
  badgeClassName: string
  textClassName: string
  dotClassName: string
}

function getFormZone(
  tsb: number | null,
  labels: {
    transition: string
    fresh: string
    optimal: string
    highLoad: string
    highRisk: string
  },
): FormZone {
  if (tsb === null) {
    return {
      label: MISSING,
      badgeClassName: 'border-slate-200 bg-slate-100 text-slate-600',
      textClassName: 'text-slate-500',
      dotClassName: 'bg-slate-400',
    }
  }
  if (tsb >= 20) {
    return {
      label: labels.transition,
      badgeClassName: 'border-blue-200 bg-blue-100 text-blue-700',
      textClassName: 'text-blue-600',
      dotClassName: 'bg-blue-500',
    }
  }
  if (tsb >= 5) {
    return {
      label: labels.fresh,
      badgeClassName: 'border-emerald-200 bg-emerald-100 text-emerald-700',
      textClassName: 'text-emerald-600',
      dotClassName: 'bg-emerald-500',
    }
  }
  if (tsb >= -10) {
    return {
      label: labels.optimal,
      badgeClassName: 'border-teal-200 bg-teal-100 text-teal-700',
      textClassName: 'text-teal-600',
      dotClassName: 'bg-teal-500',
    }
  }
  if (tsb >= -30) {
    return {
      label: labels.highLoad,
      badgeClassName: 'border-amber-200 bg-amber-100 text-amber-800',
      textClassName: 'text-amber-600',
      dotClassName: 'bg-amber-500',
    }
  }
  return {
    label: labels.highRisk,
    badgeClassName: 'border-red-200 bg-red-100 text-red-700',
    textClassName: 'text-red-600',
    dotClassName: 'bg-red-500',
  }
}

function finiteOrNull(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) ? value : null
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

/** Segundos de sueño a `h:mm` (p. ej. 27000 → "7:30"), como en Wellness. */
function formatSleepSecs(secs: number | null | undefined): string {
  if (secs === null || secs === undefined || !Number.isFinite(secs) || secs < 0) return MISSING
  const totalMinutes = Math.round(secs / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${hours}:${String(minutes).padStart(2, '0')}`
}

function formatSleepValue(day: IntervalsWellnessDay, locale: string): string {
  const parts: string[] = []
  const score = formatNumber(day.sleepScore, 0, locale)
  if (score !== MISSING) parts.push(score)
  const duration = formatSleepSecs(day.sleepSecs)
  if (duration !== MISSING) parts.push(duration)
  return parts.length > 0 ? parts.join(' · ') : MISSING
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** `YYYY-MM-DD` en hora local (para "hoy" real). */
function localTodayId(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

/** `YYYY-MM-DD` de una fecha UTC (para ids de día). */
function toDayKey(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
}

function parseDayKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (match === null) return null
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (Number.isNaN(date.getTime()) || toDayKey(date) !== key) return null
  return date
}

/** Primer `YYYY-MM-DD` válido de un timestamp/id, o `null`. */
function dayKeyFrom(value: string | null | undefined): string | null {
  if (!value) return null
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value)
  if (match === null) return null
  return parseDayKey(match[1]) !== null ? match[1] : null
}

function addDaysToDayKey(key: string, days: number): string {
  const date = parseDayKey(key)
  if (date === null) return key
  return toDayKey(new Date(date.getTime() + days * DAY_MS))
}

/** Fecha de día larga (p. ej. "15 ene 2026"), sin desplazamiento por zona horaria. */
function formatDayLong(key: string, locale: string): string {
  const date = parseDayKey(key)
  if (date === null) return key
  return date.toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/**
 * Fecha/hora de un evento con `Intl` (en `es-ES`: `dd/mm/yyyy` y, si trae
 * hora distinta de 00:00, `hh:mm`). Sin fecha válida devuelve el texto tal cual.
 */
function formatEventDateTime(value: string, locale: string): string {
  const key = dayKeyFrom(value)
  const date = key !== null ? parseDayKey(key) : null
  if (key === null || date === null) return value
  const timeMatch = /T(\d{2}):(\d{2})/.exec(value)
  const hasTime =
    timeMatch !== null && !(timeMatch[1] === '00' && timeMatch[2] === '00')
  const dateTime = hasTime
    ? new Date(
        Date.UTC(
          date.getUTCFullYear(),
          date.getUTCMonth(),
          date.getUTCDate(),
          Number(timeMatch[1]),
          Number(timeMatch[2]),
        ),
      )
    : date
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(hasTime ? { hour: '2-digit' as const, minute: '2-digit' as const } : {}),
  }).format(dateTime)
}

/**
 * Tarjeta «Hoy» para mostrar encima de Persona en `/intervals`: fecha de
 * referencia y zona de forma (badge), bloque de Forma (TSB grande + zona +
 * ATL/CTL), bloque de Recuperación (readiness, sueño, FC reposo, HRV del
 * último día de wellness) y bloque de Entrenamiento (próxima sesión,
 * carga semanal y sesiones de los últimos 7 días). Los valores ausentes
 * se muestran como "—".
 *
 * Fecha de referencia: hoy en hora local; si el último día de wellness es
 * anterior a hoy (sin datos recientes, p. ej. datos históricos del
 * prototipo), se usa ese último día como referencia visual y también como
 * ancla de las ventanas de carga semanal y próxima sesión, para que la
 * tarjeta no quede vacía con datos antiguos.
 */
export function IntervalsTodayCard({ wellness, activities, plannedEvents, labels }: IntervalsTodayCardProps) {
  const headingId = useId()
  const locale = labels?.locale ?? 'es-ES'

  const t = {
    today: labels?.today ?? 'Hoy',
    form: labels?.form ?? 'Forma',
    recovery: labels?.recovery ?? 'Recuperación',
    training: labels?.training ?? 'Entrenamiento',
    tsb: labels?.tsb ?? 'TSB (forma)',
    atl: labels?.atl ?? 'ATL',
    ctl: labels?.ctl ?? 'CTL',
    zoneTransition: labels?.zoneTransition ?? 'Transición',
    zoneFresh: labels?.zoneFresh ?? 'Fresco',
    zoneOptimal: labels?.zoneOptimal ?? 'Zona óptima',
    zoneHighLoad: labels?.zoneHighLoad ?? 'Carga alta',
    zoneHighRisk: labels?.zoneHighRisk ?? 'Alto riesgo',
    readiness: labels?.readiness ?? 'Readiness',
    sleep: labels?.sleep ?? 'Sueño',
    restingHR: labels?.restingHR ?? 'FC reposo',
    restingHRUnit: labels?.restingHRUnit ?? 'lpm',
    hrv: labels?.hrv ?? 'HRV',
    hrvUnit: labels?.hrvUnit ?? 'ms',
    nextSession: labels?.nextSession ?? 'Próxima sesión',
    noUpcoming: labels?.noUpcoming ?? 'Sin próximas sesiones',
    untitledWorkout: labels?.untitledWorkout ?? 'Entrenamiento sin título',
    weeklyLoad: labels?.weeklyLoad ?? 'Carga semanal',
    sessions: labels?.sessions ?? 'Sesiones',
  }

  const wellnessDays = wellness ?? []
  const activityList = activities ?? []
  const eventList = plannedEvents ?? []

  const sortedDesc = [...wellnessDays].sort((a, b) => b.id.localeCompare(a.id))
  const latest: IntervalsWellnessDay | undefined = sortedDesc[0]

  const todayId = localTodayId()
  const latestId = latest !== undefined ? dayKeyFrom(latest.id) : null
  const referenceId = latestId !== null && latestId < todayId ? latestId : todayId

  const atl = finiteOrNull(latest?.atl)
  const ctl = finiteOrNull(latest?.ctl)
  const tsb =
    atl !== null && ctl !== null ? Math.round((ctl - atl) * 10) / 10 : null
  const zone = getFormZone(tsb, {
    transition: t.zoneTransition,
    fresh: t.zoneFresh,
    optimal: t.zoneOptimal,
    highLoad: t.zoneHighLoad,
    highRisk: t.zoneHighRisk,
  })

  const hrv = finiteOrNull(latest?.hrv ?? latest?.hrvSDNN)
  const restingHR = finiteOrNull(latest?.restingHR)

  const recoveryRows: Array<{
    key: string
    icon: LucideIcon
    iconClassName: string
    label: string
    value: string
    unit?: string
  }> = [
    {
      key: 'readiness',
      icon: BatteryCharging,
      iconClassName: 'text-emerald-600',
      label: t.readiness,
      value: formatAuto(latest?.readiness, locale),
    },
    {
      key: 'sleep',
      icon: Moon,
      iconClassName: 'text-indigo-600',
      label: t.sleep,
      value: latest !== undefined ? formatSleepValue(latest, locale) : MISSING,
    },
    {
      key: 'restingHR',
      icon: HeartPulse,
      iconClassName: 'text-red-600',
      label: t.restingHR,
      value: formatNumber(restingHR, 0, locale),
      unit: restingHR !== null ? t.restingHRUnit : undefined,
    },
    {
      key: 'hrv',
      icon: Activity,
      iconClassName: 'text-violet-600',
      label: t.hrv,
      value: formatAuto(hrv, locale),
      unit: hrv !== null ? t.hrvUnit : undefined,
    },
  ]

  // Últimos 7 días (referencia − 6 … referencia) por fecha local.
  const weekStartId = addDaysToDayKey(referenceId, -6)
  const weeklyActivities = activityList.filter((activity) => {
    const key =
      dayKeyFrom(activity.start_date_local) ?? dayKeyFrom(activity.start_date)
    return key !== null && key >= weekStartId && key <= referenceId
  })
  const weeklyLoad = weeklyActivities.reduce((sum, activity) => {
    const load = finiteOrNull(activity.icu_training_load)
    return load !== null ? sum + load : sum
  }, 0)

  const upcomingEvent: IntervalsPlannedEvent | undefined = eventList
    .filter((event) => {
      const key = dayKeyFrom(event.start_date_local)
      return key !== null && key >= referenceId
    })
    .sort((a, b) => {
      const byStart = (a.start_date_local ?? '').localeCompare(b.start_date_local ?? '')
      return byStart !== 0
        ? byStart
        : (a.name ?? '').localeCompare(b.name ?? '', locale)
    })[0]
  const upcomingName = upcomingEvent?.name?.trim() || t.untitledWorkout
  const upcomingType = upcomingEvent?.type?.trim()

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-2xl border border-gray-200/50 bg-white/90 p-4 shadow-lg backdrop-blur-xl sm:rounded-3xl sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h3
            id={headingId}
            className="flex items-center gap-2 text-lg font-semibold text-gray-900"
          >
            <CalendarDays className="h-5 w-5 text-blue-600" aria-hidden="true" />
            {t.today}
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            <time dateTime={referenceId}>{formatDayLong(referenceId, locale)}</time>
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${zone.badgeClassName}`}
        >
          <span className={`h-2 w-2 rounded-full ${zone.dotClassName}`} aria-hidden="true" />
          {zone.label}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <article className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-4">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <TrendingUp className="h-4 w-4 text-blue-600" aria-hidden="true" />
            {t.form}
          </h4>
          <p className="mt-3 text-xs font-medium tracking-wide text-slate-500 uppercase">
            {t.tsb}
          </p>
          <p className={`mt-1 text-3xl font-bold tabular-nums ${zone.textClassName}`}>
            {formatNumber(tsb, 1, locale)}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-700">
            <span className={`h-2 w-2 rounded-full ${zone.dotClassName}`} aria-hidden="true" />
            {zone.label}
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-200/70 pt-3">
            <div>
              <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                {t.atl}
              </dt>
              <dd className="mt-0.5 text-base font-semibold text-slate-800 tabular-nums">
                {formatNumber(atl, 1, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                {t.ctl}
              </dt>
              <dd className="mt-0.5 text-base font-semibold text-slate-800 tabular-nums">
                {formatNumber(ctl, 1, locale)}
              </dd>
            </div>
          </dl>
        </article>

        <article className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-4">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <BatteryCharging className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            {t.recovery}
          </h4>
          <dl className="mt-3 space-y-3">
            {recoveryRows.map((row) => {
              const RowIcon = row.icon
              return (
                <div key={row.key} className="flex items-baseline justify-between gap-2">
                  <dt className="flex items-center gap-1.5 text-sm text-slate-600">
                    <RowIcon className={`h-4 w-4 shrink-0 ${row.iconClassName}`} aria-hidden="true" />
                    {row.label}
                  </dt>
                  <dd className="text-sm font-semibold text-slate-800 tabular-nums">
                    {row.value}
                    {row.unit !== undefined && (
                      <span className="ml-1 text-xs font-normal text-slate-500">{row.unit}</span>
                    )}
                  </dd>
                </div>
              )
            })}
          </dl>
        </article>

        <article className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-4">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Dumbbell className="h-4 w-4 text-blue-600" aria-hidden="true" />
            {t.training}
          </h4>
          <p className="mt-3 text-xs font-medium tracking-wide text-slate-500 uppercase">
            {t.nextSession}
          </p>
          {upcomingEvent !== undefined ? (
            <>
              <p className="mt-1 text-sm leading-snug font-semibold text-slate-800">
                {upcomingName}
              </p>
              {upcomingType && (
                <p className="mt-0.5 text-sm text-slate-600">{upcomingType}</p>
              )}
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600 tabular-nums">
                <Clock className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                {formatEventDateTime(upcomingEvent.start_date_local ?? '', locale)}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm text-slate-500">{t.noUpcoming}</p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-200/70 pt-3">
            <div>
              <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                {t.weeklyLoad}
              </p>
              <p className="mt-0.5 text-base font-semibold text-slate-800 tabular-nums">
                {formatNumber(Math.round(weeklyLoad), 0, locale)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                {t.sessions}
              </p>
              <p className="mt-0.5 text-base font-semibold text-slate-800 tabular-nums">
                {formatNumber(weeklyActivities.length, 0, locale)}
              </p>
            </div>
          </div>
        </article>
      </div>
    </section>
  )
}

export default IntervalsTodayCard
