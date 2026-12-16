import type {
  SaveIntervalsConnectionInput,
  StoredIntervalsConnection,
} from "@/server/domain/intervals";

/**
 * Puerto de persistencia de la conexión Intervals por usuario.
 *
 * La credencial guardada (`encryptedCredential`) es el sobre base64 de
 * kubios-crypto (purpose token) ligado al usuario; el adaptador de
 * infrastructure la descompone en bytea al persistirla, como hace Kubios
 * con `kubios_private.encrypted_tokens`.
 *
 * - `findByUser`: conexión del usuario (null si no tiene ninguna).
 * - `findByAthleteId`: conexión que usa ese atleta de Intervals, sea de
 *   quien sea (lo necesita la regla de unicidad y la lectura de admin).
 * - `saveConnection`: upsert por usuario; idempotente si es el mismo
 *   usuario. Puede lanzar `athlete_already_linked` ante una carrera contra
 *   la unicidad de atleta y `unavailable` ante cualquier fallo de BBDD.
 */
export interface IntervalsConnectionRepository {
  findByUser(userId: string): Promise<StoredIntervalsConnection | null>;
  findByAthleteId(
    athleteId: string,
  ): Promise<StoredIntervalsConnection | null>;
  saveConnection(input: SaveIntervalsConnectionInput): Promise<void>;
}
