import {
  IntervalsAthleteAlreadyLinkedError,
  IntervalsInvalidRequestError,
  IntervalsNotConnectedError,
  IntervalsUnavailableError,
  isIntervalsError,
  type IntervalsActivityIntervals,
  type IntervalsActivityStreams,
  type IntervalsAthleteRecord,
  type IntervalsCredential,
  type IntervalsGearItem,
  type IntervalsOverview,
  type IntervalsPowerCurve,
  type IntervalsPowerCurveBestEffort,
  type IntervalsPowerCurveModel,
  type IntervalsPowerCurves,
  type IntervalsRawActivityStream,
  type IntervalsRecordItem,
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
  getActivityIntervals(
    actor: ActiveActor,
    activityId: string,
  ): Promise<IntervalsActivityIntervals>;
  getPowerCurves(actor: ActiveActor): Promise<IntervalsPowerCurves>;
  getActivityStreams(
    actor: ActiveActor,
    activityId: string,
    options?: { readonly types?: string | null },
  ): Promise<IntervalsActivityStreams>;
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
    lower === "scope" ||
    lower.endsWith("_scope") ||
    lower.includes("token") ||
    lower.includes("apikey") ||
    lower.includes("api_key") ||
    lower.includes("password") ||
    lower.includes("secret") ||
    lower.includes("authorization")
  );
}

/**
 * Elimina del atleta cualquier clave sensible (`icu_api_key`/`apiKey`/
 * `api_key`, `password`, `secret`, `authorization`, `*_scope`, `*token*`,
 * `email`) antes de que el dato salga del servidor. Recursivo para que
 * tampoco viajen dentro de sportSettings/bikes/shoes anidados.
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

const RECORDS_MAX_ACTIVITIES = 5;
const POWER_CURVE_TARGETS = [
  { secs: 300, label: "5 min" },
  { secs: 1200, label: "20 min" },
] as const;

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nonEmptyText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function formatRecordDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(rest).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

interface RecentActivityForRecords {
  readonly id: string;
  readonly name: string | null;
  readonly type: string | null;
  readonly start: string | null;
}

/**
 * Actividades recientes (más nuevas primero) que declaran el stream
 * `distance`: son las únicas a las que se pide best-efforts. Acotado a 5.
 */
function activitiesWithDistanceStream(
  activities: readonly unknown[],
): RecentActivityForRecords[] {
  const selected: RecentActivityForRecords[] = [];
  for (const raw of activities) {
    if (!isRecord(raw)) {
      continue;
    }
    const idValue = raw.id;
    const id =
      typeof idValue === "string" && idValue.trim().length > 0
        ? idValue.trim()
        : typeof idValue === "number" && Number.isFinite(idValue)
          ? String(idValue)
          : null;
    if (id === null) {
      continue;
    }
    const streamTypes = raw.stream_types;
    if (
      !Array.isArray(streamTypes) ||
      !streamTypes.some((stream) => stream === "distance")
    ) {
      continue;
    }
    selected.push({
      id,
      name: nonEmptyText(raw.name),
      type: nonEmptyText(raw.type),
      start:
        nonEmptyText(raw.start_date_local) ?? nonEmptyText(raw.start_date),
    });
  }
  selected.sort((a, b) => {
    const aTime = a.start === null ? Number.NaN : Date.parse(a.start);
    const bTime = b.start === null ? Number.NaN : Date.parse(b.start);
    const aValue = Number.isNaN(aTime) ? Number.NEGATIVE_INFINITY : aTime;
    const bValue = Number.isNaN(bTime) ? Number.NEGATIVE_INFINITY : bTime;
    return bValue !== aValue ? bValue - aValue : a.id.localeCompare(b.id);
  });
  return selected.slice(0, RECORDS_MAX_ACTIVITIES);
}

/**
 * Record desde best-efforts por distancia: solo cuando el esfuerzo trae
 * `duration` legible (en la sonda T9 venía null, así que entonces se omite
 * el item en vez de inventar un tiempo). El mejor es el de menor duración.
 */
function bestEffortRecord(
  activity: RecentActivityForRecords,
  efforts: readonly Readonly<Record<string, unknown>>[],
): IntervalsRecordItem | null {
  let best: { duration: number; distance: number | null } | null = null;
  for (const effort of efforts) {
    const duration = finiteNumber(effort.duration);
    if (duration === null || duration <= 0) {
      continue;
    }
    if (best === null || duration < best.duration) {
      best = { duration, distance: finiteNumber(effort.distance) };
    }
  }
  if (best === null) {
    return null;
  }
  const detailParts: string[] = [];
  if (activity.name !== null) {
    detailParts.push(activity.name.slice(0, 80));
  }
  if (best.distance !== null && best.distance > 0) {
    detailParts.push(`${Math.round(best.distance)} m`);
  }
  return {
    label: "Mejor esfuerzo por distancia",
    value: formatRecordDuration(best.duration),
    ...(detailParts.length > 0 ? { detail: detailParts.join(" · ") } : {}),
    ...(activity.type !== null ? { sport: activity.type } : {}),
  };
}

/**
 * Record resumen de una curva de potencia de Ride: busca 300 s y 1200 s en
 * `secs` y lee el mismo índice en `watts` (o `values`). Sin coincidencia
 * exacta o sin alineación de arrays, la curva se omite (nada interpolado).
 */
function powerCurveRecord(payload: unknown): IntervalsRecordItem | null {
  if (!isRecord(payload) || !Array.isArray(payload.list)) {
    return null;
  }
  for (const rawCurve of payload.list) {
    if (!isRecord(rawCurve)) {
      continue;
    }
    const secs = rawCurve.secs;
    const values = Array.isArray(rawCurve.watts)
      ? rawCurve.watts
      : rawCurve.values;
    if (
      !Array.isArray(secs) ||
      !Array.isArray(values) ||
      secs.length === 0 ||
      secs.length !== values.length
    ) {
      continue;
    }
    const parts: string[] = [];
    for (const target of POWER_CURVE_TARGETS) {
      const index = secs.indexOf(target.secs);
      if (index < 0) {
        continue;
      }
      const watts = finiteNumber(values[index]);
      if (watts !== null && watts > 0) {
        parts.push(`${target.label}: ${Math.round(watts)} W`);
      }
    }
    if (parts.length === 0) {
      continue;
    }
    const start = nonEmptyText(rawCurve.start_date_local)?.slice(0, 10);
    const end = nonEmptyText(rawCurve.end_date_local)?.slice(0, 10);
    return {
      label:
        parts.length === 2 ? "Potencia Ride (5/20 min)" : "Potencia Ride",
      value: parts.join(" · "),
      ...(start !== undefined && end !== undefined
        ? { detail: `${start} – ${end}` }
        : {}),
      sport: "Ride",
    };
  }
  return null;
}

const POWER_CURVE_BEST_EFFORT_TARGETS = [5, 60, 300, 1200] as const;

/** Array de números finitos tal cual, o null si no es array de números. */
function finiteNumberArray(value: unknown): number[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const numbers: number[] = [];
  for (const item of value) {
    if (typeof item !== "number" || !Number.isFinite(item)) {
      return null;
    }
    numbers.push(item);
  }
  return numbers;
}

function powerCurveModelFromRaw(raw: unknown): IntervalsPowerCurveModel | null {
  if (!isRecord(raw)) {
    return null;
  }
  const type = nonEmptyText(raw.type);
  if (type === null) {
    return null;
  }
  return {
    type,
    ftp: finiteNumber(raw.ftp),
    criticalPower: finiteNumber(raw.criticalPower),
    wPrime: finiteNumber(raw.wPrime),
    pMax: finiteNumber(raw.pMax),
  };
}

/**
 * Una curva válida de `raw.list`: exige `secs`/`watts` finitos y alineados
 * (no vacíos). `wattsPerKg` solo viaja si el upstream trae
 * `watts_per_kg` alineado y finito; en otro caso, []. Los best-efforts son
 * coincidencias exactas de segundos (nada interpolado), en el orden de
 * `POWER_CURVE_BEST_EFFORT_TARGETS`.
 */
function toPowerCurve(raw: unknown): IntervalsPowerCurve | null {
  if (!isRecord(raw)) {
    return null;
  }
  const secs = finiteNumberArray(raw.secs);
  const watts = finiteNumberArray(raw.watts);
  if (
    secs === null ||
    watts === null ||
    secs.length === 0 ||
    secs.length !== watts.length
  ) {
    return null;
  }
  const wattsPerKgRaw = Array.isArray(raw.watts_per_kg)
    ? raw.watts_per_kg
    : raw.wattsPerKg;
  const wattsPerKgParsed = finiteNumberArray(wattsPerKgRaw);
  const wattsPerKg =
    wattsPerKgParsed !== null && wattsPerKgParsed.length === secs.length
      ? wattsPerKgParsed
      : [];

  const idRaw = raw.id;
  const id =
    typeof idRaw === "string" && idRaw.trim().length > 0
      ? idRaw.trim()
      : typeof idRaw === "number" && Number.isFinite(idRaw)
        ? String(idRaw)
        : null;

  const bestEfforts: IntervalsPowerCurveBestEffort[] = [];
  for (const target of POWER_CURVE_BEST_EFFORT_TARGETS) {
    const index = secs.indexOf(target);
    if (index < 0) {
      continue;
    }
    const wattsAtIndex = watts[index];
    if (wattsAtIndex === undefined) {
      continue;
    }
    bestEfforts.push({
      seconds: target,
      watts: wattsAtIndex,
      wattsPerKg: wattsPerKg[index] ?? null,
    });
  }

  const models = Array.isArray(raw.powerModels)
    ? raw.powerModels
        .map((model) => powerCurveModelFromRaw(model))
        .filter((model): model is IntervalsPowerCurveModel => model !== null)
    : [];

  return {
    id,
    label: nonEmptyText(raw.label),
    days: finiteNumber(raw.days),
    startDate: nonEmptyText(raw.start_date_local),
    endDate: nonEmptyText(raw.end_date_local),
    weightKg: finiteNumber(raw.weight),
    secs,
    watts,
    wattsPerKg,
    models,
    bestEfforts,
  };
}

/** Payload crudo de power-curves -> curvas válidas ([] si no hay ninguna). */
function toPowerCurves(payload: unknown): IntervalsPowerCurve[] {
  if (!isRecord(payload) || !Array.isArray(payload.list)) {
    return [];
  }
  const curves: IntervalsPowerCurve[] = [];
  for (const rawCurve of payload.list) {
    const curve = toPowerCurve(rawCurve);
    if (curve !== null) {
      curves.push(curve);
    }
  }
  return curves;
}

const ACTIVITY_STREAM_ALLOWLIST = [
  "time",
  "watts",
  "heartrate",
  "cadence",
  "altitude",
  "velocity_smooth",
  "distance",
] as const;

const ACTIVITY_STREAM_MAX_POINTS = 1500;

/**
 * Tipos pedidos (query `types`, coma-separada) intersectados con la
 * allowlist. Sin parámetro (o vacío tras recortar) se usa la allowlist
 * por defecto; cualquier tipo fuera de ella (`latlng` incluido) jamás
 * se devuelve, aunque se pida expresamente.
 */
function requestedActivityStreamTypes(
  types: string | null | undefined,
): readonly string[] {
  if (types === null || types === undefined) {
    return ACTIVITY_STREAM_ALLOWLIST;
  }
  const requested = types
    .split(",")
    .map((type) => type.trim())
    .filter((type) => type.length > 0);
  if (requested.length === 0) {
    return ACTIVITY_STREAM_ALLOWLIST;
  }
  const allowed = new Set<string>(ACTIVITY_STREAM_ALLOWLIST);
  const selected: string[] = [];
  for (const type of requested) {
    if (allowed.has(type) && !selected.includes(type)) {
      selected.push(type);
    }
  }
  return selected;
}

function roundStreamValue(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Muestreo a 2 decimales: si el stream supera 1500 puntos se conservan
 * los índices cada `ceil(n/1500)` más el último; por debajo no se pierde
 * ningún punto. No finitos (y no numéricos) -> null.
 */
function sampleActivityStreamData(
  data: readonly unknown[],
): readonly (number | null)[] {
  if (data.length <= ACTIVITY_STREAM_MAX_POINTS) {
    return data.map((value) => roundStreamValue(value));
  }
  const step = Math.ceil(data.length / ACTIVITY_STREAM_MAX_POINTS);
  const sampled: (number | null)[] = [];
  for (let index = 0; index < data.length; index += step) {
    sampled.push(roundStreamValue(data[index]));
  }
  if ((data.length - 1) % step !== 0) {
    sampled.push(roundStreamValue(data[data.length - 1]));
  }
  return sampled;
}

/**
 * Streams crudos -> respuesta de la ruta: solo tipos de la allowlist
 * pedida, muestreados/redondeados. `sourceCount`/`sampledCount` se
 * refieren al stream incluido más largo (0 si no hay ninguno);
 * `activityType` es null porque el endpoint de streams no lo trae.
 */
function toActivityStreams(
  activityId: string,
  rawStreams: readonly IntervalsRawActivityStream[],
  requestedTypes: readonly string[],
): IntervalsActivityStreams {
  const streams: Record<string, readonly (number | null)[]> = {};
  let sourceCount = 0;
  let sampledCount = 0;
  for (const type of requestedTypes) {
    const raw = rawStreams.find(
      (stream) =>
        typeof stream.type === "string" && stream.type.trim() === type,
    );
    if (raw === undefined) {
      continue;
    }
    const sampled = sampleActivityStreamData(raw.data);
    streams[type] = sampled;
    if (raw.data.length > sourceCount) {
      sourceCount = raw.data.length;
      sampledCount = sampled.length;
    }
  }
  return {
    activityId,
    activityType: null,
    streams,
    sourceCount,
    sampledCount,
  };
}

/**
 * Records del overview (extras opcionales, nunca 5xx): best-efforts de
 * distancia de hasta 5 actividades recientes con stream `distance` + resumen
 * de la curva de potencia de Ride. Cualquier fallo omite su item.
 */
async function buildOverviewRecords(
  gateway: IntervalsGateway,
  credential: IntervalsCredential,
  activities: readonly unknown[],
): Promise<IntervalsRecordItem[]> {
  try {
    const selected = activitiesWithDistanceStream(activities);
    const [powerPayload, ...bestEfforts] = await Promise.all([
      gateway.fetchAthletePowerCurves(credential).catch(() => null),
      ...selected.map(async (activity) => {
        try {
          const efforts = await gateway.fetchActivityBestEfforts(
            credential,
            activity.id,
          );
          return efforts === null ? null : bestEffortRecord(activity, efforts);
        } catch {
          return null;
        }
      }),
    ]);
    const records = bestEfforts.filter(
      (record): record is IntervalsRecordItem => record !== null,
    );
    const power = powerCurveRecord(powerPayload);
    if (power !== null) {
      records.push(power);
    }
    return records;
  } catch {
    return [];
  }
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

  async function resolveIntervalsCredential(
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
        await resolveIntervalsCredential(actor, requested);

      const today = now();
      const oldest = toChannelDate(addUtcDays(today, -WINDOW_DAYS));
      const newest = toChannelDate(addUtcDays(today, WINDOW_DAYS));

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

      // Records opcionales (best-efforts + power curve): cualquier fallo
      // se degrada a records sin ese item, nunca a un error del overview.
      const records = await buildOverviewRecords(
        deps.gateway,
        credential,
        activities,
      );

      return {
        athlete,
        wellness,
        activities,
        // Ventana de 90 días (pasados y futuros): se conservan los
        // eventos con start_date_local >= oldest.
        plannedEvents: filterPlannedEvents(eventsRaw, oldest),
        extras: {
          gear: mergeGear(gearFromAthlete(athlete), gearRaw),
          records,
          routes: [],
        },
        source,
      };
    },

    async getActivityIntervals(actor, activityId) {
      const id = typeof activityId === "string" ? activityId.trim() : "";
      if (id.length === 0 || /\s/.test(id)) {
        throw new IntervalsInvalidRequestError("activityId es obligatorio");
      }
      // Misma resolución que el overview sin atleta pedido: fila del
      // usuario; env-demo solo para admin; sin conexión -> 409.
      const { credential } = await resolveIntervalsCredential(actor, null);
      const result = await deps.gateway.fetchActivityIntervals(credential, id);
      // Passthrough redactado: fuera claves sensibles (apiKey jamás viaja).
      const intervals = redactValue(result.intervals);
      const groups = redactValue(result.groups);
      return {
        activityId: result.activityId,
        intervals: Array.isArray(intervals) ? intervals : [],
        groups: Array.isArray(groups) ? groups : [],
      };
    },

    async getPowerCurves(actor) {
      // Misma resolución que activity-intervals, sin atleta pedido:
      // fila del usuario; env-demo solo para admin; sin conexión -> 409.
      const { credential } = await resolveIntervalsCredential(actor, null);
      const payload = await deps.gateway.fetchAthletePowerCurves(credential);
      // Payload null (no-200 del gateway) o sin curvas válidas -> [].
      return { curves: toPowerCurves(payload) };
    },

    async getActivityStreams(actor, activityId, options) {
      const id = typeof activityId === "string" ? activityId.trim() : "";
      if (id.length === 0 || /\s/.test(id)) {
        throw new IntervalsInvalidRequestError("activityId es obligatorio");
      }
      const { credential } = await resolveIntervalsCredential(actor, null);
      const rawStreams = await deps.gateway.fetchActivityStreams(
        credential,
        id,
      );
      return toActivityStreams(
        id,
        rawStreams,
        requestedActivityStreamTypes(options?.types),
      );
    },
  };
}
