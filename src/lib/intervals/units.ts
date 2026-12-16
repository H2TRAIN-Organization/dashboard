/**
 * Unidades de visualización para Intervals.icu.
 *
 * La API devuelve SIEMPRE valores métricos (distancia en metros, velocidad
 * en m/s, temperatura en °C, peso en kg, altura en cm), sea cual sea la
 * preferencia del atleta. Las preferencias solo describen cómo quieren ver
 * esos datos; por eso todas las conversiones de este módulo parten del
 * valor métrico crudo de la API y nunca al revés: el cálculo interno (p. ej.
 * el IMC, kg/m²) se mantiene en métrico aunque se pinte en lb/in.
 *
 * Sin `units` explícito, la salida es métrica e idéntica a la histórica:
 * `METRIC_UNITS` es también el fallback ante cualquier preferencia
 * ausente o no reconocida.
 */

export interface IntervalsUnits {
  /** 'm' = métrico (km en pantallas de distancia); 'mi' = millas. */
  distance: 'm' | 'mi'
  temp: 'C' | 'F'
  weight: 'kg' | 'lb'
  height: 'cm' | 'in'
  wind: 'kmh' | 'mph'
}

export const METRIC_UNITS: IntervalsUnits = {
  distance: 'm',
  temp: 'C',
  weight: 'kg',
  height: 'cm',
  wind: 'kmh',
}

/**
 * Preferencias del objeto `athlete` de la API que alimentan
 * `deriveUnitsFromAthlete`. Son `unknown` a propósito: la API puede
 * cambiar tipos o añadir valores sin romper la derivación.
 */
export interface AthleteUnitPreferences {
  measurement_preference?: unknown
  fahrenheit?: unknown
  weight_pref_lb?: unknown
  height_units?: unknown
  wind_speed?: unknown
}

const METERS_PER_MILE = 1609.344
const KG_TO_LB_FACTOR = 2.2046226217847757
const CM_PER_INCH = 2.54
const MPH_PER_KMH = 0.621371192237334

const MISSING = '—'

function normalizeToken(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

/** Tokens que el perfil real / la API usan para el sistema imperial. */
const IMPERIAL_TOKENS = new Set([
  'imperial',
  'imperical',
  'miles',
  'mile',
  'mi',
  'feet',
  'foot',
  'ft',
  'yards',
  'yard',
  'yd',
  'inches',
  'inch',
  'in',
  'pounds',
  'pound',
  'lbs',
  'lb',
  'mph',
])

/** Tokens que el perfil real / la API usan para el sistema métrico. */
const METRIC_TOKENS = new Set([
  'meters',
  'metres',
  'meter',
  'metre',
  'metric',
  'm',
  'km',
  'kilometers',
  'kilometres',
  'kilometer',
  'kilometre',
  'cm',
  'centimeters',
  'centimetres',
  'kilograms',
  'kilogram',
  'kg',
  'celsius',
  'kmh',
  'km/h',
  'kph',
])

/**
 * Subcadenas reconocibles para variantes compuestas ('feet_inches',
 * 'km/h (ejemplo)'…), solo tras fallar la igualdad exacta de arriba.
 */
const IMPERIAL_SUBSTRINGS = [
  'imperial',
  'imperical',
  'mile',
  'feet',
  'foot',
  'inch',
  'yard',
  'pound',
  'mph',
]
const METRIC_SUBSTRINGS = [
  'metric',
  'meter',
  'metre',
  'kilogram',
  'centimet',
  'celsius',
  'km/h',
  'kmh',
  'kph',
]

/**
 * 'imperial' | 'metric' | null (sin señal) para un token suelto.
 * Cualquier valor desconocido (frases de ejemplo sin sistema reconocible,
 * enums nuevos, tipos inesperados) devuelve null y la derivación cae al
 * fallback métrico.
 */
function systemFromToken(value: unknown): 'imperial' | 'metric' | null {
  const token = normalizeToken(value)
  if (!token) return null
  if (IMPERIAL_TOKENS.has(token)) return 'imperial'
  if (METRIC_TOKENS.has(token)) return 'metric'
  if (IMPERIAL_SUBSTRINGS.some((part) => token.includes(part))) return 'imperial'
  if (METRIC_SUBSTRINGS.some((part) => token.includes(part))) return 'metric'
  return null
}

/**
 * ¿La preferencia booleana está activada? Acepta booleanos y las
 * representaciones textuales/numéricas habituales ('true', '1', 'yes'…).
 * Todo lo demás —incluido `false`, 'false' o valores desconocidos— es
 * "no activada" a efectos de la preferencia específica.
 */
function isTruthyPreference(value: unknown): boolean {
  if (value === true) return true
  if (typeof value === 'number') return value === 1
  if (typeof value === 'string') {
    const token = value.trim().toLowerCase()
    return token === 'true' || token === '1' || token === 'yes' || token === 'y'
  }
  return false
}

/** ¿Hay una señal explícita de "desactivado" (false reconocible)? */
function isExplicitlyFalsePreference(value: unknown): boolean {
  if (value === false) return true
  if (typeof value === 'number') return value === 0
  if (typeof value === 'string') {
    const token = value.trim().toLowerCase()
    return token === 'false' || token === '0' || token === 'no' || token === 'n'
  }
  return false
}

/**
 * Deriva las unidades de visualización desde las preferencias del atleta.
 *
 * Mapa de preferencias → unidades (la específica manda sobre la general):
 * - `measurement_preference`: 'meters' en el perfil real → sistema
 *   métrico; un token imperial reconocido ('imperial', 'miles', 'feet'…)
 *   → sistema imperial general. Es la señal general de la que cuelgan
 *   distancia y, en ausencia de preferencia específica, el resto.
 * - `fahrenheit` activado → temp 'F'; desactivado explícito → 'C'.
 * - `weight_pref_lb` activado → weight 'lb'; desactivado explícito → 'kg'.
 * - `height_units`: token imperial ('in', 'inches', 'ft'… → 'in') o
 *   métrico ('CM', 'm'… → 'cm').
 * - `wind_speed`: token imperial ('mph' → 'mph') o métrico ('KMH',
 *   'km/h'… → 'kmh').
 *
 * Robustez: nulo/ausente, tipos inesperados o tokens no reconocidos caen
 * a métrico (salvo la señal general imperial reconocida, que se propaga a
 * las dimensiones sin preferencia propia). Así, un atleta métrico como el
 * del perfil real ('meters', fahrenheit=false, height 'CM', wind 'KMH')
 * obtiene exactamente `METRIC_UNITS`.
 */
export function deriveUnitsFromAthlete(
  // La intersección con Record permite pasar directamente el objeto
  // `athlete` completo de la API (índice abierto) sin casts en el
  // llamante; la detección de weak types (TS2559) lo rechazaba solo.
  athlete: (AthleteUnitPreferences & Record<string, unknown>) | null | undefined,
): IntervalsUnits {
  if (athlete === null || athlete === undefined) return { ...METRIC_UNITS }

  const generalSystem = systemFromToken(athlete.measurement_preference)
  const generalImperial = generalSystem === 'imperial'

  const distance: IntervalsUnits['distance'] =
    generalSystem === 'imperial' ? 'mi' : 'm'

  const heightSystem = systemFromToken(athlete.height_units)
  const height: IntervalsUnits['height'] =
    heightSystem !== null
      ? heightSystem === 'imperial'
        ? 'in'
        : 'cm'
      : generalImperial
        ? 'in'
        : 'cm'

  const windSystem = systemFromToken(athlete.wind_speed)
  const wind: IntervalsUnits['wind'] =
    windSystem !== null
      ? windSystem === 'imperial'
        ? 'mph'
        : 'kmh'
      : generalImperial
        ? 'mph'
        : 'kmh'

  const temp: IntervalsUnits['temp'] = isTruthyPreference(athlete.fahrenheit)
    ? 'F'
    : isExplicitlyFalsePreference(athlete.fahrenheit)
      ? 'C'
      : generalImperial
        ? 'F'
        : 'C'

  const weight: IntervalsUnits['weight'] = isTruthyPreference(
    athlete.weight_pref_lb,
  )
    ? 'lb'
    : isExplicitlyFalsePreference(athlete.weight_pref_lb)
      ? 'kg'
      : generalImperial
        ? 'lb'
        : 'kg'

  return { distance, temp, weight, height, wind }
}

function toFiniteOrNull(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value)
    ? value
    : null
}

/**
 * Distancia en metros → `{ value, unit }` en km (métrico) o millas
 * (imperial), sin formatear: cada vista decide sus decimales.
 */
export function metersToKmOrMi(
  valueM: number | null | undefined,
  units: IntervalsUnits = METRIC_UNITS,
): { value: number; unit: 'km' | 'mi' } | null {
  const meters = toFiniteOrNull(valueM)
  if (meters === null) return null
  return units.distance === 'mi'
    ? { value: meters / METERS_PER_MILE, unit: 'mi' }
    : { value: meters / 1000, unit: 'km' }
}

/** kg → lb. Null si la entrada no es finita. */
export function kgToLb(kg: number | null | undefined): number | null {
  const value = toFiniteOrNull(kg)
  return value === null ? null : value * KG_TO_LB_FACTOR
}

/** Peso en kg (API) → `{ value, unit }` según la unidad de visualización. */
export function convertWeight(
  kg: number | null | undefined,
  units: IntervalsUnits = METRIC_UNITS,
): { value: number; unit: 'kg' | 'lb' } | null {
  const value = toFiniteOrNull(kg)
  if (value === null) return null
  return units.weight === 'lb'
    ? { value: value * KG_TO_LB_FACTOR, unit: 'lb' }
    : { value, unit: 'kg' }
}

/** cm → pulgadas. Null si la entrada no es finita. */
export function cmToIn(cm: number | null | undefined): number | null {
  const value = toFiniteOrNull(cm)
  return value === null ? null : value / CM_PER_INCH
}

/** Altura en cm (API) → `{ value, unit }` según la unidad de visualización. */
export function convertHeight(
  cm: number | null | undefined,
  units: IntervalsUnits = METRIC_UNITS,
): { value: number; unit: 'cm' | 'in' } | null {
  const value = toFiniteOrNull(cm)
  if (value === null) return null
  return units.height === 'in'
    ? { value: value / CM_PER_INCH, unit: 'in' }
    : { value, unit: 'cm' }
}

/** °C → °F. Null si la entrada no es finita. */
export function celsiusToFahrenheit(
  celsius: number | null | undefined,
): number | null {
  const value = toFiniteOrNull(celsius)
  return value === null ? null : (value * 9) / 5 + 32
}

/** Temperatura en °C (API) → `{ value, unit }` según la visualización. */
export function convertTemperature(
  celsius: number | null | undefined,
  units: IntervalsUnits = METRIC_UNITS,
): { value: number; unit: 'C' | 'F' } | null {
  const value = toFiniteOrNull(celsius)
  if (value === null) return null
  return units.temp === 'F'
    ? { value: (value * 9) / 5 + 32, unit: 'F' }
    : { value, unit: 'C' }
}

/** km/h → mph. Null si la entrada no es finita. */
export function kmhToMph(kmh: number | null | undefined): number | null {
  const value = toFiniteOrNull(kmh)
  return value === null ? null : value * MPH_PER_KMH
}

/** Viento en km/h (API) → `{ value, unit }` según la visualización. */
export function convertWindSpeed(
  kmh: number | null | undefined,
  units: IntervalsUnits = METRIC_UNITS,
): { value: number; unit: 'kmh' | 'mph' } | null {
  const value = toFiniteOrNull(kmh)
  if (value === null) return null
  return units.wind === 'mph'
    ? { value: value * MPH_PER_KMH, unit: 'mph' }
    : { value, unit: 'kmh' }
}

/**
 * Tipo de ritmo para formatear:
 * - 'run': ritmo de carrera/caminata por distancia (min/km ó min/mi).
 * - 'swim_secs_100m': natación, segundos por cada 100 m tal como los
 *   devuelve la API (`pace_units: 'SECS_100M'`); NO se convierte a
 *   millas/100 yardas, se deja tal cual (ver nota en Persona).
 * - 'speed_ms': el valor ya es una velocidad en m/s y se muestra tal
 *   cual ("3,33 m/s"), como hacía el fallback histórico de Persona.
 */
export type PaceKind = 'run' | 'swim_secs_100m' | 'speed_ms'

/**
 * Resuelve el `PaceKind` desde el `pace_units` por deporte de la API
 * ('MINS_KM' run, 'SECS_100M' swim, null ride…) y, en su defecto, desde
 * el tipo de deporte. Desconocido → 'run' (zona de ritmo por distancia).
 */
export function resolvePaceKind(
  paceUnits: unknown,
  sportType?: unknown,
): PaceKind {
  const paceToken =
    typeof paceUnits === 'string' ? paceUnits.trim().toUpperCase() : ''
  if (paceToken === 'SECS_100M' || paceToken.includes('100M')) {
    return 'swim_secs_100m'
  }
  if (
    paceToken === 'SPEED' ||
    paceToken === 'M/S' ||
    paceToken === 'MS' ||
    paceToken.includes('SPEED')
  ) {
    return 'speed_ms'
  }
  const sportToken =
    typeof sportType === 'string' ? sportType.trim().toLowerCase() : ''
  if (sportToken === 'swim') return 'swim_secs_100m'
  return 'run'
}

function formatNumber(value: number, maximumFractionDigits: number, locale?: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value)
}

/** Segundos totales → "m:ss" (minutos sin tope, segundos a 2 dígitos). */
function formatMinutesSeconds(totalSeconds: number): string {
  const rounded = Math.round(totalSeconds)
  const minutes = Math.floor(rounded / 60)
  const seconds = rounded % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/**
 * Velocidad en m/s (API) → ritmo formateado.
 *
 * - paceKind 'run' (default): "5:00 /km" en métrico, "8:03 /mi" en
 *   imperial (min/km ó min/mi según `units.distance`).
 * - 'swim_secs_100m': "1:50 /100m" (segundos/100 m desde la velocidad;
 *   sin conversión imperial, como queda documentado en `PaceKind`).
 * - 'speed_ms': "3,33 m/s" tal cual.
 *
 * Entrada no finita o ≤ 0 → '—'.
 */
export function formatPaceFromSpeed(
  speedMs: number | null | undefined,
  units: IntervalsUnits = METRIC_UNITS,
  paceKind: PaceKind = 'run',
  locale?: string,
): string {
  const speed = toFiniteOrNull(speedMs)
  if (speed === null || speed <= 0) return MISSING
  if (paceKind === 'speed_ms') {
    return `${formatNumber(speed, 2, locale)} m/s`
  }
  if (paceKind === 'swim_secs_100m') {
    return `${formatMinutesSeconds(100 / speed)} /100m`
  }
  const metersPerUnit = units.distance === 'mi' ? METERS_PER_MILE : 1000
  const unitLabel = units.distance === 'mi' ? '/mi' : '/km'
  return `${formatMinutesSeconds(metersPerUnit / speed)} ${unitLabel}`
}

/**
 * Ritmo en segundos por km (el formato de `threshold_pace` y de las
 * `pace_zones` de carrera de la API) → ritmo formateado según `units`.
 * En métrico reproduce exactamente el formato histórico ("5:00 /km");
 * en imperial convierte a segundos por milla ("8:03 /mi").
 *
 * Para 'swim_secs_100m' la entrada se interpreta como segundos/km y se
 * divide entre 10 (segundos/100 m). Ojo: Persona NO usa esta vía para
 * natación, porque allí el valor de la API ya viene en segundos/100 m.
 * Entrada no finita o ≤ 0 → '—'.
 */
export function formatPaceFromSecondsPerKm(
  secondsPerKm: number | null | undefined,
  units: IntervalsUnits = METRIC_UNITS,
  paceKind: PaceKind = 'run',
  locale?: string,
): string {
  const value = toFiniteOrNull(secondsPerKm)
  if (value === null || value <= 0) return MISSING
  if (paceKind === 'swim_secs_100m') {
    return `${formatMinutesSeconds(value / 10)} /100m`
  }
  return formatPaceFromSpeed(1000 / value, units, paceKind, locale)
}
