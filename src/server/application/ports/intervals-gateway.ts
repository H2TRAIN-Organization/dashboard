import type {
  IntervalsAthleteRecord,
  IntervalsCredential,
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
}
