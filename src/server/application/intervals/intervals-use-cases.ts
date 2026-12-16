import {
  IntervalsAthleteAlreadyLinkedError,
  IntervalsInvalidRequestError,
  IntervalsNotConnectedError,
  IntervalsUnavailableError,
  isIntervalsError,
  type IntervalsAthleteRecord,
  type IntervalsCredential,
  type IntervalsGearItem,
  type IntervalsOverview,
  type StoredIntervalsConnection,
} from "@/server/domain/intervals";
import type { ActiveActor } from "@/server/domain/user";
import type { IntervalsConnectionRepository } from "../ports/intervals-connection-repository";
import type { IntervalsGateway } from "../ports/intervals-gateway";

/** Ámbito de cifrado: la credencial queda ligada al usuario y a su atleta. */
export interface IntervalsCredentialScope {
  readonly userId: string;
  readonly athleteId: string;
}

/**
 * Puerto funcional de cifrado (lo cablea composition con kubios-crypto,
 * purpose `token`). La capa application no importa la librería concreta;
 * cualquier fallo de cifrado/descifrado se traduce a `unavailable` (503),
 * p. ej. cuando falta KUBIOS_ENCRYPTION_KEY_V1 en el entorno.
 */
export interface IntervalsCredentialCipher {
  encrypt(plaintext: string, scope: IntervalsCredentialScope): string;
  decrypt(envelope: string, scope: IntervalsCredentialScope): string;
}

export interface IntervalsUseCasesDeps {
  readonly gateway: IntervalsGateway;
  readonly connections: IntervalsConnectionRepository;
  readonly cipher: IntervalsCredentialCipher;
  /** Credenciales demo del entorno; null cuando no están configuradas. */
  readonly envCredential?: () => IntervalsCredential | null;
  readonly now?: () => Date;
}

export interface ConnectIntervalsInput {
  readonly athleteId: string;
  readonly apiKey: string;
}

export interface ConnectIntervalsResult {
  readonly athleteId: string;
  readonly name: string;
}

export type IntervalsConnectionState =
  | { readonly connected: true; readonly athleteId: string }
  | { readonly connected: false };

export interface IntervalsUseCases {
  connect(
    actor: ActiveActor,
    input: ConnectIntervalsInput,
  ): Promise<ConnectIntervalsResult>;
  getConnectionState(actor: ActiveActor): Promise<IntervalsConnectionState>;
  getOverview(
    actor: ActiveActor,
    options?: { readonly athleteId?: string | null },
  ): Promise<IntervalsOverview>;
}

const WINDOW_DAYS = 90;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toChannelDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addUtcDays(base: Date, days: number): Date {
  return new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + days),
  );
}

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    lower === "icu_api_key" ||
    lower === "email" ||
    lower.endsWith("_scope") ||
    lower.includes("token")
  );
}

/**
 * Elimina del atleta cualquier clave sensible (`icu_api_key`, `*_scope`,
 * `*token*`, `email`) antes de que el dato salga del servidor. Recursivo
 * para que tampoco viajen dentro de sportSettings/bikes/shoes anidados.
 */
function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item));
  }
  if (isRecord(value)) {
    const clean: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (!isSensitiveKey(key)) {
        clean[key] = redactValue(entry);
      }
    }
    return clean;
  }
  return value;
}

function redactAthlete(
  athlete: IntervalsAthleteRecord,
): IntervalsAthleteRecord {
  const clean = redactValue(athlete);
  return isRecord(clean) ? clean : {};
}

function toGearItem(raw: unknown): IntervalsGearItem | null {
  if (!isRecord(raw)) {
    return null;
  }
  const item: Record<string, unknown> = {};
  for (const key of ["id", "name", "distance", "primary"] as const) {
    if (key in raw) {
      item[key] = raw[key];
    }
  }
  return item;
}

function gearFromAthlete(
  athlete: IntervalsAthleteRecord,
): IntervalsGearItem[] {
  const gear: IntervalsGearItem[] = [];
  for (const key of ["bikes", "shoes"] as const) {
    const list = athlete[key];
    if (!Array.isArray(list)) {
      continue;
    }
    for (const raw of list) {
      const item = toGearItem(raw);
      if (item !== null) {
        gear.push(item);
      }
    }
  }
  return gear;
}

function mergeGear(
  base: readonly IntervalsGearItem[],
  extra: readonly Readonly<Record<string, unknown>>[] | null,
): IntervalsGearItem[] {
  const merged = [...base];
  if (extra === null) {
    return merged;
  }
  const seen = new Set(
    merged
      .map((item) => item.id)
      .filter((id) => id !== undefined && id !== null)
      .map((id) => String(id)),
  );
  for (const raw of extra) {
    const item = toGearItem(raw);
    if (item === null) {
      continue;
    }
    if (item.id !== undefined && item.id !== null) {
      const key = String(item.id);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
    }
    merged.push(item);
  }
  return merged;
}

function filterPlannedEvents(
  events: readonly unknown[],
  thresholdDate: string,
): unknown[] {
  return events.filter((event) => {
    if (!isRecord(event)) {
      return false;
    }
    const start = event.start_date_local;
    return (
      typeof start === "string" &&
      start.slice(0, 10) >= thresholdDate
    );
  });
}

function credentialFromPlaintext(plaintext: string): IntervalsCredential {
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext) as unknown;
  } catch {
    throw new IntervalsUnavailableError();
  }
  if (!isRecord(parsed)) {
    throw new IntervalsUnavailableError();
  }
  const athleteId = parsed.athleteId;
  const apiKey = parsed.apiKey;
  if (
    typeof athleteId !== "string" ||
    athleteId.trim().length === 0 ||
    typeof apiKey !== "string" ||
    apiKey.trim().length === 0
  ) {
    throw new IntervalsUnavailableError();
  }
  return { athleteId: athleteId.trim(), apiKey: apiKey.trim() };
}

export function createIntervalsUseCases(
  deps: IntervalsUseCasesDeps,
): IntervalsUseCases {
  const now = deps.now ?? (() => new Date());
  const envCredential = deps.envCredential ?? (() => null);

  function decryptStored(
    stored: StoredIntervalsConnection,
  ): IntervalsCredential {
    let plaintext: string;
    try {
      plaintext = deps.cipher.decrypt(stored.encryptedCredential, {
        userId: stored.userId,
        athleteId: stored.athleteId,
      });
    } catch {
      // Sin clave de cifrado (config) o sobre manipulado: 503 controlado.
      throw new IntervalsUnavailableError();
    }
    return credentialFromPlaintext(plaintext);
  }

  async function resolveOverviewCredential(
    actor: ActiveActor,
    requestedAthleteId: string | null,
  ): Promise<{
    readonly credential: IntervalsCredential;
    readonly source: "connection" | "env-demo";
  }> {
    // Admin con ?athleteId=: puede leer la conexión de ese atleta aunque
    // sea de otro usuario. Sin fila de ese atleta, cae a env solo si el
    // atleta del env coincide con el pedido. Nada más.
    if (
      requestedAthleteId !== null &&
      requestedAthleteId.length > 0 &&
      actor.role === "admin"
    ) {
      const byAthlete =
        await deps.connections.findByAthleteId(requestedAthleteId);
      if (byAthlete !== null) {
        return { credential: decryptStored(byAthlete), source: "connection" };
      }
      const env = envCredential();
      if (env !== null && env.athleteId === requestedAthleteId) {
        return { credential: env, source: "env-demo" };
      }
      throw new IntervalsNotConnectedError();
    }

    const own = await deps.connections.findByUser(actor.userId);
    if (own !== null) {
      return { credential: decryptStored(own), source: "connection" };
    }

    // El fallback demo del .env se mantiene SOLO para la revisión del
    // dueño con su cuenta admin; un usuario normal sin conexión recibe
    // not_connected (409) y la UI le ofrece conectar su propio atleta.
    const env = envCredential();
    if (env !== null && actor.role === "admin") {
      return { credential: env, source: "env-demo" };
    }

    throw new IntervalsNotConnectedError();
  }

  return {
    async connect(actor, input) {
      const athleteId =
        typeof input.athleteId === "string" ? input.athleteId.trim() : "";
      const apiKey =
        typeof input.apiKey === "string" ? input.apiKey.trim() : "";
      if (athleteId.length === 0 || apiKey.length === 0) {
        throw new IntervalsInvalidRequestError(
          "athleteId y apiKey son obligatorios",
        );
      }

      const credential: IntervalsCredential = { athleteId, apiKey };
      const validated = await deps.gateway.validateCredentials(credential);

      // Un atleta solo puede estar conectado a una cuenta. El admin está
      // exento: puede enlazar un atleta ya enlazado por otra cuenta.
      const existing =
        await deps.connections.findByAthleteId(athleteId);
      if (
        existing !== null &&
        existing.userId !== actor.userId &&
        actor.role !== "admin"
      ) {
        throw new IntervalsAthleteAlreadyLinkedError();
      }

      let encryptedCredential: string;
      try {
        encryptedCredential = deps.cipher.encrypt(
          JSON.stringify({ athleteId, apiKey }),
          { userId: actor.userId, athleteId },
        );
      } catch {
        // Falta KUBIOS_ENCRYPTION_KEY_V1 (config) u otro fallo de cifrado.
        throw new IntervalsUnavailableError();
      }

      // Idempotente para el mismo usuario (upsert por user_id). Una
      // carrera contra la unicidad la traduce el repositorio a
      // athlete_already_linked; el resto de fallos llega como unavailable.
      try {
        await deps.connections.saveConnection({
          userId: actor.userId,
          athleteId,
          encryptedCredential,
        });
      } catch (error) {
        if (isIntervalsError(error)) {
          throw error;
        }
        throw new IntervalsUnavailableError();
      }

      return { athleteId, name: validated.name };
    },

    async getConnectionState(actor) {
      const stored = await deps.connections.findByUser(actor.userId);
      if (stored === null) {
        return { connected: false };
      }
      return { connected: true, athleteId: stored.athleteId };
    },

    async getOverview(actor, options) {
      const requested =
        options?.athleteId !== undefined &&
        options.athleteId !== null &&
        options.athleteId.trim().length > 0
          ? options.athleteId.trim()
          : null;
      const { credential, source } =
        await resolveOverviewCredential(actor, requested);

      const today = now();
      const oldest = toChannelDate(addUtcDays(today, -WINDOW_DAYS));
      const newest = toChannelDate(addUtcDays(today, WINDOW_DAYS));
      const threshold = toChannelDate(addUtcDays(today, -1));

      const [athleteRaw, wellness, activities, eventsRaw, gearRaw] =
        await Promise.all([
          deps.gateway.fetchAthlete(credential),
          deps.gateway.fetchWellness(credential, oldest),
          deps.gateway.fetchActivities(credential, oldest),
          deps.gateway.fetchEvents(credential, oldest, newest),
          // Extras opcionales: cualquier fallo del endpoint de material
          // degrada a bikes/shoes del atleta, nunca rompe el overview.
          deps.gateway
            .fetchGear(credential)
            .catch(() => null),
        ]);

      const athlete = redactAthlete(athleteRaw);

      return {
        athlete,
        wellness,
        activities,
        plannedEvents: filterPlannedEvents(eventsRaw, threshold),
        extras: {
          gear: mergeGear(gearFromAthlete(athlete), gearRaw),
          records: [],
          routes: [],
        },
        source,
      };
    },
  };
}
