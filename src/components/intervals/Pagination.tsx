'use client'

import { useId, useState } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react'
import { cn } from 'cn'
import { Button, buttonVariants } from '@/components/ui/button'
import { Select } from '@/components/ui/select'

/** Textos visibles y accesibles de la paginación (defaults en español). */
export interface PaginationLabels {
  previous: string
  next: string
  first: string
  last: string
  page: string
  of: string
  showing: string
  pageSize: string
}

export interface PaginationProps {
  /** Página actual, en base 0 (0 = primera página). */
  page: number
  /** Elementos por página. */
  pageSize: number
  /** Total de elementos entre todas las páginas. */
  totalItems: number
  /** Se llama con la página destino, también en base 0. */
  onPageChange: (page: number) => void
  /**
   * Si se aporta, se muestra el selector de tamaño. Al cambiar de tamaño
   * también se llama a `onPageChange(0)` para volver a la primera página.
   */
  onPageSizeChange?: (size: number) => void
  /** Opciones del selector de tamaño. Default: `[10, 20, 50, 100]`. */
  pageSizeOptions?: number[]
  labels?: Partial<PaginationLabels>
}

const DEFAULT_LABELS: PaginationLabels = {
  previous: 'Página anterior',
  next: 'Página siguiente',
  first: 'Primera página',
  last: 'Última página',
  page: 'Página',
  of: 'de',
  showing: 'Mostrando',
  pageSize: 'Por página',
}

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100]

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * Paginación presentacional y accesible.
 *
 * `page` es base 0: se muestra como `page + 1` y `onPageChange` recibe
 * valores base 0. Con 0 elementos hay 1 página vacía («Mostrando 0–0 de 0»)
 * y todos los botones de navegación quedan deshabilitados. El único estado
 * interno es el texto del input de salto, sincronizado con `page`.
 */
export function Pagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions,
  labels,
}: PaginationProps) {
  const resolvedLabels = { ...DEFAULT_LABELS, ...labels }

  const safePageSize =
    Number.isFinite(pageSize) && pageSize > 0 ? Math.trunc(pageSize) : 10
  const safeTotalItems =
    Number.isFinite(totalItems) && totalItems > 0 ? Math.trunc(totalItems) : 0
  const totalPages = Math.max(1, Math.ceil(safeTotalItems / safePageSize))
  const requestedPage = Number.isFinite(page) ? Math.trunc(page) : 0
  const safePage = clamp(requestedPage, 0, totalPages - 1)

  const showingFrom = safeTotalItems === 0 ? 0 : safePage * safePageSize + 1
  const showingTo = Math.min(safeTotalItems, (safePage + 1) * safePageSize)
  const isFirstPage = safePage <= 0
  const isLastPage = safePage >= totalPages - 1

  const rawOptions =
    pageSizeOptions && pageSizeOptions.length > 0
      ? pageSizeOptions
      : DEFAULT_PAGE_SIZE_OPTIONS
  const sizeOptions = rawOptions.includes(safePageSize)
    ? rawOptions
    : [...rawOptions, safePageSize]

  const uid = useId().replace(/:/g, '')
  const pageSizeId = `pagination-page-size-${uid}`
  const pageInputId = `pagination-page-${uid}`

  // Borrador del input de salto, etiquetado con la página sobre la que se
  // escribió: al cambiar `page` por fuera el valor visible se resincroniza.
  const [draft, setDraft] = useState<{ forPage: number; value: string } | null>(
    null,
  )
  const pageInputValue =
    draft && draft.forPage === safePage ? draft.value : String(safePage + 1)

  function goToPage(targetPage: number) {
    const clamped = clamp(Math.trunc(targetPage), 0, totalPages - 1)
    if (clamped !== safePage) onPageChange(clamped)
  }

  function handlePageSizeChange(rawValue: string) {
    const nextSize = Number(rawValue)
    if (!onPageSizeChange || !Number.isFinite(nextSize) || nextSize <= 0) return
    onPageSizeChange(Math.trunc(nextSize))
    if (safePage !== 0) onPageChange(0)
  }

  function commitJump(rawValue: string) {
    const parsed = Number.parseInt(rawValue, 10)
    if (Number.isNaN(parsed)) {
      setDraft(null)
      return
    }
    const displayPage = clamp(parsed, 1, totalPages)
    setDraft({ forPage: safePage, value: String(displayPage) })
    goToPage(displayPage - 1)
  }

  function handleJumpSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const field = event.currentTarget.elements.namedItem('pageJump')
    commitJump(field instanceof HTMLInputElement ? field.value : pageInputValue)
  }

  const navButtonClassName = 'h-9 w-9 shrink-0'

  return (
    <nav className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl border border-gray-200/50 bg-white/90 px-4 py-3 shadow-sm backdrop-blur-xl sm:rounded-3xl">
      <p
        aria-live="polite"
        className="text-sm text-gray-600"
      >
        {resolvedLabels.showing} {showingFrom}–{showingTo} {resolvedLabels.of}{' '}
        {safeTotalItems}
      </p>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {onPageSizeChange ? (
          <div className="flex items-center gap-2">
            <label
              htmlFor={pageSizeId}
              className="text-sm whitespace-nowrap text-gray-600"
            >
              {resolvedLabels.pageSize}
            </label>
            <div className="w-24">
              <Select
                id={pageSizeId}
                className="h-9 py-0"
                value={safePageSize}
                onChange={(event) => handlePageSizeChange(event.target.value)}
              >
                {sizeOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        ) : null}

        <form
          onSubmit={handleJumpSubmit}
          noValidate
          className="flex items-center gap-2"
        >
          <label
            htmlFor={pageInputId}
            className="flex items-center gap-2 text-sm whitespace-nowrap text-gray-600"
          >
            {resolvedLabels.page}
            <input
              id={pageInputId}
              name="pageJump"
              type="number"
              inputMode="numeric"
              min={1}
              max={totalPages}
              value={pageInputValue}
              onChange={(event) =>
                setDraft({ forPage: safePage, value: event.target.value })
              }
              className="h-9 w-16 rounded-lg border border-gray-300 bg-white px-2 text-center text-sm text-gray-900 shadow-sm outline-none transition-colors hover:border-blue-300 focus-visible:border-blue-500 focus-visible:ring-3 focus-visible:ring-blue-500/40"
            />
            {resolvedLabels.of} {totalPages}
          </label>
          {/* Botón nativo: el clic commitea el borrador sin depender del
              submit del form; Enter sigue entrando por `onSubmit`. */}
          <button
            type="button"
            onClick={() => commitJump(pageInputValue)}
            className={cn(
              buttonVariants({
                variant: 'secondary',
                size: 'icon',
                className: 'h-9 w-9',
              }),
            )}
            aria-label={resolvedLabels.page}
            title={resolvedLabels.page}
          >
            <ArrowRight aria-hidden="true" />
          </button>
        </form>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className={navButtonClassName}
            disabled={isFirstPage}
            onClick={() => goToPage(0)}
            aria-label={resolvedLabels.first}
            title={resolvedLabels.first}
          >
            <ChevronsLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className={navButtonClassName}
            disabled={isFirstPage}
            onClick={() => goToPage(safePage - 1)}
            aria-label={resolvedLabels.previous}
            title={resolvedLabels.previous}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className={navButtonClassName}
            disabled={isLastPage}
            onClick={() => goToPage(safePage + 1)}
            aria-label={resolvedLabels.next}
            title={resolvedLabels.next}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className={navButtonClassName}
            disabled={isLastPage}
            onClick={() => goToPage(totalPages - 1)}
            aria-label={resolvedLabels.last}
            title={resolvedLabels.last}
          >
            <ChevronsRight aria-hidden="true" />
          </Button>
        </div>
      </div>
    </nav>
  )
}

export default Pagination
