'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Navigation from '@/components/Navigation'
import ProtectedRoute from '@/components/ProtectedRoute'
import RoleGuard from '@/components/RoleGuard'
import ThirdPartyIntegrations from '@/components/intervals/ThirdPartyIntegrations'
import { AmbientBackdrop } from '@/components/ui/ambient-backdrop'
import { LoadingState } from '@/components/ui/loading-state'
import { useLanguage } from '@/contexts/LanguageContext'
import { useSession } from '@/contexts/SessionContext'
import { useKubiosMe } from '@/hooks/useKubiosPersonal'
import { apiRequest } from '@/lib/api-client'
import type { ClientSession } from '@/lib/api-types'
import { isKubiosPersonalVisible } from '@/lib/kubios-personal'

const ME_PATH = '/api/intervals/me'
const CONNECT_PATH = '/api/intervals/connect'

type UnknownRecord = Record<string, unknown>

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

/**
 * Fase 2: el estado de conexión viene de la API real. Intervals desde
 * GET /api/intervals/me, Kubios desde el resumen propio (useKubiosMe, mismo
 * criterio de visibilidad que Navigation) y la conexión de Intervals desde
 * POST /api/intervals/connect.
 */
function ThirdPartyContent() {
  const { t } = useLanguage()
  const router = useRouter()
  const { session, loading: sessionLoading } = useSession()
  const sessionKey = sessionScopeKey(session)
  const { view: kubiosView } = useKubiosMe()
  const [intervalsState, setIntervalsState] = useState<{
    ownerSessionKey: string | null
    connected: boolean
    resolved: boolean
  }>({ ownerSessionKey: null, connected: false, resolved: false })
  const requestIdRef = useRef(0)

  const kubiosConnected =
    kubiosView.phase === 'data' &&
    kubiosView.data !== null &&
    isKubiosPersonalVisible(
      kubiosView.data.status,
      kubiosView.data.measurement_count,
    )

  useEffect(() => {
    if (sessionLoading || sessionKey === null) return

    const controller = new AbortController()
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    const isStale = () =>
      controller.signal.aborted || requestIdRef.current !== requestId

    void (async () => {
      try {
        const raw = await apiRequest<unknown>(ME_PATH, {
          signal: controller.signal,
          headers: bearerHeaders(session),
        })
        if (isStale()) return
        setIntervalsState({
          ownerSessionKey: sessionKey,
          connected: isRecord(raw) && raw.connected === true,
          resolved: true,
        })
      } catch (caught) {
        if (isStale()) return
        if (caught instanceof Error && caught.name === 'AbortError') return
        setIntervalsState({
          ownerSessionKey: sessionKey,
          connected: false,
          resolved: true,
        })
      } finally {
        // Fail-closed: si la petición terminó sin publicar estado (p. ej.
        // error de red), cuenta como resuelta sin conectar para no dejar
        // el gate de carga colgado. Lo obsoleto (otra sesión/desmontaje)
        // no publica nada, así el cambio de sesión vuelve a carga.
        if (!isStale()) {
          setIntervalsState((prev) =>
            prev.ownerSessionKey === sessionKey && prev.resolved
              ? prev
              : {
                  ownerSessionKey: sessionKey,
                  connected:
                    prev.ownerSessionKey === sessionKey
                      ? prev.connected
                      : false,
                  resolved: true,
                },
          )
        }
      }
    })()

    return () => {
      controller.abort()
    }
  }, [session, sessionKey, sessionLoading])

  const intervalsConnected =
    sessionKey !== null && intervalsState.ownerSessionKey === sessionKey
      ? intervalsState.connected
      : false

  const connectIntervals = async (
    athleteId: string,
    apiKey: string,
  ): Promise<boolean> => {
    try {
      const raw = await apiRequest<unknown>(CONNECT_PATH, {
        method: 'POST',
        body: JSON.stringify({ athleteId, apiKey }),
        headers: bearerHeaders(session),
      })
      const ok = isRecord(raw) && raw.ok === true
      if (ok && sessionKey !== null) {
        setIntervalsState({
          ownerSessionKey: sessionKey,
          connected: true,
          resolved: true,
        })
      }
      return ok
    } catch {
      return false
    }
  }

  // Gate de carga: resuelto = la fuente ya asentó un estado (datos o
  // error fail-closed). Kubios lo expone por fase; Intervals lo marca al
  // resolverse su petición para esta sesión. Hasta que resuelvan ambos
  // solo se pinta el estado de carga, sin el flash de «sin conectar» por
  // defecto ni el modal.
  const kubiosResolved =
    kubiosView.phase === 'data' || kubiosView.phase === 'error'
  const intervalsResolved =
    sessionKey !== null &&
    intervalsState.ownerSessionKey === sessionKey &&
    intervalsState.resolved

  if (!kubiosResolved || !intervalsResolved) {
    return (
      <LoadingState
        label={t.data.loading}
        className="mx-auto min-h-52 w-full max-w-md"
      />
    )
  }

  return (
    <ThirdPartyIntegrations
      kubiosConnected={kubiosConnected}
      intervalsConnected={intervalsConnected}
      onOpenIntervals={() => router.push('/intervals')}
      onConnectIntervals={connectIntervals}
      labels={t.intervals}
    />
  )
}

export default function ThirdPartyPage() {
  const { t } = useLanguage()

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 relative overflow-hidden">
        <AmbientBackdrop />

        <Navigation title={t.navigation.thirdParty} showBackButton={true} />

        <main className="relative z-10 mx-auto max-w-7xl px-3 py-6 sm:px-4 lg:px-8 lg:py-10">
          <RoleGuard requiredPermission="view_data">
            <ThirdPartyContent />
          </RoleGuard>
        </main>
      </div>
    </ProtectedRoute>
  )
}
