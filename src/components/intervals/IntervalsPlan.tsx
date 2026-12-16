'use client'

import { useMemo, useState } from 'react'
import { CalendarDays, Clock, Sparkles } from 'lucide-react'
import Pagination, { type PaginationLabels } from '@/components/intervals/Pagination'
import type {
  IntervalsLabels,
  IntervalsPlannedEvent,
} from '@/lib/intervals/types'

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
}

export interface IntervalsPlanProps {
  events: IntervalsPlannedEvent[]
  labels?: Partial<IntervalsLabels> & IntervalsPlanLabels
}

const DEFAULT_DAYS_PER_PAGE = 7
const DAYS_PER_PAGE_OPTIONS: number[] = [7, 14, 28]
const UNDATED_DAY_KEY = '__no_date__'
const LONG_DESCRIPTION_LENGTH = 160

interface DayGroup {
  key: string
  label: string
  events: IntervalsPlannedEvent[]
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

/**
 * Agrupa por día y genera también los días sin eventos entre el primero y el
 * último día con eventos, para que la semana se lea completa (días libres
 * incluidos) y la paginación cuente días como ítems. Los eventos sin fecha
 * válida cierran la lista en un grupo propio.
 */
function buildDayGroups(
  events: IntervalsPlannedEvent[],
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
      })
      dayKey = nextDayKey(dayKey)
    }
  }

  if (undated.length > 0) {
    groups.push({
      key: UNDATED_DAY_KEY,
      label: noDateLabel,
      events: [...undated].sort((left, right) => compareEvents(left, right, locale)),
    })
  }

  return groups
}

interface ResolvedPlanLabels {
  untitledEvent: string
  showMore: string
  showLess: string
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

export function IntervalsPlan({ events, labels }: IntervalsPlanProps) {
  const locale = labels?.locale ?? 'es-ES'
  const resolved: ResolvedPlanLabels = {
    untitledEvent: labels?.untitledEvent ?? 'Entrenamiento sin título',
    showMore: labels?.showMore ?? 'Ver más',
    showLess: labels?.showLess ?? 'Ver menos',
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

  const dayGroups = useMemo(
    () => buildDayGroups(events, noDateLabel, locale),
    [events, noDateLabel, locale],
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
          <div className="mt-4 space-y-4">
            {visibleGroups.map((group) => (
              <article key={group.key}>
                <h3 className="text-sm font-semibold tracking-wide text-gray-800">
                  {group.label}
                </h3>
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
