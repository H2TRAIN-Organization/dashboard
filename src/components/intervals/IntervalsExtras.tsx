'use client'

import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Bike, Route, Star, TrendingUp, Trophy } from 'lucide-react'
import type {
  IntervalsActivity,
  IntervalsExtras as IntervalsExtrasData,
  IntervalsGearItem,
  IntervalsLabels,
} from '@/lib/intervals/types'
import { METRIC_UNITS, metersToKmOrMi } from '@/lib/intervals/units'
import type { IntervalsUnits } from '@/lib/intervals/units'

/**
 * Etiquetas propias de esta vista. Se intersectan con `Partial<IntervalsLabels>`
 * (contrato T1) para aceptar el objeto de etiquetas del coordinador sin dejar
 * de poder traducir textos que solo usan los extras.
 */
export interface IntervalsExtrasLabels {
  locale?: string
  extras?: string
  extrasDescription?: string
  records?: string
  gear?: string
  routes?: string
  recordLabel?: string
  recordValue?: string
  recordDetail?: string
  recordSport?: string
  distance?: string
  elevationGain?: string
  noRecords?: string
  noGear?: string
  noRoutes?: string
  unnamedGear?: string
  primary?: string
  gearSessions?: string
  gearUsedDistance?: string
  gearNoUsage?: string
  gearHours?: string
}

export interface IntervalsExtrasProps {
  extras: IntervalsExtrasData
  labels?: Partial<IntervalsLabels> & IntervalsExtrasLabels
  /**
   * Unidades de visualización (T32). Por defecto `METRIC_UNITS`: la API
   * da las distancias en metros y, sin prop, se mantiene el formato
   * histórico (≥ 1 km en km con 1 decimal; por debajo, metros enteros).
   */
  units?: IntervalsUnits
  /**
   * Actividades cargadas (T37) para calcular el uso real de cada equipo.
   * Si se omite, el apartado de equipamiento se ve como hasta ahora. Si se
   * pasa (incluso un array vacío), cada equipo muestra sus sesiones y su
   * distancia agregada en esas actividades —o 0 sesiones/sin uso— y la
   * lista se ordena por distancia usada descendente cuando hay uso.
   */
  activities?: IntervalsActivity[]
}

interface ResolvedExtrasLabels {
  locale: string
  recordLabel: string
  recordValue: string
  recordDetail: string
  recordSport: string
  noRecords: string
  noGear: string
  noRoutes: string
  unnamedGear: string
  primary: string
  gearSessions: string
  gearUsedDistance: string
  gearNoUsage: string
  gearHours: string
}

/** Uso real agregado de un equipo a partir de las actividades cargadas. */
interface GearUsage {
  sessions: number
  distanceMeters: number
  hasDistance: boolean
  timeSeconds: number
  hasTime: boolean
}

function normalizeGearName(name: string | null | undefined): string {
  if (!name) return ''
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function gearIdToString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || null
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

/**
 * `IntervalsActivity.gear` está tipado solo con `name`, pero el payload
 * puede traer `id`: se lee de forma defensiva sin cambiar el contrato
 * compartido. `IntervalsGearItem` no trae campos de reminder/fecha, así
 * que no se inventan recordatorios de mantenimiento.
 */
function getActivityGear(activity: IntervalsActivity): { id: string | null; nameKey: string } {
  const gear: unknown = activity.gear
  if (!gear || typeof gear !== 'object') return { id: null, nameKey: '' }
  const record = gear as Record<string, unknown>
  return {
    id: gearIdToString(record.id),
    nameKey: normalizeGearName(typeof record.name === 'string' ? record.name : null),
  }
}

/**
 * Agrega sesiones y distancia (metros) por equipo. El emparejamiento es
 * por `gear.id` cuando la actividad lo trae y coincide con un equipo; si
 * la actividad no trae id —o ningún equipo trae id— se empareja por
 * nombre normalizado (primer equipo con ese nombre). Un id que no
 * coincide con ningún equipo no se atribuye por nombre a un homónimo.
 */
function aggregateGearUsage(
  gear: IntervalsGearItem[],
  activities: IntervalsActivity[],
): GearUsage[] {
  const usage: GearUsage[] = gear.map(() => ({
    sessions: 0,
    distanceMeters: 0,
    hasDistance: false,
    timeSeconds: 0,
    hasTime: false,
  }))
  const indexById = new Map<string, number>()
  const indexByName = new Map<string, number>()
  gear.forEach((item, index) => {
    const id = gearIdToString(item.id)
    if (id && !indexById.has(id)) indexById.set(id, index)
    const nameKey = normalizeGearName(item.name)
    if (nameKey && !indexByName.has(nameKey)) indexByName.set(nameKey, index)
  })

  for (const activity of activities) {
    const { id, nameKey } = getActivityGear(activity)
    let index: number | undefined
    if (id) {
      index = indexById.get(id)
      if (index === undefined && indexById.size === 0 && nameKey) {
        index = indexByName.get(nameKey)
      }
    } else if (nameKey) {
      index = indexByName.get(nameKey)
    }
    if (index === undefined) continue
    usage[index].sessions += 1
    const distance = activity.distance
    if (typeof distance === 'number' && Number.isFinite(distance) && distance >= 0) {
      usage[index].distanceMeters += distance
      usage[index].hasDistance = true
    }
    const time = activity.moving_time ?? activity.elapsed_time
    if (typeof time === 'number' && Number.isFinite(time) && time > 0) {
      usage[index].timeSeconds += time
      usage[index].hasTime = true
    }
  }
  return usage
}

/**
 * Intervals devuelve las distancias en metros. En métrico, las distancias
 * de 1 km en adelante se muestran en km (1 decimal) y por debajo en metros
 * enteros (formato histórico). En imperial (T32) el umbral pasa a 1 milla
 * y la unidad grande es `mi`; por debajo de 1 milla se siguen mostrando
 * metros enteros —`IntervalsUnits` no contempla pies/yardas para tramos
 * cortos y el equipamiento/rutas reales superan con creces 1 milla—.
 * El desnivel NO se convierte (sigue en metros): no hay unidad de
 * elevación en `IntervalsUnits`.
 */
function formatDistance(
  distance: number | null | undefined,
  locale: string,
  units: IntervalsUnits = METRIC_UNITS,
): string | null {
  if (distance === null || distance === undefined || !Number.isFinite(distance)) {
    return null
  }
  const thresholdMeters = units.distance === 'mi' ? 1609.344 : 1000
  if (Math.abs(distance) >= thresholdMeters) {
    const converted = metersToKmOrMi(distance, units)
    if (converted === null) return null
    const formatted = converted.value.toLocaleString(locale, {
      maximumFractionDigits: 1,
    })
    return `${formatted} ${converted.unit}`
  }
  return `${Math.round(distance).toLocaleString(locale)} m`
}

function formatElevation(
  elevationGain: number | null | undefined,
  locale: string,
): string | null {
  if (elevationGain === null || elevationGain === undefined || !Number.isFinite(elevationGain)) {
    return null
  }
  return `${Math.round(elevationGain).toLocaleString(locale)} m`
}

/** Duración agregada como "1h 25m" (o "42m" si no llega a 1 h). */
function formatGearTime(timeSeconds: number): string | null {
  if (!Number.isFinite(timeSeconds) || timeSeconds <= 0) return null
  const totalMinutes = Math.max(1, Math.round(timeSeconds / 60))
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
}

function BlockSection({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon
  title: string
  children: ReactNode
}) {
  return (
    <section className="rounded-2xl border border-gray-200/50 bg-white/90 p-4 shadow-sm backdrop-blur-xl sm:rounded-3xl sm:p-6">
      <header className="flex items-center gap-3">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 text-white">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
      </header>
      <div className="mt-4">{children}</div>
    </section>
  )
}

function EmptyBlockText({ text }: { text: string }) {
  return (
    <p className="rounded-xl bg-blue-50 px-4 py-3 text-sm text-gray-600">{text}</p>
  )
}

export function IntervalsExtras({
  extras,
  labels,
  units = METRIC_UNITS,
  activities,
}: IntervalsExtrasProps) {
  const resolved: ResolvedExtrasLabels = {
    locale: labels?.locale ?? 'es-ES',
    recordLabel: labels?.recordLabel ?? 'Récord',
    recordValue: labels?.recordValue ?? labels?.value ?? 'Valor',
    recordDetail: labels?.recordDetail ?? 'Detalle',
    recordSport: labels?.recordSport ?? 'Deporte',
    noRecords:
      labels?.noRecords ??
      'Todavía no hay récords registrados. Cuando completes tus primeros entrenamientos, aparecerán aquí.',
    noGear:
      labels?.noGear ??
      'Aún no hay equipamiento registrado. Cuando asocies una bici o unas zapatillas a tus entrenamientos, aparecerán aquí.',
    noRoutes:
      labels?.noRoutes ??
      'Todavía no tienes rutas guardadas. Las rutas que crees o sigas se verán en este apartado.',
    unnamedGear: labels?.unnamedGear ?? 'Equipamiento sin nombre',
    primary: labels?.primary ?? 'Principal',
    gearSessions: labels?.gearSessions ?? 'Sesiones',
    gearUsedDistance: labels?.gearUsedDistance ?? 'Distancia en actividades cargadas',
    gearNoUsage: labels?.gearNoUsage ?? 'Sin uso en las actividades cargadas',
    gearHours: labels?.gearHours ?? 'Horas',
  }
  const title = labels?.extras ?? 'Extras'
  const description =
    labels?.extrasDescription ?? 'Récords, equipamiento y rutas'
  const recordsTitle = labels?.records ?? 'Récords'
  const gearTitle = labels?.gear ?? 'Equipamiento'
  const routesTitle = labels?.routes ?? 'Rutas'
  const distanceLabel = labels?.distance ?? 'Distancia'
  const elevationLabel = labels?.elevationGain ?? 'Desnivel'

  const records = extras.records ?? []
  const gear = extras.gear ?? []
  const routes = extras.routes ?? []

  // Sin `activities` no hay uso que mostrar ni reordenación (comportamiento
  // histórico). Con la prop —aunque sea `[]`— se agrega el uso real y, si
  // hay sesiones, se ordena por distancia usada descendente (estable ante
  // empates: conserva el orden original).
  const gearUsage = activities ? aggregateGearUsage(gear, activities) : null
  const gearEntries = gear.map((item, index) => ({
    item,
    index,
    usage: gearUsage?.[index] ?? null,
  }))
  const hasGearUsage = gearUsage?.some((usage) => usage.sessions > 0) ?? false
  const sortedGearEntries = hasGearUsage
    ? [...gearEntries].sort(
        (a, b) => (b.usage?.distanceMeters ?? 0) - (a.usage?.distanceMeters ?? 0),
      )
    : gearEntries

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
        <p className="text-sm text-gray-500">{description}</p>
      </header>

      <BlockSection icon={Trophy} title={recordsTitle}>
        {records.length === 0 ? (
          <EmptyBlockText text={resolved.noRecords} />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200/70 text-left">
                  <th className="px-3 py-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
                    {resolved.recordLabel}
                  </th>
                  <th className="px-3 py-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
                    {resolved.recordValue}
                  </th>
                  <th className="px-3 py-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
                    {resolved.recordDetail}
                  </th>
                  <th className="px-3 py-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
                    {resolved.recordSport}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {records.map((record, index) => (
                  <tr key={`${record.label}-${record.sport ?? ''}-${index}`}>
                    <td className="px-3 py-2 font-medium text-gray-900">{record.label}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center rounded-lg border border-amber-300 bg-gradient-to-r from-amber-200 via-yellow-200 to-amber-300 px-2.5 py-1 text-sm font-bold whitespace-nowrap text-amber-900 tabular-nums shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_1px_2px_rgba(180,83,9,0.18)]">
                        {record.value}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-gray-500">{record.detail?.trim() || '—'}</td>
                    <td className="px-3 py-2 text-gray-500">{record.sport?.trim() || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </BlockSection>

      <BlockSection icon={Bike} title={gearTitle}>
        {gear.length === 0 ? (
          <EmptyBlockText text={resolved.noGear} />
        ) : (
          <ul className="space-y-2">
            {sortedGearEntries.map(({ item, index, usage }) => {
              const distance = formatDistance(item.distance, resolved.locale, units)
              const name = item.name?.trim() || resolved.unnamedGear
              const usedDistance = usage?.hasDistance
                ? formatDistance(usage.distanceMeters, resolved.locale, units)
                : null
              const usedTime =
                usage?.hasTime && usage.timeSeconds > 0
                  ? formatGearTime(usage.timeSeconds)
                  : null
              return (
                <li
                  key={item.id ?? `${name}-${index}`}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-gray-200/60 bg-white/70 px-3 py-2.5"
                >
                  <span className="font-medium text-gray-900">{name}</span>
                  {item.primary ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-blue-500 to-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                      <Star className="h-3 w-3" aria-hidden="true" />
                      {resolved.primary}
                    </span>
                  ) : null}
                  {distance ? (
                    <span className="ml-auto text-sm text-gray-500">
                      {distanceLabel}: {distance}
                    </span>
                  ) : null}
                  {usage ? (
                    <span className="flex w-full flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500">
                      <span>
                        {resolved.gearSessions}: {usage.sessions}
                      </span>
                      {usage.sessions > 0 ? (
                        <>
                          <span>
                            {resolved.gearUsedDistance}: {usedDistance ?? '—'}
                          </span>
                          {usedTime ? (
                            <span>
                              {resolved.gearHours}: {usedTime}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span>{resolved.gearNoUsage}</span>
                      )}
                    </span>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </BlockSection>

      <BlockSection icon={Route} title={routesTitle}>
        {routes.length === 0 ? (
          <EmptyBlockText text={resolved.noRoutes} />
        ) : (
          <ul className="space-y-2">
            {routes.map((route) => {
              const distance = formatDistance(route.distance, resolved.locale, units)
              const elevation = formatElevation(route.elevation_gain, resolved.locale)
              return (
                <li
                  key={route.id}
                  className="rounded-xl border border-gray-200/60 bg-white/70 px-3 py-2.5"
                >
                  <span className="font-medium text-gray-900">{route.name}</span>
                  <span className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500">
                    <span>
                      {distanceLabel}: {distance ?? '—'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                      {elevationLabel}: {elevation ?? '—'}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </BlockSection>
    </div>
  )
}

export default IntervalsExtras
