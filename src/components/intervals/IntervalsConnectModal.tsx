'use client'

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import type { IntervalsLabels } from '@/lib/intervals/types'

/**
 * Etiquetas propias del modal. Se intersectan con `Partial<IntervalsLabels>`
 * (contrato T1) para aceptar el objeto de etiquetas del coordinador sin dejar
 * de poder traducir textos que solo usa el modal. `prototypeWarning` ya era un
 * default local, pero no forma parte de `IntervalsLabels`, así que se tipa aquí.
 */
export interface IntervalsConnectModalLabels {
  connectDescription?: string
  athleteIdRequired?: string
  apiKeyRequired?: string
  showApiKey?: string
  hideApiKey?: string
  openIntervalsSettings?: string
  retryConnection?: string
  prototypeWarning?: string
}

export interface IntervalsConnectModalProps {
  open: boolean
  onClose: () => void
  onConnect: (athleteId: string, apiKey: string) => Promise<boolean>
  /** Se llama al confirmarse la conexión, justo antes de `onClose`. */
  onSuccess?: () => void
  labels?: Partial<IntervalsLabels> & IntervalsConnectModalLabels
}

type ConnectStatus = 'idle' | 'connecting' | 'success' | 'error'

const SUCCESS_CLOSE_DELAY_MS = 1200

export function IntervalsConnectModal({
  open,
  onClose,
  onConnect,
  onSuccess,
  labels,
}: IntervalsConnectModalProps) {
  // Resolución por clave con `??` (patrón de IntervalsExtras/IntervalsPlan):
  // un `undefined` explícito en `labels` no pisa el default en español, a
  // diferencia del antiguo spread de defaults.
  const resolved = {
    connect: labels?.connect ?? 'Conectar',
    connected: labels?.connected ?? 'Conectado',
    athleteId: labels?.athleteId ?? 'ID de atleta',
    apiKey: labels?.apiKey ?? 'Clave API',
    apiKeyHelp:
      labels?.apiKeyHelp ??
      'la clave API está en intervals.icu: Settings > Developer',
    prototypeWarning:
      labels?.prototypeWarning ??
      'Prototipo Fase 1: no introduzcas tu clave API real. La conexión es simulada y la clave no se guarda ni se envía a ningún sitio.',
    connecting: labels?.connecting ?? 'Conectando…',
    connectError:
      labels?.connectError ??
      'No se pudo conectar con Intervals.icu. Revisa el ID de atleta y la clave API e inténtalo de nuevo.',
    connectSuccess:
      labels?.connectSuccess ?? 'Conexión con Intervals.icu realizada.',
    cancel: labels?.cancel ?? 'Cancelar',
    connectDescription:
      labels?.connectDescription ??
      'Introduce tu ID de atleta y tu clave API para conectar tu perfil de Intervals.icu.',
    athleteIdRequired:
      labels?.athleteIdRequired ?? 'Introduce el ID de atleta.',
    apiKeyRequired: labels?.apiKeyRequired ?? 'Introduce la clave API.',
    showApiKey: labels?.showApiKey ?? 'Mostrar clave API',
    hideApiKey: labels?.hideApiKey ?? 'Ocultar clave API',
    openIntervalsSettings:
      labels?.openIntervalsSettings ?? 'Abrir intervals.icu/settings',
    retryConnection: labels?.retryConnection ?? 'Reintentar conexión',
  }
  const uid = useId().replace(/:/g, '')
  const titleId = `intervals-connect-title-${uid}`
  const athleteIdInputId = `${uid}-athlete-id`
  const athleteIdErrorId = `${uid}-athlete-id-error`
  const apiKeyInputId = `${uid}-api-key`
  const apiKeyHelpId = `${uid}-api-key-help`
  const apiKeyErrorId = `${uid}-api-key-error`

  const [athleteId, setAthleteId] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [showApiKey, setShowApiKey] = useState(false)
  const [status, setStatus] = useState<ConnectStatus>('idle')
  const [athleteIdError, setAthleteIdError] = useState<string | null>(null)
  const [apiKeyError, setApiKeyError] = useState<string | null>(null)

  const athleteIdInputRef = useRef<HTMLInputElement>(null)
  const apiKeyInputRef = useRef<HTMLInputElement>(null)
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isConnecting = status === 'connecting'
  const isSuccess = status === 'success'
  const isBusy = isConnecting || isSuccess

  // Al abrir: limpia credenciales de un intento anterior (ajuste de estado
  // durante el render, sin efectos) y enfoca el primer campo al montar.
  const [previousOpen, setPreviousOpen] = useState(open)
  if (previousOpen !== open) {
    setPreviousOpen(open)
    if (open) {
      setAthleteId('')
      setApiKey('')
      setShowApiKey(false)
      setStatus('idle')
      setAthleteIdError(null)
      setApiKeyError(null)
    }
  }

  useEffect(() => {
    if (open) athleteIdInputRef.current?.focus()
  }, [open])

  useEffect(
    () => () => {
      if (successTimerRef.current !== null) {
        clearTimeout(successTimerRef.current)
      }
    },
    [],
  )

  const clearSuccessTimer = () => {
    if (successTimerRef.current !== null) {
      clearTimeout(successTimerRef.current)
      successTimerRef.current = null
    }
  }

  // Escape, la X del diálogo y Cancelar pasan por aquí: nada cierra mientras conecta.
  const requestClose = () => {
    if (isConnecting) return
    clearSuccessTimer()
    onClose()
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) requestClose()
  }

  const handleAthleteIdChange = (value: string) => {
    setAthleteId(value)
    if (athleteIdError !== null) setAthleteIdError(null)
    if (status === 'error') setStatus('idle')
  }

  const handleApiKeyChange = (value: string) => {
    setApiKey(value)
    if (apiKeyError !== null) setApiKeyError(null)
    if (status === 'error') setStatus('idle')
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isBusy) return

    const cleanAthleteId = athleteId.trim()
    const cleanApiKey = apiKey.trim()
    const nextAthleteIdError = cleanAthleteId
      ? null
      : resolved.athleteIdRequired
    const nextApiKeyError = cleanApiKey ? null : resolved.apiKeyRequired
    setAthleteIdError(nextAthleteIdError)
    setApiKeyError(nextApiKeyError)
    if (nextAthleteIdError !== null || nextApiKeyError !== null) {
      setStatus('idle')
      if (nextAthleteIdError !== null) {
        athleteIdInputRef.current?.focus()
      } else {
        apiKeyInputRef.current?.focus()
      }
      return
    }

    setStatus('connecting')
    try {
      const connected = await onConnect(cleanAthleteId, cleanApiKey)
      if (!connected) {
        setStatus('error')
        return
      }
      setStatus('success')
      setApiKey('')
      clearSuccessTimer()
      successTimerRef.current = setTimeout(() => {
        successTimerRef.current = null
        try {
          onSuccess?.()
        } finally {
          onClose()
        }
      }, SUCCESS_CLOSE_DELAY_MS)
    } catch {
      setStatus('error')
    }
  }

  const inputClassName = (hasError: boolean) =>
    `w-full bg-white/70 border rounded-xl px-3 sm:px-4 py-3 sm:py-3.5 text-gray-900 placeholder-gray-400 focus:ring-2 focus:border-transparent focus:outline-none transition-all duration-300 hover:bg-white/90 text-sm sm:text-base disabled:opacity-60 ${
      hasError
        ? 'border-red-400 focus:ring-red-500/40'
        : 'border-gray-300 focus:ring-blue-500'
    }`

  const apiKeyDescribedBy = apiKeyError
    ? `${apiKeyHelpId} ${apiKeyErrorId}`
    : apiKeyHelpId

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent aria-labelledby={titleId} className="p-5 sm:p-8">
        <div className="mb-4 flex items-start gap-4">
          <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 p-3 shadow-lg">
            <Activity className="h-6 w-6 text-white" aria-hidden="true" />
          </div>
          <DialogTitle id={titleId} className="pt-1">
            {resolved.connect} Intervals.icu
          </DialogTitle>
        </div>

        <DialogDescription>{resolved.connectDescription}</DialogDescription>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
          <div>
            <label
              htmlFor={athleteIdInputId}
              className="mb-2 block text-sm font-semibold text-gray-700"
            >
              {resolved.athleteId}
            </label>
            <input
              ref={athleteIdInputRef}
              id={athleteIdInputId}
              type="text"
              value={athleteId}
              onChange={(event) => handleAthleteIdChange(event.target.value)}
              disabled={isBusy}
              autoComplete="off"
              placeholder="i123456"
              aria-invalid={athleteIdError !== null}
              aria-describedby={
                athleteIdError !== null ? athleteIdErrorId : undefined
              }
              className={inputClassName(athleteIdError !== null)}
            />
            {athleteIdError !== null && (
              <p
                id={athleteIdErrorId}
                className="mt-1.5 text-sm font-medium text-red-600"
              >
                {athleteIdError}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor={apiKeyInputId}
              className="mb-2 block text-sm font-semibold text-gray-700"
            >
              {resolved.apiKey}
            </label>
            <div className="relative">
              <input
                ref={apiKeyInputRef}
                id={apiKeyInputId}
                type={showApiKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(event) => handleApiKeyChange(event.target.value)}
                disabled={isBusy}
                autoComplete="off"
                placeholder="••••••••"
                aria-invalid={apiKeyError !== null}
                aria-describedby={apiKeyDescribedBy}
                className={`${inputClassName(apiKeyError !== null)} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowApiKey((previous) => !previous)}
                disabled={isBusy}
                aria-label={
                  showApiKey ? resolved.hideApiKey : resolved.showApiKey
                }
                aria-pressed={showApiKey}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
              >
                {showApiKey ? (
                  <EyeOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Eye className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </div>
            <p
              id={apiKeyHelpId}
              className="mt-1.5 text-xs text-gray-500 sm:text-sm"
            >
              {resolved.apiKeyHelp}.{' '}
              <a
                href="https://intervals.icu/settings"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-blue-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:rounded"
              >
                {resolved.openIntervalsSettings}
                <ExternalLink
                  className="mb-0.5 ml-1 inline h-3.5 w-3.5"
                  aria-hidden="true"
                />
              </a>
            </p>
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs sm:text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <p>{resolved.prototypeWarning}</p>
            </div>
            {apiKeyError !== null && (
              <p
                id={apiKeyErrorId}
                className="mt-1.5 text-sm font-medium text-red-600"
              >
                {apiKeyError}
              </p>
            )}
          </div>

          {status === 'error' && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <p className="font-medium">{resolved.connectError}</p>
            </div>
          )}

          {isSuccess && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
            >
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <p className="font-medium">{resolved.connectSuccess}</p>
            </div>
          )}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={requestClose}
              disabled={isBusy}
              className="font-semibold"
            >
              {resolved.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isBusy}
              className="font-semibold"
            >
              {isConnecting ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden="true" />
                  {resolved.connecting}
                </>
              ) : isSuccess ? (
                <>
                  <CheckCircle2 aria-hidden="true" />
                  {resolved.connected}
                </>
              ) : (
                <>
                  {status === 'error'
                    ? resolved.retryConnection
                    : resolved.connect}
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default IntervalsConnectModal
