import "server-only";

import { Buffer } from "node:buffer";

import {
  IntervalsAthleteAlreadyLinkedError,
  IntervalsUnavailableError,
  type SaveIntervalsConnectionInput,
  type StoredIntervalsConnection,
} from "@/server/domain/intervals";
import type { IntervalsConnectionRepository } from "@/server/application/ports/intervals-connection-repository";

/**
 * Adaptador de persistencia de la conexión Intervals.
 *
 * Mecanismo EXACTO de Kubios para su esquema privado (`kubios_private`):
 * el esquema privado NO se expone por PostgREST y TypeScript nunca lo
 * consulta directamente. Todo pasa por RPCs del esquema `public`
 * (SECURITY INVOKER, EXECUTE solo para service_role) invocadas con el
 * cliente service-role (`db.schema = 'public'`), igual que
 * `kubios_get_token`/`kubios_write_token` o `kubios_get_user_member_link`.
 * Aquí las RPCs equivalentes sobre `intervals_private.user_integrations`
 * son:
 *
 *   public.intervals_get_user_connection(p_user_id integer)
 *   public.intervals_get_connection_by_athlete(p_external_athlete_id text)
 *   public.intervals_save_connection(
 *     p_user_id integer, p_external_athlete_id text,
 *     p_ciphertext bytea, p_nonce bytea, p_tag bytea,
 *     p_key_version integer)
 *
 * La credencial llega como sobre base64 de kubios-crypto y se persiste
 * descompuesta en bytea (`\x` hex), como `kubios_private.encrypted_tokens`;
 * al leer se recompone el sobre. Cualquier respuesta incoherente o error
 * de RPC se traduce a `unavailable` (503) sin eco del payload, salvo la
 * violación de unicidad de atleta, que es `athlete_already_linked`.
 */

export interface IntervalsRpcClient {
  rpc(
    name: string,
    args: Readonly<Record<string, unknown>>,
  ): PromiseLike<unknown>;
}

export interface IntervalsConnectionRepositoryDeps {
  /** Fábrica perezosa: el cliente service-role solo se crea al usarlo. */
  readonly createRpcClient: () => IntervalsRpcClient;
}

const GET_BY_USER_RPC = "intervals_get_user_connection";
const GET_BY_ATHLETE_RPC = "intervals_get_connection_by_athlete";
const SAVE_CONNECTION_RPC = "intervals_save_connection";

const KEY_VERSION = 1;
const NONCE_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const BYTEA_HEX_PREFIX = "\\x";
const HEX_PATTERN = /^[0-9a-fA-F]+$/;
const CANONICAL_INTEGER_PATTERN = /^(?:0|-?[1-9]\d{0,9})$/;
const POSTGRES_INTEGER_MAX = 2_147_483_647;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseUserId(userId: string): number {
  if (
    typeof userId !== "string" ||
    !CANONICAL_INTEGER_PATTERN.test(userId)
  ) {
    throw new IntervalsUnavailableError();
  }
  const parsed = Number(userId);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 1 ||
    parsed > POSTGRES_INTEGER_MAX
  ) {
    throw new IntervalsUnavailableError();
  }
  return parsed;
}

function parseBytea(
  value: unknown,
  expectedLength: number | null,
): Buffer | null {
  if (typeof value !== "string" || !value.startsWith(BYTEA_HEX_PREFIX)) {
    return null;
  }
  const hex = value.slice(2);
  if (
    hex.length === 0 ||
    hex.length % 2 !== 0 ||
    !HEX_PATTERN.test(hex)
  ) {
    return null;
  }
  const buffer = Buffer.from(hex, "hex");
  if (buffer.length !== hex.length / 2) {
    buffer.fill(0);
    return null;
  }
  if (expectedLength !== null && buffer.length !== expectedLength) {
    buffer.fill(0);
    return null;
  }
  return buffer;
}

function toByteaHex(bytes: Buffer): string {
  return `${BYTEA_HEX_PREFIX}${bytes.toString("hex")}`;
}

const BASE64_PATTERN =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Sobre base64 -> partes bytea `\x` hex (orden Kubios: versión, nonce, tag). */
function splitEnvelopeForBytea(envelope: string): {
  readonly keyVersion: number;
  readonly nonce: string;
  readonly tag: string;
  readonly ciphertext: string;
} {
  if (
    typeof envelope !== "string" ||
    envelope.length === 0 ||
    envelope.length % 4 !== 0 ||
    !BASE64_PATTERN.test(envelope)
  ) {
    throw new IntervalsUnavailableError();
  }

  const bytes = Buffer.from(envelope, "base64");
  if (bytes.toString("base64") !== envelope) {
    throw new IntervalsUnavailableError();
  }

  const minimumLength = 1 + NONCE_BYTES + AUTH_TAG_BYTES + 1;
  if (bytes.length < minimumLength) {
    throw new IntervalsUnavailableError();
  }

  const keyVersion = bytes.readUInt8(0);
  if (keyVersion !== KEY_VERSION) {
    throw new IntervalsUnavailableError();
  }

  const nonce = bytes.subarray(1, 1 + NONCE_BYTES);
  const tag = bytes.subarray(1 + NONCE_BYTES, 1 + NONCE_BYTES + AUTH_TAG_BYTES);
  const ciphertext = bytes.subarray(1 + NONCE_BYTES + AUTH_TAG_BYTES);
  if (nonce.length !== NONCE_BYTES || tag.length !== AUTH_TAG_BYTES || ciphertext.length === 0) {
    throw new IntervalsUnavailableError();
  }

  return {
    keyVersion,
    nonce: toByteaHex(Buffer.from(nonce)),
    tag: toByteaHex(Buffer.from(tag)),
    ciphertext: toByteaHex(Buffer.from(ciphertext)),
  };
}

function rowToStoredConnection(row: unknown): StoredIntervalsConnection {
  if (!isRecord(row)) {
    throw new IntervalsUnavailableError();
  }
  if (row.provider !== undefined && row.provider !== "intervals") {
    throw new IntervalsUnavailableError();
  }

  const userId = row.user_id;
  if (
    typeof userId !== "number" ||
    !Number.isSafeInteger(userId) ||
    userId < 1 ||
    userId > POSTGRES_INTEGER_MAX
  ) {
    throw new IntervalsUnavailableError();
  }

  const athleteId = row.external_athlete_id;
  if (typeof athleteId !== "string" || athleteId.trim().length === 0) {
    throw new IntervalsUnavailableError();
  }

  if (row.credential_key_version !== KEY_VERSION) {
    throw new IntervalsUnavailableError();
  }

  const nonce = parseBytea(row.credential_nonce, NONCE_BYTES);
  const tag = parseBytea(row.credential_tag, AUTH_TAG_BYTES);
  const ciphertext = parseBytea(row.credential_ciphertext, null);
  if (nonce === null || tag === null || ciphertext === null) {
    throw new IntervalsUnavailableError();
  }

  const envelope = Buffer.concat([
    Buffer.from([KEY_VERSION]),
    nonce,
    tag,
    ciphertext,
  ]).toString("base64");

  return {
    userId: String(userId),
    athleteId,
    encryptedCredential: envelope,
  };
}

/** Sobre RPC válido: objeto con `data` array y sin `error` (patrón Kubios). */
function readRpcRows(response: unknown): readonly unknown[] {
  if (!isRecord(response)) {
    throw new IntervalsUnavailableError();
  }
  if (response.error !== null && response.error !== undefined) {
    throw new IntervalsUnavailableError();
  }
  if (!Object.prototype.hasOwnProperty.call(response, "data")) {
    throw new IntervalsUnavailableError();
  }
  const rows = response.data;
  if (!Array.isArray(rows)) {
    throw new IntervalsUnavailableError();
  }
  return rows;
}

function isUniqueViolation(error: unknown): boolean {
  if (!isRecord(error)) {
    return false;
  }
  if (error.code === "23505") {
    return true;
  }
  const message =
    typeof error.message === "string" ? error.message : "";
  const details =
    typeof error.details === "string" ? error.details : "";
  return (
    message.includes("user_integrations_provider_athlete_key") ||
    details.includes("user_integrations_provider_athlete_key") ||
    message.includes("duplicate key value")
  );
}

export function createIntervalsConnectionRepository(
  deps: IntervalsConnectionRepositoryDeps,
): IntervalsConnectionRepository {
  async function callRpc(
    name: string,
    args: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    let client: IntervalsRpcClient;
    try {
      client = deps.createRpcClient();
    } catch {
      throw new IntervalsUnavailableError();
    }
    try {
      return await client.rpc(name, args);
    } catch {
      throw new IntervalsUnavailableError();
    }
  }

  async function findOne(
    name: string,
    args: Readonly<Record<string, unknown>>,
  ): Promise<StoredIntervalsConnection | null> {
    const rows = readRpcRows(await callRpc(name, args));
    if (rows.length === 0) {
      return null;
    }
    if (rows.length !== 1) {
      throw new IntervalsUnavailableError();
    }
    return rowToStoredConnection(rows[0]);
  }

  return {
    async findByUser(userId: string) {
      return findOne(GET_BY_USER_RPC, { p_user_id: parseUserId(userId) });
    },

    async findByAthleteId(athleteId: string) {
      const trimmed = athleteId.trim();
      if (trimmed.length === 0) {
        throw new IntervalsUnavailableError();
      }
      return findOne(GET_BY_ATHLETE_RPC, {
        p_external_athlete_id: trimmed,
      });
    },

    async saveConnection(input: SaveIntervalsConnectionInput) {
      const parts = splitEnvelopeForBytea(input.encryptedCredential);

      let client: IntervalsRpcClient;
      try {
        client = deps.createRpcClient();
      } catch {
        throw new IntervalsUnavailableError();
      }

      let response: unknown;
      try {
        response = await client.rpc(SAVE_CONNECTION_RPC, {
          p_user_id: parseUserId(input.userId),
          p_external_athlete_id: input.athleteId,
          p_ciphertext: parts.ciphertext,
          p_nonce: parts.nonce,
          p_tag: parts.tag,
          p_key_version: parts.keyVersion,
        });
      } catch {
        throw new IntervalsUnavailableError();
      }

      if (isRecord(response) && isUniqueViolation(response.error)) {
        throw new IntervalsAthleteAlreadyLinkedError();
      }
      // La RPC de escritura devuelve la fila (o void): solo se exige el
      // sobre válido, igual que en Kubios.
      readRpcRowsIfPresent(response);
    },
  };
}

/**
 * Valida el sobre de una RPC de escritura sin exigir `data` array cuando la
 * función devuelve void (PostgREST puede devolver data null). Un `error`
 * presente es siempre fallo.
 */
function readRpcRowsIfPresent(response: unknown): void {
  if (!isRecord(response)) {
    throw new IntervalsUnavailableError();
  }
  if (response.error !== null && response.error !== undefined) {
    throw new IntervalsUnavailableError();
  }
}
