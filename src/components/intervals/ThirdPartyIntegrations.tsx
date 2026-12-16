'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  Heart,
  Link2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  IntervalsConnectModal,
  type IntervalsConnectModalLabels,
} from './IntervalsConnectModal'
import type { IntervalsLabels } from '@/lib/intervals/types'

/**
 * Etiquetas propias de esta vista. Se intersectan con `Partial<IntervalsLabels>`
 * (contrato T1) para aceptar el objeto de etiquetas del coordinador sin dejar
 * de poder traducir textos que solo usa esta vista.
 */
export interface ThirdPartyIntegrationsLabels {
  kubiosConnectedDescription?: string
  intervalsConnectedDescription?: string
  intervalsConnectDescription?: string
}

export interface ThirdPartyIntegrationsProps {
  kubiosConnected: boolean
  intervalsConnected: boolean
  onOpenIntervals: () => void
  onConnectIntervals: (
    athleteId: string,
    apiKey: string,
  ) => Promise<boolean>
  // Se reenvía tal cual a IntervalsConnectModal, así que su tipo también
  // acepta las etiquetas propias del modal (p. ej. `prototypeWarning`).
  labels?: Partial<IntervalsLabels> &
    ThirdPartyIntegrationsLabels &
    IntervalsConnectModalLabels
}

const KUBIOS_ADMIN_EMAIL = 'h2train@proton.me'

const CARD_CLASS_NAME =
  'bg-white/90 backdrop-blur-xl border border-gray-200/50 rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-xl'

const PRIMARY_LINK_CLASS_NAME =
  'inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-blue-700 to-indigo-600 px-5 text-base font-semibold text-white shadow-lg transition-all hover:from-blue-700 hover:via-blue-800 hover:to-indigo-700 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2'

function StatusBadge({
  connected,
  label,
}: {
  connected: boolean
  label: string
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
        connected
          ? 'border-green-200 bg-green-50 text-green-700'
          : 'border-gray-200 bg-gray-50 text-gray-600'
      }`}
    >
      {connected ? (
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <span
          className="h-2 w-2 rounded-full bg-gray-400"
          aria-hidden="true"
        />
      )}
      {label}
    </span>
  )
}

function IconBox({
  connected,
  children,
}: {
  connected: boolean
  children: ReactNode
}) {
  return (
    <span
      className={`flex shrink-0 p-3 sm:p-4 rounded-2xl shadow-lg ${
        connected
          ? 'bg-gradient-to-br from-blue-600 to-indigo-700'
          : 'bg-gradient-to-br from-slate-400 to-slate-500'
      }`}
    >
      {children}
    </span>
  )
}

export function ThirdPartyIntegrations({
  kubiosConnected,
  intervalsConnected,
  onOpenIntervals,
  onConnectIntervals,
  labels,
}: ThirdPartyIntegrationsProps) {
  // Resolución por clave con `??` (patrón de IntervalsExtras/IntervalsPlan):
  // un `undefined` explícito en `labels` no pisa el default en español, a
  // diferencia del antiguo spread de defaults. El mismo `labels` se reenvía
  // a IntervalsConnectModal, que resuelve igual.
  const resolved = {
    thirdParty: labels?.thirdParty ?? 'Tus integraciones',
    connected: labels?.connected ?? 'Conectado',
    notConnected: labels?.notConnected ?? 'Sin conectar',
    available: labels?.available ?? 'Disponibles',
    connect: labels?.connect ?? 'Conectar',
    kubiosAdminHint:
      labels?.kubiosAdminHint ??
      'Kubios solo se puede activar desde la administración y no se conecta desde esta pantalla.',
    contactAdmin: labels?.contactAdmin ?? 'Contacta con el administrador',
    open: labels?.open ?? 'Abrir',
    kubiosConnectedDescription:
      labels?.kubiosConnectedDescription ??
      'Tu plataforma de HRV y recuperación ya está vinculada a tu perfil.',
    intervalsConnectedDescription:
      labels?.intervalsConnectedDescription ??
      'Entrenamientos, wellness y planificación de Intervals.icu listos en tu perfil.',
    intervalsConnectDescription:
      labels?.intervalsConnectDescription ??
      'Conecta tu cuenta para ver entrenamientos, wellness y planificación.',
  }
  const [connectOpen, setConnectOpen] = useState(false)

  const kubiosCard = kubiosConnected ? (
    <article className={CARD_CLASS_NAME}>
      <div className="flex items-start gap-4">
        <IconBox connected>
          <Heart className="h-8 w-8 text-white sm:h-10 sm:w-10" aria-hidden="true" />
        </IconBox>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-bold text-gray-900">Kubios</h3>
            <StatusBadge connected label={resolved.connected} />
          </div>
          <p className="mt-1 text-sm text-gray-600 sm:text-base">
            {resolved.kubiosConnectedDescription}
          </p>
          <div className="mt-4">
            <Link href="/kubios" className={PRIMARY_LINK_CLASS_NAME}>
              <Heart className="h-4 w-4" aria-hidden="true" />
              {resolved.open} Kubios
            </Link>
          </div>
        </div>
      </div>
    </article>
  ) : (
    <article className={`${CARD_CLASS_NAME} opacity-75`}>
      <div className="flex items-start gap-4">
        <IconBox connected={false}>
          <Heart className="h-8 w-8 text-white sm:h-10 sm:w-10" aria-hidden="true" />
        </IconBox>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-bold text-gray-900">Kubios</h3>
            <StatusBadge connected={false} label={resolved.notConnected} />
          </div>
          <p className="mt-1 text-sm text-gray-600 sm:text-base">
            {resolved.kubiosAdminHint}{' '}
            <a
              href={`mailto:${KUBIOS_ADMIN_EMAIL}`}
              className="font-semibold text-blue-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:rounded"
            >
              {resolved.contactAdmin}: {KUBIOS_ADMIN_EMAIL}
            </a>
          </p>
        </div>
      </div>
    </article>
  )

  const intervalsCard = intervalsConnected ? (
    <article className={CARD_CLASS_NAME}>
      <div className="flex items-start gap-4">
        <IconBox connected>
          <Activity className="h-8 w-8 text-white sm:h-10 sm:w-10" aria-hidden="true" />
        </IconBox>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-bold text-gray-900">Intervals.icu</h3>
            <StatusBadge connected label={resolved.connected} />
          </div>
          <p className="mt-1 text-sm text-gray-600 sm:text-base">
            {resolved.intervalsConnectedDescription}
          </p>
          <div className="mt-4">
            <Button
              type="button"
              variant="primary"
              size="lg"
              onClick={onOpenIntervals}
              className="font-semibold"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              {resolved.open} Intervals
            </Button>
          </div>
        </div>
      </div>
    </article>
  ) : (
    <button
      type="button"
      onClick={() => setConnectOpen(true)}
      aria-label={`${resolved.connect} Intervals.icu`}
      className={`${CARD_CLASS_NAME} group w-full cursor-pointer text-left transition-all duration-300 hover:-translate-y-0.5 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2`}
    >
      <span className="flex items-start gap-4">
        <IconBox connected={false}>
          <Activity className="h-8 w-8 text-white sm:h-10 sm:w-10" aria-hidden="true" />
        </IconBox>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-xl font-bold text-gray-900">
              Intervals.icu
            </span>
            <StatusBadge
              connected={false}
              label={resolved.notConnected}
            />
          </span>
          <span className="mt-1 block text-sm text-gray-600 sm:text-base">
            {resolved.intervalsConnectDescription}
          </span>
          <span className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-blue-700 to-indigo-600 px-5 text-base font-semibold text-white shadow-lg transition-all group-hover:from-blue-700 group-hover:via-blue-800 group-hover:to-indigo-700">
            <Link2 className="h-4 w-4" aria-hidden="true" />
            {resolved.connect}
          </span>
        </span>
      </span>
    </button>
  )

  const hasConnected = kubiosConnected || intervalsConnected
  const hasAvailable = !kubiosConnected || !intervalsConnected

  return (
    <section aria-label={resolved.thirdParty}>
      {hasConnected && (
        <div>
          <h2 className="mb-4 text-xl font-bold text-gray-900 sm:text-2xl">
            {resolved.thirdParty}
          </h2>
          <div className="flex flex-col gap-5">
            {kubiosConnected && kubiosCard}
            {intervalsConnected && intervalsCard}
          </div>
        </div>
      )}

      {hasAvailable && (
        <div className={hasConnected ? 'mt-10' : undefined}>
          <h2 className="mb-4 text-xl font-bold text-gray-900 sm:text-2xl">
            {resolved.available}
          </h2>
          <div className="flex flex-col gap-5">
            {!kubiosConnected && kubiosCard}
            {!intervalsConnected && intervalsCard}
          </div>
        </div>
      )}

      <IntervalsConnectModal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        onConnect={onConnectIntervals}
        labels={labels}
      />
    </section>
  )
}

export default ThirdPartyIntegrations
