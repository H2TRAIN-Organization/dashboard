/**
 * Contratos de presentación de Intervals.icu para la Fase 1.
 *
 * Los nombres de campo conservan los de la API (snake_case cuando la API los
 * usa así) para que la Fase 2 sea un mapeo directo. Solo describen la forma
 * de los datos de ejemplo: no implican llamadas reales ni almacenamiento.
 */

export interface IntervalsZone {
  min?: number | null
  max?: number | null
  value?: number | null
}

export interface IntervalsSportSettings {
  id?: string
  type?: string
  types?: string[]
  ftp?: number | null
  indoor_ftp?: number | null
  lthr?: number | null
  max_hr?: number | null
  threshold_pace?: number | null
  w_prime?: number | null
  power_zones?: IntervalsZone[] | null
  hr_zones?: IntervalsZone[] | null
  pace_zones?: IntervalsZone[] | null
  power_zone_names?: string[] | null
  hr_zone_names?: string[] | null
  pace_zone_names?: string[] | null
}

export interface IntervalsGearItem {
  id?: string | null
  name?: string | null
  distance?: number | null
  primary?: boolean | null
}

export interface IntervalsAthlete {
  id: string
  name?: string | null
  firstname?: string | null
  lastname?: string | null
  country?: string | null
  city?: string | null
  state?: string | null
  sex?: string | null
  weight?: number | null
  height?: number | null
  icu_date_of_birth?: string | null
  profile_medium?: string | null
  bio?: string | null
  timezone?: string | null
  currency?: string | null
  sportSettings?: IntervalsSportSettings[] | null
  bikes?: IntervalsGearItem[] | null
  shoes?: IntervalsGearItem[] | null
  [key: string]: unknown
}

export interface IntervalsWellnessDay {
  id: string
  restingHR?: number | null
  hrv?: number | null
  hrvSDNN?: number | null
  sleepScore?: number | null
  sleepSecs?: number | null
  sleepQuality?: string | null
  readiness?: number | null
  motivation?: number | null
  fatigue?: number | null
  soreness?: number | null
  mood?: string | null
  steps?: number | null
  weight?: number | null
  tempWeight?: number | null
  spO2?: number | null
  respiration?: number | null
  avgSleepingHR?: number | null
  atl?: number | null
  ctl?: number | null
  rampRate?: number | null
  strainScore?: number | null
  vo2max?: number | null
  bloodGlucose?: number | null
  systolic?: number | null
  diastolic?: number | null
  baevskySI?: number | null
  stress?: string | null
  injury?: string | null
  comments?: string | null
  updated?: string | null
  abdomen?: string | null
  atlLoad?: number | null
  ctlLoad?: number | null
  bodyFat?: number | null
  carbohydrates?: number | null
  fatTotal?: number | null
  floorsClimbed?: number | null
  hydration?: string | null
  hydrationVolume?: number | null
  kcalConsumed?: number | null
  lactate?: number | null
  locked?: boolean | null
  menstrualPhase?: string | null
  menstrualPhasePredicted?: string | null
  protein?: number | null
  sportInfo?: unknown
  tempRestingHR?: boolean | null
}

export interface IntervalsActivity {
  id: string
  name?: string | null
  type?: string | null
  sub_type?: string | null
  start_date_local?: string | null
  start_date?: string | null
  moving_time?: number | null
  elapsed_time?: number | null
  distance?: number | null
  average_speed?: number | null
  average_heartrate?: number | null
  max_heartrate?: number | null
  average_watts?: number | null
  icu_average_watts?: number | null
  icu_weighted_avg_watts?: number | null
  icu_ftp?: number | null
  icu_intensity?: number | null
  icu_training_load?: number | null
  icu_ctl?: number | null
  icu_atl?: number | null
  icu_variability_index?: number | null
  icu_efficiency_factor?: number | null
  calories?: number | null
  description?: string | null
  icu_hr_zones?: Array<number | null> | null
  icu_power_zones?: Array<number | null> | null
  pace_zone_times?: Array<number | null> | null
  icu_zone_times?: Array<number | null> | null
  interval_summary?: string | null
  gear?: { name?: string | null } | null
  locale_zone_times?: unknown
  [key: string]: unknown
}

export interface IntervalsPlannedEvent {
  id: string
  start_date_local?: string | null
  category?: string | null
  type?: string | null
  name?: string | null
  description?: string | null
  workout_doc?: unknown
}

export interface IntervalsRecord {
  label: string
  value: string
  detail?: string | null
  sport?: string | null
}

export interface IntervalsRoute {
  id: string
  name: string
  distance?: number | null
  elevation_gain?: number | null
}

export interface IntervalsExtras {
  records: IntervalsRecord[]
  gear: IntervalsGearItem[]
  routes: IntervalsRoute[]
}

/** Fila del explorador "todos los campos" de Persona. */
export interface IntervalsFieldRow {
  key: string
  group: string
  value: string
}

/**
 * Textos de las vistas de Intervals. Cada componente acepta
 * `labels?: Partial<IntervalsLabels>` y aporta sus defaults en español.
 */
export interface IntervalsLabels {
  thirdParty: string
  connected: string
  notConnected: string
  available: string
  connect: string
  disconnect: string
  open: string
  close: string
  cancel: string
  kubiosAdminHint: string
  contactAdmin: string
  athleteId: string
  apiKey: string
  apiKeyHelp: string
  connecting: string
  connectError: string
  connectSuccess: string
  profileConnected: string
  profileNotConnected: string
  dayByDay: string
  trainings: string
  planning: string
  extras: string
  persona: string
  allFields: string
  searchFields: string
  searchTrainings: string
  previous: string
  next: string
  first: string
  last: string
  page: string
  of: string
  showing: string
  pageSize: string
  jumpToPage: string
  noResults: string
  viewDetails: string
  hideDetails: string
  weeklyPlanning: string
  noPlannedEvents: string
  records: string
  gear: string
  routes: string
  field: string
  group: string
  value: string
  noActivities: string
  noWellnessData: string
}
