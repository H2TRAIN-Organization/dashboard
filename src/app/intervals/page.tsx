'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { BarChart3, CalendarDays, Dumbbell, Sparkles, Sun } from 'lucide-react'
import IntervalsPersona from '@/components/intervals/IntervalsPersona'
import IntervalsTodayCard from '@/components/intervals/IntervalsTodayCard'
import IntervalsWellness from '@/components/intervals/IntervalsWellness'
import IntervalsActivities from '@/components/intervals/IntervalsActivities'
import IntervalsPlan from '@/components/intervals/IntervalsPlan'
import IntervalsTotals from '@/components/intervals/IntervalsTotals'
import IntervalsPowerProfile from '@/components/intervals/IntervalsPowerProfile'
import IntervalsCompare from '@/components/intervals/IntervalsCompare'
import IntervalsExtras from '@/components/intervals/IntervalsExtras'
import Navigation from '@/components/Navigation'
import ProtectedRoute from '@/components/ProtectedRoute'
import RoleGuard from '@/components/RoleGuard'
import { AmbientBackdrop } from '@/components/ui/ambient-backdrop'
import { LoadingState } from '@/components/ui/loading-state'
import { useLanguage } from '@/contexts/LanguageContext'
import { useSession } from '@/contexts/SessionContext'
import { ApiError, apiRequest } from '@/lib/api-client'
import type { ClientSession } from '@/lib/api-types'
import type {
  IntervalsActivity,
  IntervalsAthlete,
  IntervalsExtras as IntervalsExtrasData,
  IntervalsFieldRow,
  IntervalsPlannedEvent,
  IntervalsWellnessDay,
} from '@/lib/intervals/types'
import { deriveUnitsFromAthlete } from '@/lib/intervals/units'
import { IDEAS_LABELS_EN } from '@/lib/intervals/ideas-labels-en'

type IntervalsSection =
  | 'dayByDay'
  | 'trainings'
  | 'planning'
  | 'totals'
  | 'extras'

type TotalsTab = 'summary' | 'power' | 'compare'

const SECTION_ICONS = {
  dayByDay: Sun,
  trainings: Dumbbell,
  planning: CalendarDays,
  totals: BarChart3,
  extras: Sparkles,
} as const

const OVERVIEW_PATH = '/api/intervals/overview'
const MAX_FIELD_VALUE_LENGTH = 120

const VENDOR_PREFIXES = [
  'strava',
  'garmin',
  'suunto',
  'wahoo',
  'polar',
  'coros',
  'oura',
  'whoop',
  'huawei',
  'zepp',
  'zwift',
  'concept2',
  'hevy',
] as const

type UnknownRecord = Record<string, unknown>

interface IntervalsOverviewData {
  athlete: IntervalsAthlete
  wellness: IntervalsWellnessDay[]
  activities: IntervalsActivity[]
  plannedEvents: IntervalsPlannedEvent[]
  extras: IntervalsExtrasData
  source: string | null
}

type OverviewState =
  | { ownerSessionKey: string | null; status: 'loading' }
  | { ownerSessionKey: string | null; status: 'error' }
  | { ownerSessionKey: string | null; status: 'not_connected' }
  | {
      ownerSessionKey: string | null
      status: 'ok'
      data: IntervalsOverviewData
    }

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Cabecera Bearer solo si la sesión expusiera un token legible en JS. Hoy
 * SessionContext solo publica el usuario (el token viaja en la cookie
 * HttpOnly, espejo de /api/kubios/me): sin token legible no se envía cabecera
 * y la cookie same-origin autentica la petición.
 */
function bearerHeaders(session: ClientSession | null): Record<string, string> {
  const candidate = session as
    | (ClientSession & { access_token?: unknown; accessToken?: unknown })
    | null
  const token =
    typeof candidate?.access_token === 'string' &&
    candidate.access_token.length > 0
      ? candidate.access_token
      : typeof candidate?.accessToken === 'string' &&
          candidate.accessToken.length > 0
        ? candidate.accessToken
        : null
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** Clave de la sesión verificada: al cambiar de usuario, lo anterior caduca. */
function sessionScopeKey(session: ClientSession | null): string | null {
  return session === null
    ? null
    : `${session.user.id}\u0000${session.expiresAt}`
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

function parseOverview(raw: unknown): IntervalsOverviewData | null {
  if (!isRecord(raw) || !isRecord(raw.athlete)) return null

  const athlete = {
    ...raw.athlete,
    id: raw.athlete.id != null ? String(raw.athlete.id) : '',
  } as unknown as IntervalsAthlete
  const extrasRecord = isRecord(raw.extras) ? raw.extras : {}

  return {
    athlete,
    wellness: asArray<IntervalsWellnessDay>(raw.wellness),
    activities: asArray<IntervalsActivity>(raw.activities),
    plannedEvents: asArray<IntervalsPlannedEvent>(raw.plannedEvents),
    extras: {
      records: asArray<IntervalsExtrasData['records'][number]>(
        extrasRecord.records,
      ),
      gear: asArray<IntervalsExtrasData['gear'][number]>(extrasRecord.gear),
      routes: asArray<IntervalsExtrasData['routes'][number]>(
        extrasRecord.routes,
      ),
    },
    source: typeof raw.source === 'string' ? raw.source : null,
  }
}

function groupForAthleteKey(key: string): string {
  const lowerKey = key.toLowerCase()
  if (lowerKey.startsWith('icu_')) return 'Intervals'
  const vendor = VENDOR_PREFIXES.find((prefix) => lowerKey.startsWith(prefix))
  if (vendor) return vendor.charAt(0).toUpperCase() + vendor.slice(1)
  return 'General'
}

function formatAthleteFieldValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') {
    try {
      const serialized = JSON.stringify(value) ?? ''
      return serialized.length > MAX_FIELD_VALUE_LENGTH
        ? `${serialized.slice(0, MAX_FIELD_VALUE_LENGTH)}…`
        : serialized
    } catch {
      return ''
    }
  }
  return String(value)
}

function deriveAllFields(athlete: IntervalsAthlete): IntervalsFieldRow[] {
  return Object.entries(athlete).map(([key, value]) => ({
    key,
    group: groupForAthleteKey(key),
    value: formatAthleteFieldValue(value),
  }))
}

const PANEL_CLASS_NAME =
  'rounded-2xl sm:rounded-3xl border border-gray-200/50 bg-white/90 p-8 text-center shadow-xl backdrop-blur-xl'

// Contenedor centrado clásico (antes en el <main>): envuelve solo la ficha
// Persona, las píldoras y los estados de carga/error/409. El panel de
// sección va fuera, a todo ancho.
const CENTERED_CONTAINER_CLASS_NAME =
  'mx-auto w-full max-w-7xl px-3 sm:px-4 lg:px-8'

const PRIMARY_BUTTON_CLASS_NAME =
  'inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-blue-500 px-6 py-3 text-base font-semibold text-white shadow-lg shadow-blue-500/30 transition-all duration-300 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2'

/**
 * Fase 2: datos reales desde GET /api/intervals/overview. La ficha Persona va
 * siempre arriba y las pastillas eligen el bloque inferior. "Día a día" es la
 * sección por defecto.
 */
function IntervalsContent() {
  const { t, language } = useLanguage()
  const { session, loading: sessionLoading } = useSession()
  const sessionKey = sessionScopeKey(session)
  const [section, setSection] = useState<IntervalsSection>('dayByDay')
  const [totalsTab, setTotalsTab] = useState<TotalsTab>('summary')
  const [revision, setRevision] = useState(0)
  const requestIdRef = useRef(0)
  const sectionPanelRef = useRef<HTMLDivElement>(null)

  // Cada píldora abre su sección desde arriba: sin esto, el panel heredaría
  // el scroll (vertical y horizontal) de la sección anterior.
  useEffect(() => {
    const panel = sectionPanelRef.current
    if (panel === null) return
    panel.scrollTop = 0
    panel.scrollLeft = 0
  }, [section])

  const [state, setState] = useState<OverviewState>({
    ownerSessionKey: null,
    status: 'loading',
  })

  useEffect(() => {
    if (sessionLoading || sessionKey === null) return

    const controller = new AbortController()
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    const isStale = () =>
      controller.signal.aborted || requestIdRef.current !== requestId

    void (async () => {
      try {
        const raw = await apiRequest<unknown>(OVERVIEW_PATH, {
          signal: controller.signal,
          headers: bearerHeaders(session),
        })
        if (isStale()) return
        const data = parseOverview(raw)
        if (data === null) {
          setState({ ownerSessionKey: sessionKey, status: 'error' })
          return
        }
        setState({ ownerSessionKey: sessionKey, status: 'ok', data })
      } catch (caught) {
        if (isStale()) return
        if (caught instanceof Error && caught.name === 'AbortError') return
        const notConnected =
          caught instanceof ApiError &&
          (caught.status === 409 ||
            caught.code === 'not_connected' ||
            caught.message === 'not_connected')
        setState({
          ownerSessionKey: sessionKey,
          status: notConnected ? 'not_connected' : 'error',
        })
      }
    })()

    return () => {
      controller.abort()
    }
  }, [session, sessionKey, sessionLoading, revision])

  const reload = useCallback(() => {
    if (sessionKey === null) return
    requestIdRef.current += 1
    setState({ ownerSessionKey: sessionKey, status: 'loading' })
    setRevision((value) => value + 1)
  }, [sessionKey])

  const isEnglish = language === 'en'

  // Mismas claves que las vistas: en EN coinciden con sus encabezados; en ES
  // el diccionario solo trae locale y mandan estos defaults.
  const sectionLabels: Record<IntervalsSection, string> = {
    dayByDay: t.intervals.dayByDay ?? 'Día a día',
    trainings: t.intervals.trainings ?? 'Entrenamientos',
    planning: t.intervals.planning ?? 'Planificación',
    totals: isEnglish ? 'Totals' : 'Totales',
    extras: t.intervals.extras ?? 'Extras',
  }

  const totalsTabLabels: Record<TotalsTab, string> = isEnglish
    ? { summary: 'Summary', power: 'Power', compare: 'Compare' }
    : { summary: 'Resumen', power: 'Potencia', compare: 'Comparar' }

  const current: OverviewState =
    sessionKey !== null && state.ownerSessionKey === sessionKey
      ? state
      : { ownerSessionKey: sessionKey, status: 'loading' }
  const overviewData = current.status === 'ok' ? current.data : null
  const allFields = useMemo(
    () =>
      overviewData === null ? [] : deriveAllFields(overviewData.athlete),
    [overviewData],
  )

  if (current.status === 'loading') {
    return (
      <div className={CENTERED_CONTAINER_CLASS_NAME}>
        <LoadingState
          label={
            isEnglish
              ? 'Loading Intervals data…'
              : 'Cargando datos de Intervals…'
          }
        />
      </div>
    )
  }

  if (current.status === 'not_connected') {
    return (
      <div className={CENTERED_CONTAINER_CLASS_NAME}>
        <div className={PANEL_CLASS_NAME}>
          <h2 className="text-xl font-bold text-gray-900">
            {isEnglish
              ? 'Intervals.icu not connected'
              : 'Intervals.icu sin conectar'}
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-gray-600 sm:text-base">
            {isEnglish
              ? 'Connect your Intervals.icu account to see your trainings, wellness and planning here.'
              : 'Conecta tu cuenta de Intervals.icu para ver aquí tus entrenamientos, wellness y planificación.'}
          </p>
          <Link
            href="/third-party"
            className={`mt-5 ${PRIMARY_BUTTON_CLASS_NAME}`}
          >
            {isEnglish ? 'Connect Intervals.icu' : 'Conectar Intervals.icu'}
          </Link>
        </div>
      </div>
    )
  }

  if (current.status === 'error') {
    return (
      <div className={CENTERED_CONTAINER_CLASS_NAME}>
        <div role="alert" className={PANEL_CLASS_NAME}>
          <h2 className="text-xl font-bold text-gray-900">
            {isEnglish
              ? 'Could not load Intervals data'
              : 'No se pudieron cargar los datos de Intervals'}
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-gray-600 sm:text-base">
            {isEnglish
              ? 'Check your connection and try again.'
              : 'Comprueba tu conexión e inténtalo de nuevo.'}
          </p>
          <button
            type="button"
            onClick={reload}
            className={`mt-5 ${PRIMARY_BUTTON_CLASS_NAME}`}
          >
            {t.intervals.retryConnection ??
              (isEnglish ? 'Retry' : 'Reintentar')}
          </button>
        </div>
      </div>
    )
  }

  const data = current.data
  // T32: la API siempre devuelve métrico; las preferencias del atleta
  // solo cambian cómo se pinta. Esta página manda: deriva las unidades
  // una vez y las pasa a todos los componentes (Persona, que también
  // sabría derivarlas de su `athlete`, recibe estas mismas).
  const units = deriveUnitsFromAthlete(data.athlete)

  return (
    <>
      <div className={CENTERED_CONTAINER_CLASS_NAME}>
        {data.source === 'env-demo' && (
          <div className="mb-6 flex justify-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-4 py-1.5 text-sm font-semibold text-amber-900 shadow-sm">
              {isEnglish
                ? 'Demo data (server account)'
                : 'Datos demo (cuenta del servidor)'}
            </span>
          </div>
        )}

        <div className="mb-8 sm:mb-10">
          <IntervalsTodayCard
            wellness={data.wellness}
            activities={data.activities}
            plannedEvents={data.plannedEvents}
            labels={isEnglish ? IDEAS_LABELS_EN.today : undefined}
          />
        </div>

        <IntervalsPersona
          athlete={data.athlete}
          allFields={allFields}
          labels={
            isEnglish
              ? { ...t.intervals, ...IDEAS_LABELS_EN.personaExtras }
              : t.intervals
          }
          units={units}
        />

        <div
          className="mt-12 sm:mt-16 mb-8 flex flex-wrap justify-center gap-3 sm:gap-4"
          role="tablist"
          aria-label="Intervals"
        >
          {(Object.keys(sectionLabels) as IntervalsSection[]).map((key) => {
            const Icon = SECTION_ICONS[key]
            const selected = section === key
            // Con ratón: preventDefault en mousedown impide que el foco centre
            // la pastilla en el viewport y desplace la página. Por teclado no
            // hay mousedown, así Tab conserva el foco y Enter/Espacio activan.
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={selected}
                onMouseDown={(event) => {
                  if (event.button === 0) event.preventDefault()
                }}
                onClick={() => setSection(key)}
                className={
                  selected
                    ? 'inline-flex items-center gap-2.5 rounded-full bg-gradient-to-r from-blue-600 to-blue-500 px-6 sm:px-9 py-3 text-base sm:text-lg font-semibold text-white shadow-lg shadow-blue-500/30 transition-all duration-300 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2'
                    : 'inline-flex items-center gap-2.5 rounded-full bg-white/90 backdrop-blur-xl border border-gray-200/50 px-6 sm:px-9 py-3 text-base sm:text-lg font-semibold text-blue-900 shadow transition-all duration-300 hover:scale-105 hover:border-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2'
                }
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                {sectionLabels[key]}
              </button>
            )
          })}
        </div>
      </div>

      {/* Panel a todo ancho (excepción): fuera del contenedor centrado, en
          una sección w-full con solo el padding lateral. Alto fijo e igual
          para todas las secciones: el scroll es interno. Fondo transparente
          y padding mínimo para no duplicar las tarjetas internas. */}
      <section className="w-full px-4 sm:px-8 lg:px-12">
        <div
          ref={sectionPanelRef}
          className="h-[68vh] min-h-[420px] max-h-[900px] w-full max-w-full overflow-x-auto overflow-y-auto rounded-2xl border border-gray-200/50 bg-transparent p-2 shadow-sm sm:rounded-3xl sm:p-3"
        >
          {section === 'dayByDay' && (
            <IntervalsWellness
              days={data.wellness}
              activities={data.activities}
              labels={
                isEnglish
                  ? { ...t.intervals, ...IDEAS_LABELS_EN.wellnessExtras }
                  : t.intervals
              }
              units={units}
            />
          )}
          {section === 'trainings' && (
            <IntervalsActivities
              activities={data.activities}
              labels={
                isEnglish
                  ? { ...t.intervals, ...IDEAS_LABELS_EN.activitiesExtras }
                  : t.intervals
              }
              analysisLabels={
                isEnglish ? IDEAS_LABELS_EN.activityAnalysis : undefined
              }
              units={units}
            />
          )}
          {section === 'planning' && (
            <IntervalsPlan
              events={data.plannedEvents}
              activities={data.activities}
              wellnessDays={data.wellness}
              labels={
                isEnglish
                  ? { ...t.intervals, ...IDEAS_LABELS_EN.planExtras }
                  : t.intervals
              }
              units={units}
            />
          )}
          {section === 'totals' && (
            <div>
              <div
                className="mb-4 flex flex-wrap items-center justify-center gap-2 px-1 pt-1"
                role="tablist"
                aria-label={sectionLabels.totals}
              >
                {(Object.keys(totalsTabLabels) as TotalsTab[]).map((key) => {
                  const selected = totalsTab === key
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setTotalsTab(key)}
                      className={
                        selected
                          ? 'rounded-full bg-gradient-to-r from-blue-600 to-blue-500 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-blue-500/30 transition-all duration-300 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2'
                          : 'rounded-full border border-gray-200/70 bg-white/90 px-4 py-2 text-sm font-semibold text-blue-900 shadow-sm backdrop-blur-xl transition-all duration-300 hover:scale-105 hover:border-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2'
                      }
                    >
                      {totalsTabLabels[key]}
                    </button>
                  )
                })}
              </div>

              {totalsTab === 'summary' && (
                <IntervalsTotals
                  activities={data.activities}
                  athlete={data.athlete}
                  units={units}
                  labels={isEnglish ? IDEAS_LABELS_EN.totals : undefined}
                />
              )}
              {totalsTab === 'power' && (
                <IntervalsPowerProfile
                  units={units}
                  labels={
                    isEnglish ? IDEAS_LABELS_EN.powerProfile : undefined
                  }
                />
              )}
              {totalsTab === 'compare' && (
                <IntervalsCompare
                  activities={data.activities}
                  wellnessDays={data.wellness}
                  units={units}
                  labels={isEnglish ? IDEAS_LABELS_EN.compare : undefined}
                />
              )}
            </div>
          )}
          {section === 'extras' && (
            <IntervalsExtras
              extras={data.extras}
              activities={data.activities}
              labels={
                isEnglish
                  ? { ...t.intervals, ...IDEAS_LABELS_EN.extrasExtras }
                  : t.intervals
              }
              units={units}
            />
          )}
        </div>
      </section>
    </>
  )
}

export default function IntervalsPage() {
  const { t } = useLanguage()

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 relative overflow-hidden">
        <AmbientBackdrop />

        <Navigation title={t.navigation.intervals} showBackButton={true} />

        <main className="intervals-scroll-scope relative z-10 w-full py-6 lg:py-10">
          <RoleGuard requiredPermission="view_data">
            <IntervalsContent />
          </RoleGuard>
        </main>
      </div>
    </ProtectedRoute>
  )
}
