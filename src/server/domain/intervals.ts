/**
 * Tipos propios de la integración Intervals. Sin imports fuera de domain:
 * las credenciales en claro solo existen en servidor y nunca se serializan
 * a una respuesta HTTP.
 */

/** Credencial Intervals en claro (solo servidor; jamás ecoar ni loguear). */
export interface IntervalsCredential {
  readonly athleteId: string;
  readonly apiKey: string;
}

/** Atleta tal cual lo devuelve la API externa, ya redactado antes de salir. */
export type IntervalsAthleteRecord = Readonly<Record<string, unknown>>;

/** Item de material con la forma del contrato de vistas (02-contracts.md). */
export interface IntervalsGearItem {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly distance?: unknown;
  readonly primary?: unknown;
}

/** Record legible de Extras (misma forma que consume la vista). */
export interface IntervalsRecordItem {
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
  readonly sport?: string;
}

/**
 * Intervals de una actividad (GET /activity/{id}/intervals): passthrough ya
 * redactado de `icu_intervals`/`icu_groups`. Los ítems conservan la forma
 * de la API (decenas de claves, nulls según deporte); jamás llevan la clave.
 */
export interface IntervalsActivityIntervals {
  readonly activityId: string;
  readonly intervals: readonly unknown[];
  readonly groups: readonly unknown[];
}

/** Modelo de potencia de una curva (`powerModels` del upstream). */
export interface IntervalsPowerCurveModel {
  readonly type: string;
  readonly ftp: number | null;
  readonly criticalPower: number | null;
  readonly wPrime: number | null;
  readonly pMax: number | null;
}

/** Mejor esfuerzo exacto de una curva en un objetivo de segundos dado. */
export interface IntervalsPowerCurveBestEffort {
  readonly seconds: number;
  readonly watts: number;
  readonly wattsPerKg: number | null;
}

/**
 * Curva de potencia ya procesada en application para salir por HTTP:
 * arrays alineados y finitos, modelos y best-efforts exactos. Sin claves
 * del upstream fuera de este contrato.
 */
export interface IntervalsPowerCurve {
  readonly id: string | null;
  readonly label: string | null;
  readonly days: number | null;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly weightKg: number | null;
  readonly secs: readonly number[];
  readonly watts: readonly number[];
  readonly wattsPerKg: readonly number[];
  readonly models: readonly IntervalsPowerCurveModel[];
  readonly bestEfforts: readonly IntervalsPowerCurveBestEffort[];
}

export interface IntervalsPowerCurves {
  readonly curves: readonly IntervalsPowerCurve[];
}

/**
 * Stream crudo de una actividad tal como llega del upstream
 * (`{type, data, ...}`; el resto de claves se ignora en infrastructure).
 * Los valores aún no están redondeados ni muestreados.
 */
export interface IntervalsRawActivityStream {
  readonly type: string;
  readonly data: readonly unknown[];
}

/**
 * Streams de una actividad ya filtrados a la allowlist, muestreados y
 * redondeados en application. `sourceCount`/`sampledCount` son los
 * conteos de puntos del stream incluido más largo (todos los streams de
 * una actividad comparten longitud en la práctica); 0 sin streams.
 * `activityType` queda null: el endpoint de streams no trae el tipo de
 * la actividad (forma nullable del contrato).
 */
export interface IntervalsActivityStreams {
  readonly activityId: string;
  readonly activityType: string | null;
  readonly streams: Readonly<Record<string, readonly (number | null)[]>>;
  readonly sourceCount: number;
  readonly sampledCount: number;
}

export interface IntervalsExtras {
  readonly gear: readonly IntervalsGearItem[];
  readonly records: readonly IntervalsRecordItem[];
  readonly routes: readonly unknown[];
}

/** Origen de las credenciales usadas para construir el overview. */
export type IntervalsConnectionSource = "connection" | "env-demo";

export interface IntervalsOverview {
  readonly athlete: IntervalsAthleteRecord;
  readonly wellness: readonly unknown[];
  readonly activities: readonly unknown[];
  readonly plannedEvents: readonly unknown[];
  readonly extras: IntervalsExtras;
  readonly source: IntervalsConnectionSource;
}

/**
 * Fila persistida de la conexión: la credencial va cifrada (sobre
 * kubios-crypto, purpose token) y nunca sale del servidor en claro.
 */
export interface StoredIntervalsConnection {
  readonly userId: string;
  readonly athleteId: string;
  readonly encryptedCredential: string;
}

export interface SaveIntervalsConnectionInput {
  readonly userId: string;
  readonly athleteId: string;
  readonly encryptedCredential: string;
}

export type IntervalsErrorCode =
  | "invalid_credentials"
  | "upstream_error"
  | "not_connected"
  | "athlete_already_linked"
  | "invalid_request"
  | "unavailable";

/**
 * Error tipado de la integración. El mensaje es genérico: nunca incluye
 * la clave API, el atleta ni detalles del upstream.
 */
export class IntervalsError extends Error {
  readonly code: IntervalsErrorCode;
  readonly statusCode: number;

  constructor(code: IntervalsErrorCode, statusCode: number, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class IntervalsInvalidCredentialsError extends IntervalsError {
  constructor(message = "Credenciales de Intervals no válidas") {
    super("invalid_credentials", 401, message);
  }
}

export class IntervalsUpstreamError extends IntervalsError {
  constructor(message = "Intervals no responde") {
    super("upstream_error", 502, message);
  }
}

export class IntervalsNotConnectedError extends IntervalsError {
  constructor(message = "Intervals no está conectado") {
    super("not_connected", 409, message);
  }
}

export class IntervalsAthleteAlreadyLinkedError extends IntervalsError {
  constructor(message = "Este atleta ya está conectado a otra cuenta") {
    super("athlete_already_linked", 409, message);
  }
}

export class IntervalsInvalidRequestError extends IntervalsError {
  constructor(message = "La petición no es válida") {
    super("invalid_request", 400, message);
  }
}

export class IntervalsUnavailableError extends IntervalsError {
  constructor(message = "Servicio de Intervals no disponible") {
    super("unavailable", 503, message);
  }
}

export function isIntervalsError(error: unknown): error is IntervalsError {
  return error instanceof IntervalsError;
}
