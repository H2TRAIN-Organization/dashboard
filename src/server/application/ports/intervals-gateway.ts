import type {
  IntervalsActivityIntervals,
  IntervalsAthleteRecord,
  IntervalsCredential,
  IntervalsRawActivityStream,
} from "@/server/domain/intervals";

/** Resultado de validar una credencial contra la API de Intervals. */
export interface IntervalsValidatedAthlete {
  readonly athleteId: string;
  readonly name: string;
  readonly athlete: IntervalsAthleteRecord;
}

/**
 * Puerto de salida hacia la API de Intervals. La implementación
 * (infrastructure) traduce los status HTTP a errores tipados de dominio:
 * 403/404 en validación -> invalid_credentials; red, timeout o 5xx ->
 * upstream_error. Ningún método devuelve la clave ni la registra.
 */
export interface IntervalsGateway {
  validateCredentials(
    credential: IntervalsCredential,
  ): Promise<IntervalsValidatedAthlete>;
  fetchAthlete(
    credential: IntervalsCredential,
  ): Promise<IntervalsAthleteRecord>;
  fetchWellness(
    credential: IntervalsCredential,
    oldest: string,
  ): Promise<readonly unknown[]>;
  fetchActivities(
    credential: IntervalsCredential,
    oldest: string,
  ): Promise<readonly unknown[]>;
  fetchEvents(
    credential: IntervalsCredential,
    oldest: string,
    newest: string,
  ): Promise<readonly unknown[]>;
  /**
   * Material del atleta vía GET /athlete/{id}/gear. Devuelve null cuando el
   * endpoint no responde 200 (extras opcionales: se usan bikes/shoes).
   */
  fetchGear(
    credential: IntervalsCredential,
  ): Promise<readonly Readonly<Record<string, unknown>>[] | null>;
  /**
   * Intervals de una actividad vía GET /activity/{id}/intervals. Es el
   * endpoint primario de la ruta activity-intervals: 401/403/404 ->
   * invalid_credentials y el resto de no-200 (o forma inválida) ->
   * upstream_error. La redacción de claves sensibles ocurre en application.
   */
  fetchActivityIntervals(
    credential: IntervalsCredential,
    activityId: string,
  ): Promise<IntervalsActivityIntervals>;
  /**
   * Mejores esfuerzos por distancia (1000 m) vía
   * GET /activity/{id}/best-efforts?stream=distance&distance=1000. Es un
   * extra secundario del overview: devuelve null ante cualquier no-200 o
   * forma sin `efforts` (p. ej. 422 si el stream no aplica) para que el
   * record se omita sin romper la vista.
   */
  fetchActivityBestEfforts(
    credential: IntervalsCredential,
    activityId: string,
  ): Promise<readonly Readonly<Record<string, unknown>>[] | null>;
  /**
   * Curvas de potencia de Ride vía GET /athlete/{id}/power-curves.json?type=Ride.
   * Extra secundario: devuelve el payload tal cual (objeto) en 200 y null
   * ante cualquier no-200 o forma no-objeto; el parse legible (5/20 min)
   * lo hace application y, si no es claro, el record se omite.
   */
  fetchAthletePowerCurves(
    credential: IntervalsCredential,
  ): Promise<Readonly<Record<string, unknown>> | null>;
  /**
   * Streams de una actividad vía GET /activity/{id}/streams.json. Es el
   * endpoint primario de la ruta activity-streams: 401/403/404 ->
   * invalid_credentials y el resto de no-200 (o forma no-array) ->
   * upstream_error. Devuelve solo `{type, data}` de cada ítem con forma
   * válida (otras claves, p. ej. `latlng` en el tipo, se descartan aquí
   * o en application por allowlist); el filtrado/redondeo/muestreo lo
   * hace application.
   */
  fetchActivityStreams(
    credential: IntervalsCredential,
    activityId: string,
  ): Promise<readonly IntervalsRawActivityStream[]>;
}
