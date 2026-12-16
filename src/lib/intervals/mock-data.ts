import type {
  IntervalsAthlete,
  IntervalsActivity,
  IntervalsExtras,
  IntervalsFieldRow,
  IntervalsPlannedEvent,
  IntervalsSportSettings,
  IntervalsWellnessDay,
  IntervalsZone,
} from './types'

/**
 * Datos de ejemplo ficticios y deterministas para la Fase 1.
 *
 * Semilla fija y fecha de referencia fija (2026-12-16): sin `Math.random`
 * en render ni fechas relativas a hoy. Ningún valor procede de datos reales
 * ni contiene secretos; las claves sensibles se representan como ausentes.
 */

const REFERENCE_YEAR = 2026
const REFERENCE_MONTH_INDEX = 11
const REFERENCE_DAY = 16

function mulberry32(seed: number): () => number {
  let state = seed
  return () => {
    state += 0x6d2b79f5
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const random = mulberry32(20261216)

function randBetween(min: number, max: number): number {
  return min + random() * (max - min)
}

function randInt(min: number, max: number): number {
  return Math.floor(randBetween(min, max + 1))
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function referenceDatePlus(daysOffset: number): string {
  const date = new Date(Date.UTC(REFERENCE_YEAR, REFERENCE_MONTH_INDEX, REFERENCE_DAY))
  date.setUTCDate(date.getUTCDate() + daysOffset)
  return date.toISOString().slice(0, 10)
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function powerZonesFor(ftp: number): IntervalsZone[] {
  const bounds = [0, 0.55, 0.75, 0.9, 1.05, 1.2].map((fraction) =>
    Math.round(ftp * fraction),
  )
  return bounds.slice(0, 5).map((min, index) => {
    const max = bounds[index + 1] !== undefined ? bounds[index + 1] - 1 : null
    return { min, max, value: max ?? Math.round(ftp * 1.5) }
  })
}

function hrZonesFor(maxHr: number): IntervalsZone[] {
  const bounds = [0.5, 0.63, 0.7, 0.8, 0.9, 1].map((fraction) =>
    Math.round(maxHr * fraction),
  )
  return bounds.slice(0, 5).map((min, index) => {
    const max = bounds[index + 1] !== undefined ? bounds[index + 1] - 1 : null
    return { min, max, value: max ?? maxHr }
  })
}

function paceZonesFor(thresholdPace: number): IntervalsZone[] {
  const bounds = [0.85, 0.95, 1, 1.05, 1.15, 1.3].map((fraction) =>
    Math.round(thresholdPace * fraction),
  )
  return bounds.slice(0, 5).map((min, index) => {
    const max = bounds[index + 1] !== undefined ? bounds[index + 1] - 1 : null
    return { min, max, value: max ?? Math.round(thresholdPace * 1.3) }
  })
}

const HR_ZONE_NAMES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5']
const POWER_ZONE_NAMES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5+']
const PACE_ZONE_NAMES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5']

const mockSportSettings: IntervalsSportSettings[] = [
  {
    id: 'mock-sport-ride',
    type: 'Ride',
    types: ['Ride'],
    ftp: 235,
    indoor_ftp: 232,
    lthr: 168,
    max_hr: 186,
    threshold_pace: null,
    w_prime: 18000,
    power_zones: powerZonesFor(235),
    hr_zones: hrZonesFor(186),
    pace_zones: null,
    power_zone_names: POWER_ZONE_NAMES,
    hr_zone_names: HR_ZONE_NAMES,
    pace_zone_names: null,
  },
  {
    id: 'mock-sport-run',
    type: 'Run',
    types: ['Run'],
    ftp: null,
    indoor_ftp: null,
    lthr: 172,
    max_hr: 188,
    threshold_pace: 275,
    w_prime: null,
    power_zones: null,
    hr_zones: hrZonesFor(188),
    pace_zones: paceZonesFor(275),
    power_zone_names: null,
    hr_zone_names: HR_ZONE_NAMES,
    pace_zone_names: PACE_ZONE_NAMES,
  },
  {
    id: 'mock-sport-virtual-ride',
    type: 'VirtualRide',
    types: ['VirtualRide'],
    ftp: 238,
    indoor_ftp: 238,
    lthr: 169,
    max_hr: 186,
    threshold_pace: null,
    w_prime: 18500,
    power_zones: powerZonesFor(238),
    hr_zones: hrZonesFor(186),
    pace_zones: null,
    power_zone_names: POWER_ZONE_NAMES,
    hr_zone_names: HR_ZONE_NAMES,
    pace_zone_names: null,
  },
  {
    id: 'mock-sport-swim',
    type: 'Swim',
    types: ['Swim'],
    ftp: null,
    indoor_ftp: null,
    lthr: 158,
    max_hr: 176,
    threshold_pace: 110,
    w_prime: null,
    power_zones: null,
    hr_zones: hrZonesFor(176),
    pace_zones: paceZonesFor(110),
    power_zone_names: null,
    hr_zone_names: HR_ZONE_NAMES,
    pace_zone_names: PACE_ZONE_NAMES,
  },
]

export const MOCK_ATHLETE: IntervalsAthlete = {
  id: 'mock-athlete-1',
  name: 'Alex Ejemplo',
  firstname: 'Alex',
  lastname: 'Ejemplo',
  country: 'ES',
  city: 'Valencia',
  state: 'Comunitat Valenciana',
  sex: 'M',
  weight: 72.5,
  height: 178,
  icu_date_of_birth: '1992-04-18',
  profile_medium: null,
  bio: 'Deportista de ejemplo para el prototipo de Intervals.icu.',
  timezone: 'Europe/Madrid',
  currency: 'EUR',
  sportSettings: mockSportSettings,
  bikes: [
    { id: 'mock-bike-1', name: 'Bici Ejemplo Carretera', distance: 842000, primary: true },
    { id: 'mock-bike-2', name: 'Bici Ejemplo Gravel', distance: 315000, primary: false },
    { id: 'mock-bike-3', name: 'Bici Ejemplo Indoor', distance: 126000, primary: false },
  ],
  shoes: [
    { id: 'mock-shoe-1', name: 'Zapatillas Ejemplo Rodaje', distance: 640000, primary: true },
    { id: 'mock-shoe-2', name: 'Zapatillas Ejemplo Series', distance: 210000, primary: false },
  ],
}

const SLEEP_QUALITIES = ['good', 'good', 'good', 'very_good', 'fair', 'poor'] as const
const MOODS = ['good', 'great', 'neutral', 'tired'] as const
const STRESS_VALUES = ['low', 'moderate', 'high'] as const
const COMMENTS: Array<string | null> = [
  null,
  null,
  null,
  'Día tranquilo de ejemplo',
  'Buen descanso tras la tirada larga',
  'Molestias leves de ejemplo',
  'Semana de carga moderada',
]

function buildWellnessDays(): IntervalsWellnessDay[] {
  const days: IntervalsWellnessDay[] = []
  for (let index = 0; index < 90; index += 1) {
    const date = referenceDatePlus(index - 89)
    const ctl = clamp(roundTo(58 + index * 0.18 + randBetween(-2, 2), 1), 52, 80)
    const atl = clamp(roundTo(ctl + randBetween(-8, 10), 1), 40, 95)
    const restingHR = clamp(randInt(47, 58) - Math.floor(index / 30), 45, 58)
    const sleepScore = randInt(62, 97)
    days.push({
      id: date,
      restingHR,
      hrv: randInt(52, 98),
      hrvSDNN: randInt(58, 112),
      sleepScore,
      sleepSecs: Math.round(randInt(22800, 31800) / 60) * 60,
      sleepQuality: pick(SLEEP_QUALITIES),
      readiness: clamp(Math.round((sleepScore + randInt(50, 90)) / 2), 45, 99),
      motivation: randInt(4, 10),
      fatigue: randInt(1, 9),
      soreness: randInt(0, 6),
      mood: pick(MOODS),
      steps: randInt(4200, 15500),
      weight: roundTo(72.8 + randBetween(-0.9, 0.9), 1),
      tempWeight: null,
      spO2: randInt(96, 99),
      respiration: roundTo(randBetween(12, 18), 1),
      avgSleepingHR: Math.max(40, restingHR - randInt(1, 5)),
      atl,
      ctl,
      rampRate: roundTo(randBetween(-0.8, 1.2), 2),
      strainScore: randInt(6, 18),
      vo2max: roundTo(randBetween(42, 48), 1),
      bloodGlucose: index % 9 === 0 ? null : randInt(82, 108),
      systolic: randInt(108, 124),
      diastolic: randInt(66, 80),
      baevskySI: roundTo(randBetween(40, 120), 2),
      stress: pick(STRESS_VALUES),
      injury: null,
      comments: pick(COMMENTS),
      updated: `${date}T08:15:00.000Z`,
      abdomen: null,
      atlLoad: roundTo(atl * randBetween(6, 9), 1),
      ctlLoad: roundTo(ctl * randBetween(6, 9), 1),
      bodyFat: roundTo(randBetween(13, 17.5), 1),
      carbohydrates: randInt(180, 320),
      fatTotal: randInt(55, 95),
      floorsClimbed: randInt(0, 18),
      hydration: pick(['good', 'good', 'fair'] as const),
      hydrationVolume: randInt(1400, 2900),
      kcalConsumed: randInt(1800, 2600),
      lactate: null,
      locked: false,
      menstrualPhase: null,
      menstrualPhasePredicted: null,
      protein: randInt(90, 160),
      sportInfo: [],
      tempRestingHR: false,
    })
  }
  return days
}

export const MOCK_WELLNESS_DAYS: IntervalsWellnessDay[] = buildWellnessDays()

const ACTIVITY_TYPE_PATTERN = [
  'Ride',
  'Run',
  'VirtualRide',
  'Swim',
  'Ride',
  'VirtualRun',
  'Walk',
  'Ride',
  'Run',
  'Hike',
  'WeightTraining',
  'VirtualRide',
] as const

const ACTIVITY_NAMES: Record<string, readonly string[]> = {
  Ride: [
    'Rodaje suave por la huerta',
    'Salida larga de fin de semana',
    'Intervalos en puerto Ejemplo',
    'Ruta gravel con amigos',
  ],
  VirtualRide: [
    'Rodillo - vuelta rápida de ejemplo',
    'Rodillo - intervalos 4x8',
    'Sesión indoor moderada',
  ],
  Run: [
    'Rodaje mañanero',
    'Series en pista Ejemplo',
    'Carrera continua progresiva',
    'Tirada larga de ejemplo',
  ],
  VirtualRun: ['Cinta - rodaje suave', 'Intervalos en cinta'],
  Swim: ['Natación continua', 'Técnica y series cortas'],
  Walk: ['Paseo activo', 'Caminata con desnivel suave'],
  Hike: ['Ruta de senderismo Ejemplo', 'Subida al mirador Ejemplo'],
  WeightTraining: ['Fuerza tren superior', 'Sentadilla y peso muerto', 'Movilidad y core'],
}

const INTERVAL_SUMMARIES = [
  '4 x 8 min @ umbral',
  '5 x 4 min @ ritmo de carrera',
  '3 x 12 min @ zona 3',
  '2 x 20 min @ esfuerzo controlado',
] as const

function zoneTimesFor(totalSecs: number): Array<number | null> {
  const weights = Array.from({ length: 5 }, () => randBetween(0.4, 1.6))
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0)
  const values = weights.map((weight) => Math.round((weight / weightSum) * totalSecs))
  const adjustment = totalSecs - values.reduce((sum, value) => sum + value, 0)
  values[values.length - 1] += adjustment
  return values
}

function buildActivities(): IntervalsActivity[] {
  const activities: IntervalsActivity[] = []
  let daysAgo = 1
  for (let index = 0; index < 120; index += 1) {
    if (index > 0) daysAgo += randInt(0, 2)
    const type = ACTIVITY_TYPE_PATTERN[index % ACTIVITY_TYPE_PATTERN.length]
    const date = referenceDatePlus(-daysAgo)
    const hour = randInt(6, 19)
    const minute = randInt(0, 55)
    const movingTime =
      type === 'WeightTraining'
        ? randInt(2700, 4500)
        : type === 'Swim'
          ? randInt(1800, 3600)
          : type === 'Walk'
            ? randInt(2400, 5400)
            : type === 'Hike'
              ? randInt(5400, 10800)
              : type === 'Ride' || type === 'VirtualRide'
                ? randInt(2700, 12600)
                : randInt(1800, 6600)
    const isRide = type === 'Ride' || type === 'VirtualRide'
    const isRun = type === 'Run' || type === 'VirtualRun'
    const distance =
      type === 'WeightTraining'
        ? null
        : isRide
          ? randInt(25000, 98000)
          : isRun
            ? randInt(6000, 22000)
            : type === 'Swim'
              ? randInt(1000, 3000)
              : type === 'Walk'
                ? randInt(4000, 10000)
                : randInt(8000, 18000)
    const averageSpeed =
      type === 'WeightTraining'
        ? null
        : roundTo(
            distance !== null && movingTime > 0 ? distance / movingTime : randBetween(1, 9),
            2,
          )
    const averageHr =
      type === 'WeightTraining'
        ? randInt(92, 122)
        : type === 'Swim'
          ? randInt(118, 142)
          : type === 'Walk' || type === 'Hike'
            ? randInt(102, 138)
            : isRide
              ? randInt(128, 158)
              : randInt(142, 170)
    const averageWatts = isRide ? randInt(118, 215) : null
    const weightedWatts =
      averageWatts !== null ? Math.round(averageWatts * randBetween(1.02, 1.1)) : null
    const intensity = roundTo(clamp((movingTime / 3600) * (averageHr / 165), 0.45, 1.1), 2)
    const hrZones = zoneTimesFor(movingTime)
    const gearName = isRide
      ? pick(['Bici Ejemplo Carretera', 'Bici Ejemplo Gravel', 'Bici Ejemplo Indoor'])
      : isRun
        ? pick(['Zapatillas Ejemplo Rodaje', 'Zapatillas Ejemplo Series'])
        : null
    activities.push({
      id: `mock-activity-${index + 1}`,
      name: pick(ACTIVITY_NAMES[type]),
      type,
      sub_type: index % 7 === 0 ? 'intervalos' : null,
      start_date_local: `${date}T${pad2(hour)}:${pad2(minute)}:00`,
      start_date: `${date}T${pad2(hour)}:${pad2(minute)}:00Z`,
      moving_time: movingTime,
      elapsed_time: movingTime + randInt(0, Math.round(movingTime * 0.08)),
      distance,
      average_speed: averageSpeed,
      average_heartrate: averageHr,
      max_heartrate: averageHr + randInt(12, 34),
      average_watts: averageWatts,
      icu_average_watts: averageWatts,
      icu_weighted_avg_watts: weightedWatts,
      icu_ftp: isRide ? (type === 'VirtualRide' ? 238 : 235) : null,
      icu_intensity: intensity,
      icu_training_load: roundTo((movingTime / 60) * intensity, 1),
      icu_ctl: roundTo(clamp(64 - daysAgo * 0.04 + randBetween(-3, 3), 46, 80), 1),
      icu_atl: roundTo(clamp(64 - daysAgo * 0.04 + randBetween(-8, 10), 40, 95), 1),
      icu_variability_index:
        weightedWatts !== null && averageWatts !== null
          ? roundTo(weightedWatts / averageWatts, 2)
          : isRun
            ? roundTo(randBetween(1.01, 1.08), 2)
            : null,
      icu_efficiency_factor:
        weightedWatts !== null ? roundTo(weightedWatts / averageHr, 2) : null,
      calories: Math.round((movingTime / 60) * randBetween(8, 14)),
      description: index % 5 === 0 ? 'Sesión de ejemplo para el prototipo.' : null,
      icu_hr_zones: hrZones,
      icu_power_zones: isRide ? zoneTimesFor(movingTime) : null,
      pace_zone_times: !isRide && type !== 'WeightTraining' ? zoneTimesFor(movingTime) : null,
      icu_zone_times: hrZones,
      interval_summary: isRide || isRun ? pick(INTERVAL_SUMMARIES) : null,
      gear: gearName !== null ? { name: gearName } : null,
      locale_zone_times: null,
    })
  }
  return activities
}

export const MOCK_ACTIVITIES: IntervalsActivity[] = buildActivities()

const PLANNED_NAMES: Record<string, readonly string[]> = {
  Ride: ['Intervalos de umbral en bici', 'Rodaje largo con puertos Ejemplo'],
  VirtualRide: ['Rodillo - intervalos suaves'],
  Run: ['Series cortas en pista Ejemplo', 'Rodaje progresivo'],
  VirtualRun: ['Cinta - rodaje controlado'],
  Swim: ['Series de técnica y ritmo'],
  Walk: ['Paseo activo de recuperación'],
}

function buildPlannedEvents(): IntervalsPlannedEvent[] {
  const events: IntervalsPlannedEvent[] = []
  for (let index = 1; index <= 14; index += 1) {
    const isRace = index === 6 || index === 13
    const type = isRace
      ? index === 6
        ? 'Run'
        : 'Ride'
      : ACTIVITY_TYPE_PATTERN[index % ACTIVITY_TYPE_PATTERN.length]
    const date = referenceDatePlus(index)
    const hour = type === 'Run' ? randInt(7, 9) : randInt(8, 18)
    events.push({
      id: `mock-planned-${index}`,
      start_date_local: `${date}T${pad2(hour)}:00:00`,
      category: isRace ? (index === 6 ? 'RACE_B' : 'RACE_C') : 'WORKOUT',
      type,
      name: isRace
        ? index === 6
          ? 'Carrera popular Ejemplo 10K'
          : 'Gran Fondo Ejemplo'
        : pick(PLANNED_NAMES[type] ?? ['Entrenamiento planificado de ejemplo']),
      description: isRace
        ? 'Evento de ejemplo en la planificación semanal.'
        : 'Sesión planificada de ejemplo para el prototipo.',
      workout_doc: isRace
        ? null
        : { sport: type, durationSecs: randInt(2400, 5400), note: 'Ejemplo' },
    })
  }
  return events
}

export const MOCK_PLANNED_EVENTS: IntervalsPlannedEvent[] = buildPlannedEvents()

export const MOCK_EXTRAS: IntervalsExtras = {
  records: [
    { label: 'FTP potencia', value: '235 W', detail: 'Bici exterior - ejemplo', sport: 'Ride' },
    { label: 'FTP indoor', value: '238 W', detail: 'Rodillo - ejemplo', sport: 'VirtualRide' },
    { label: '5 km carrera', value: '24:10', detail: 'Ritmo 4:50/km - ejemplo', sport: 'Run' },
    { label: '10 km carrera', value: '49:35', detail: 'Ritmo 4:58/km - ejemplo', sport: 'Run' },
    { label: 'Media maratón', value: '1:48:20', detail: 'Carrera larga - ejemplo', sport: 'Run' },
    { label: '100 km bici', value: '3:12:40', detail: 'Salida larga - ejemplo', sport: 'Ride' },
    { label: '2000 m natación', value: '38:15', detail: 'Piscina - ejemplo', sport: 'Swim' },
    { label: 'FC máx. registrada', value: '188 lpm', detail: 'Carrera - ejemplo', sport: 'Run' },
    { label: 'LTHR bici', value: '168 lpm', detail: 'Umbral - ejemplo', sport: 'Ride' },
    { label: 'Umbral de ritmo', value: '4:35 /km', detail: 'Carrera - ejemplo', sport: 'Run' },
  ],
  gear: [...(MOCK_ATHLETE.bikes ?? []), ...(MOCK_ATHLETE.shoes ?? [])],
  routes: [
    { id: 'mock-route-1', name: 'Ruta Ejemplo - Sierra Clara', distance: 68200, elevation_gain: 1240 },
    { id: 'mock-route-2', name: 'Ruta Ejemplo - Vuelta al embalse', distance: 41800, elevation_gain: 620 },
    { id: 'mock-route-3', name: 'Ruta Ejemplo - Huerta y marjal', distance: 28500, elevation_gain: 210 },
    { id: 'mock-route-4', name: 'Ruta Ejemplo - Subida al mirador', distance: 16400, elevation_gain: 480 },
    { id: 'mock-route-5', name: 'Ruta Ejemplo - Carril bici norte', distance: 22000, elevation_gain: 120 },
    { id: 'mock-route-6', name: 'Ruta Ejemplo - Gravel suave', distance: 51400, elevation_gain: 760 },
    { id: 'mock-route-7', name: 'Ruta Ejemplo - Puerto Ejemplo', distance: 38900, elevation_gain: 910 },
    { id: 'mock-route-8', name: 'Ruta Ejemplo - Recorrido urbano', distance: 12100, elevation_gain: 85 },
  ],
}

const ATHLETE_FIELD_VALUES: Record<string, string> = {
  id: 'mock-athlete-1',
  name: 'Alex Ejemplo',
  firstname: 'Alex',
  lastname: 'Ejemplo',
  country: 'ES',
  countries: '[] (ejemplo)',
  city: 'Valencia',
  state: 'Comunitat Valenciana',
  sex: 'M',
  height: '178',
  weight: '72.5',
  icu_weight: '72.5',
  icu_date_of_birth: '1992-04-18',
  profile_medium: '— (sin foto en el ejemplo)',
  bio: 'Deportista de ejemplo para el prototipo de Intervals.icu.',
  icu_notes: 'Notas de ejemplo para el prototipo',
  icu_tags: '[] (ejemplo)',
  timezone: 'Europe/Madrid',
  website: '—',
  email: 'alex.ejemplo@ejemplo.test',
  has_password: 'true',
  beta_user: 'false',
  icu_activated: '2024-05-12 (ejemplo)',
  icu_admin: 'false',
  icu_api_key: '— (sin clave en el ejemplo)',
  icu_coach: 'false',
  icu_email_disabled: 'false',
  icu_email_verified: 'true',
  icu_friend_invite_token: '— (sin token en el ejemplo)',
  follower_api_access: '— (sin acceso en el ejemplo)',
  icu_permission: 'PUBLIC (ejemplo)',
  icu_queue_pos: '—',
  icu_last_seen: '2026-12-16 (ejemplo)',
  plan: 'free (ejemplo)',
  plan_expires: '—',
  trial_end_date: '—',
  sponsored_by_chat_id: '—',
  scope: '— (sin alcance en el ejemplo)',
  visibility: 'PUBLIC (ejemplo)',
  status: 'active (ejemplo)',
  status_updated: '2026-12-01 (ejemplo)',
  currency: 'EUR',
  date_format: 'dd/MM/yyyy (ejemplo)',
  time_format: '24 h (ejemplo)',
  locale: 'es-ES',
  languages: '[es] (ejemplo)',
  fahrenheit: 'false',
  measurement_preference: 'metric (ejemplo)',
  height_units: 'cm (ejemplo)',
  weight_pref_lb: 'false',
  rain: 'mm (ejemplo)',
  wind_speed: 'km/h (ejemplo)',
  icu_form_as_percent: 'true',
  icu_mmp_days: '90',
  icu_weight_sync: 'manual (ejemplo)',
  open_step_duration: '1800',
  activity_rpe_prompt: 'true',
  coach_ticks: '[] (ejemplo)',
  icu_effort_secs: '[300, 600, 1200] (ejemplo)',
  icu_resting_hr: '52',
  icu_menstrual_cycle_perm: '—',
  icu_track_menstrual_cycle: 'false',
  icu_type_settings: '4 deportes (ejemplo)',
  icu_wellness_keys: '[] (ejemplo)',
  icu_wellness_prompt: 'true',
  private_wellness_keys: '[] (ejemplo)',
  sportSettings: '4 deportes (ejemplo)',
  training_availability: '—',
  training_plan_id: '—',
  training_plan_start_date: '2027-01-05 (ejemplo)',
  wellness_last_prompt_date: '2026-12-15 (ejemplo)',
  bikes: '3 bicis (ejemplo)',
  shoes: '2 pares (ejemplo)',
  custom_items: '[] (ejemplo)',
  email_notifications: '[] (ejemplo)',
  push_notifications: '[] (ejemplo)',
  notification_athlete_tags_enabled: 'false',
  has_push_subscriptions: 'false',
  include_descr_in_plan_for_week: 'true',
  icu_send_newsletter: 'false',
  icu_send_gear_alerts: 'true',
  add_weather_to_strava_descr: '—',
  coros_last_upload: '—',
  garmin_pace_range: '30 (ejemplo)',
  garmin_power_target: '115 % (ejemplo)',
  garmin_sync_activity_types: '[] (ejemplo)',
  garmin_sync_after: '2020-01-01 (ejemplo)',
  google_wellness_keys: '[] (ejemplo)',
  icu_garmin_health: 'false',
  icu_garmin_hr_range: '30 (ejemplo)',
  icu_garmin_last_upload: '—',
  icu_garmin_outdoor_power_range: '50 (ejemplo)',
  icu_garmin_training: 'false',
  icu_garmin_upload_filters: '[] (ejemplo)',
  icu_garmin_wellness_keys: '[] (ejemplo)',
  ignore_strava_gear: 'false',
  oura_wellness_keys: '[] (ejemplo)',
  polar_sync_activity_types: '[] (ejemplo)',
  polar_wellness_keys: '[] (ejemplo)',
  strava_allowed: '—',
  strava_authorized: 'false',
  strava_id: '— (sin ID en el ejemplo)',
  strava_sync_activities: 'false',
  strava_sync_activity_types: '[] (ejemplo)',
  strava_sync_other_activities: 'false',
  suunto_hr_range: '30 (ejemplo)',
  suunto_last_upload: '—',
  suunto_outdoor_power_range: '50 (ejemplo)',
  suunto_pace_range: '30 (ejemplo)',
  suunto_sync_activity_types: '[] (ejemplo)',
  suunto_upload_filters: '[] (ejemplo)',
  update_strava_name: 'false',
  whoop_wellness_keys: '[] (ejemplo)',
}

function stableBooleanForKey(key: string): string {
  let hash = 0
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) | 0
  }
  return (hash & 1) === 0 ? 'true' : 'false'
}

function fictionalValueForField(key: string): string {
  const override = ATHLETE_FIELD_VALUES[key]
  if (override !== undefined) return override
  if (key.includes('scope') || key.endsWith('_user_id')) {
    return '— (sin configurar en el ejemplo)'
  }
  if (key.includes('_send_') || key.includes('sync_') || key.includes('download_') || key.includes('upload_')) {
    return stableBooleanForKey(key)
  }
  if (key.endsWith('_date') || key.includes('_range')) return '30 (ejemplo)'
  return 'Valor de ejemplo'
}

const ATHLETE_FIELD_GROUPS: Record<string, readonly string[]> = {
  Perfil: [
    'id',
    'name',
    'firstname',
    'lastname',
    'country',
    'countries',
    'city',
    'state',
    'sex',
    'height',
    'weight',
    'icu_weight',
    'icu_date_of_birth',
    'profile_medium',
    'bio',
    'icu_notes',
    'icu_tags',
    'timezone',
    'website',
  ],
  'Cuenta y acceso': [
    'email',
    'has_password',
    'beta_user',
    'icu_activated',
    'icu_admin',
    'icu_api_key',
    'icu_coach',
    'icu_email_disabled',
    'icu_email_verified',
    'icu_friend_invite_token',
    'follower_api_access',
    'icu_permission',
    'icu_queue_pos',
    'icu_last_seen',
    'plan',
    'plan_expires',
    'trial_end_date',
    'sponsored_by_chat_id',
    'scope',
    'visibility',
    'status',
    'status_updated',
  ],
  'Ajustes y unidades': [
    'currency',
    'date_format',
    'time_format',
    'locale',
    'languages',
    'fahrenheit',
    'measurement_preference',
    'height_units',
    'weight_pref_lb',
    'rain',
    'wind_speed',
    'icu_form_as_percent',
    'icu_mmp_days',
    'icu_weight_sync',
    'open_step_duration',
  ],
  'Entrenamiento y bienestar': [
    'activity_rpe_prompt',
    'coach_ticks',
    'icu_effort_secs',
    'icu_resting_hr',
    'icu_menstrual_cycle_perm',
    'icu_track_menstrual_cycle',
    'icu_type_settings',
    'icu_wellness_keys',
    'icu_wellness_prompt',
    'private_wellness_keys',
    'sportSettings',
    'training_availability',
    'training_plan_id',
    'training_plan_start_date',
    'wellness_last_prompt_date',
  ],
  Equipamiento: ['bikes', 'shoes', 'custom_items'],
  Notificaciones: [
    'email_notifications',
    'push_notifications',
    'notification_athlete_tags_enabled',
    'has_push_subscriptions',
    'include_descr_in_plan_for_week',
    'icu_send_achievements',
    'icu_send_activity_chat',
    'icu_send_activity_msg',
    'icu_send_coach_me_req',
    'icu_send_coach_tick',
    'icu_send_coached_activity_chat',
    'icu_send_coached_new_activity',
    'icu_send_follow_req',
    'icu_send_followed_activity_chat',
    'icu_send_followed_new_activity',
    'icu_send_gear_alerts',
    'icu_send_group_chat',
    'icu_send_group_msg',
    'icu_send_newsletter',
    'icu_send_plan_for_week',
    'icu_send_private_chat',
    'icu_send_private_msg',
  ],
  Integraciones: [
    'add_weather_to_strava_descr',
    'concept2_sync_activities',
    'concept2_user_id',
    'coros_download_wellness',
    'coros_last_upload',
    'coros_sync_activities',
    'coros_upload_workouts',
    'coros_user_id',
    'dropbox_scope',
    'garmin_pace_range',
    'garmin_power_target',
    'garmin_sync_activity_types',
    'garmin_sync_after',
    'google_scope',
    'google_wellness_keys',
    'hevy_user_id',
    'huawei_download_wellness',
    'huawei_sync_activities',
    'huawei_upload_workouts',
    'huawei_user_id',
    'icu_garmin_download_wellness',
    'icu_garmin_health',
    'icu_garmin_hr_range',
    'icu_garmin_last_upload',
    'icu_garmin_outdoor_power_range',
    'icu_garmin_sync_activities',
    'icu_garmin_training',
    'icu_garmin_upload_filters',
    'icu_garmin_upload_workouts',
    'icu_garmin_wellness_keys',
    'ignore_strava_gear',
    'oura_scope',
    'oura_wellness_keys',
    'polar_download_wellness',
    'polar_scope',
    'polar_sync_activities',
    'polar_sync_activity_types',
    'polar_wellness_keys',
    'strava_allowed',
    'strava_authorized',
    'strava_id',
    'strava_sync_activities',
    'strava_sync_activity_types',
    'strava_sync_other_activities',
    'suunto_download_wellness',
    'suunto_hr_range',
    'suunto_last_upload',
    'suunto_outdoor_power_range',
    'suunto_pace_range',
    'suunto_scope',
    'suunto_sync_activities',
    'suunto_sync_activity_types',
    'suunto_upload_filters',
    'suunto_upload_workouts',
    'suunto_user_id',
    'update_strava_name',
    'wahoo_sync_activities',
    'wahoo_upload_workouts',
    'wahoo_user_id',
    'whoop_scope',
    'whoop_wellness_keys',
    'zepp_download_wellness',
    'zepp_sync_activities',
    'zepp_upload_workouts',
    'zepp_user_id',
    'zwift_sync_activities',
    'zwift_upload_workouts',
    'zwift_user_id',
  ],
}

export const MOCK_ALL_ATHLETE_FIELDS: IntervalsFieldRow[] = Object.entries(
  ATHLETE_FIELD_GROUPS,
).flatMap(([group, keys]) =>
  keys.map((key) => ({ key, group, value: fictionalValueForField(key) })),
)
