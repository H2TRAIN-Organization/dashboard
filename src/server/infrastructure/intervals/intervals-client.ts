import "server-only";

import { Buffer } from "node:buffer";

import {
  IntervalsInvalidCredentialsError,
  IntervalsUpstreamError,
  type IntervalsActivityIntervals,
  type IntervalsAthleteRecord,
  type IntervalsCredential,
  type IntervalsRawActivityStream,
} from "@/server/domain/intervals";
import type {
  IntervalsGateway,
  IntervalsValidatedAthlete,
} from "@/server/application/ports/intervals-gateway";

/**
 * Cliente HTTP de la API de Intervals (https://intervals.icu), espejo del
 * patrón Kubios: fetch acotado con timeout, cabeceras explícitas y errores
 * tipados sin eco del upstream.
 *
 * - Authorization: Basic base64(`API_KEY:<apiKey>`), Accept JSON y
 *   User-Agent de navegador (la API filtra clientes sin UA).
 * - Timeout: AbortSignal.timeout(15000).
 * - Errores: 401/403/404 -> invalid_credentials (en esta API un atleta
 *   inexistente también devuelve 403); red/timeout/5xx/JSON inválido ->
 *   upstream_error. La clave nunca se registra ni se devuelve.
 */

const DEFAULT_BASE_URL = "https://intervals.icu";
const DEFAULT_TIMEOUT_MS = 15000;
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export interface IntervalsClientOptions {
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}

interface UpstreamResponse {
  readonly status: number;
  readonly data: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function athleteDisplayName(
  athlete: Record<string, unknown>,
  fallbackAthleteId: string,
): string {
  const name = athlete.name;
  if (typeof name === "string" && name.trim().length > 0) {
    return name.trim();
  }
  const parts = [athlete.firstname, athlete.lastname].filter(
    (part): part is string =>
      typeof part === "string" && part.trim().length > 0,
  );
  return parts.length > 0 ? parts.join(" ").trim() : fallbackAthleteId;
}

export class IntervalsApiClient implements IntervalsGateway {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: IntervalsClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async validateCredentials(
    credential: IntervalsCredential,
  ): Promise<IntervalsValidatedAthlete> {
    const athlete = await this.fetchAthleteRecord(credential);
    return {
      athleteId: credential.athleteId,
      name: athleteDisplayName(athlete, credential.athleteId),
      athlete,
    };
  }

  async fetchAthlete(
    credential: IntervalsCredential,
  ): Promise<IntervalsAthleteRecord> {
    return this.fetchAthleteRecord(credential);
  }

  async fetchWellness(
    credential: IntervalsCredential,
    oldest: string,
  ): Promise<readonly unknown[]> {
    const response = await this.request(
      `/api/v1/athlete/${encodeURIComponent(credential.athleteId)}/wellness?oldest=${encodeURIComponent(oldest)}`,
      credential,
    );
    return this.requireArray(response);
  }

  async fetchActivities(
    credential: IntervalsCredential,
    oldest: string,
  ): Promise<readonly unknown[]> {
    const response = await this.request(
      `/api/v1/athlete/${encodeURIComponent(credential.athleteId)}/activities?oldest=${encodeURIComponent(oldest)}`,
      credential,
    );
    return this.requireArray(response);
  }

  async fetchEvents(
    credential: IntervalsCredential,
    oldest: string,
    newest: string,
  ): Promise<readonly unknown[]> {
    const response = await this.request(
      `/api/v1/athlete/${encodeURIComponent(credential.athleteId)}/events?oldest=${encodeURIComponent(oldest)}&newest=${encodeURIComponent(newest)}`,
      credential,
    );
    return this.requireArray(response);
  }

  async fetchGear(
    credential: IntervalsCredential,
  ): Promise<readonly Readonly<Record<string, unknown>>[] | null> {
    const response = await this.request(
      `/api/v1/athlete/${encodeURIComponent(credential.athleteId)}/gear`,
      credential,
    );
    if (response.status !== 200) {
      return null;
    }
    if (!Array.isArray(response.data)) {
      return null;
    }
    return response.data.filter(
      (item): item is Record<string, unknown> => isRecord(item),
    );
  }

  async fetchActivityIntervals(
    credential: IntervalsCredential,
    activityId: string,
  ): Promise<IntervalsActivityIntervals> {
    const response = await this.request(
      `/api/v1/activity/${encodeURIComponent(activityId)}/intervals`,
      credential,
    );
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 404
    ) {
      throw new IntervalsInvalidCredentialsError();
    }
    if (response.status !== 200 || !isRecord(response.data)) {
      throw new IntervalsUpstreamError();
    }
    // Forma segura ante arrays ausentes: lista vacía, nunca error de vista.
    const intervals = Array.isArray(response.data.icu_intervals)
      ? response.data.icu_intervals
      : [];
    const groups = Array.isArray(response.data.icu_groups)
      ? response.data.icu_groups
      : [];
    return { activityId, intervals, groups };
  }

  async fetchActivityBestEfforts(
    credential: IntervalsCredential,
    activityId: string,
  ): Promise<readonly Readonly<Record<string, unknown>>[] | null> {
    const response = await this.request(
      `/api/v1/activity/${encodeURIComponent(activityId)}/best-efforts?stream=distance&distance=1000`,
      credential,
    );
    if (response.status !== 200 || !isRecord(response.data)) {
      return null;
    }
    const efforts = response.data.efforts;
    if (!Array.isArray(efforts)) {
      return null;
    }
    return efforts.filter(
      (item): item is Record<string, unknown> => isRecord(item),
    );
  }

  async fetchAthletePowerCurves(
    credential: IntervalsCredential,
  ): Promise<Readonly<Record<string, unknown>> | null> {
    const response = await this.request(
      `/api/v1/athlete/${encodeURIComponent(credential.athleteId)}/power-curves.json?type=Ride`,
      credential,
    );
    if (response.status !== 200 || !isRecord(response.data)) {
      return null;
    }
    return response.data;
  }

  async fetchActivityStreams(
    credential: IntervalsCredential,
    activityId: string,
  ): Promise<readonly IntervalsRawActivityStream[]> {
    const response = await this.request(
      `/api/v1/activity/${encodeURIComponent(activityId)}/streams.json`,
      credential,
    );
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 404
    ) {
      throw new IntervalsInvalidCredentialsError();
    }
    if (response.status !== 200 || !Array.isArray(response.data)) {
      throw new IntervalsUpstreamError();
    }
    // Solo `{type, data}`: el resto de claves del upstream (name, data2,
    // anomalies, custom, ...) nunca sale del cliente. La allowlist por
    // tipo (fuera `latlng`) la aplica application.
    const streams: IntervalsRawActivityStream[] = [];
    for (const item of response.data) {
      if (
        isRecord(item) &&
        typeof item.type === "string" &&
        Array.isArray(item.data)
      ) {
        streams.push({ type: item.type, data: item.data });
      }
    }
    return streams;
  }

  private async fetchAthleteRecord(
    credential: IntervalsCredential,
  ): Promise<IntervalsAthleteRecord> {
    const response = await this.request(
      `/api/v1/athlete/${encodeURIComponent(credential.athleteId)}`,
      credential,
    );
    if (response.status === 200) {
      if (!isRecord(response.data)) {
        throw new IntervalsUpstreamError();
      }
      return response.data;
    }
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 404
    ) {
      throw new IntervalsInvalidCredentialsError();
    }
    throw new IntervalsUpstreamError();
  }

  private requireArray(response: UpstreamResponse): readonly unknown[] {
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 404
    ) {
      throw new IntervalsInvalidCredentialsError();
    }
    if (response.status !== 200 || !Array.isArray(response.data)) {
      throw new IntervalsUpstreamError();
    }
    return response.data;
  }

  private async request(
    path: string,
    credential: IntervalsCredential,
  ): Promise<UpstreamResponse> {
    const authorization = `Basic ${Buffer.from(
      `API_KEY:${credential.apiKey}`,
      "utf8",
    ).toString("base64")}`;

    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method: "GET",
        headers: {
          Authorization: authorization,
          Accept: "application/json",
          "User-Agent": BROWSER_USER_AGENT,
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      // Red caída, timeout (AbortSignal) o DNS: nunca propagar el detalle.
      throw new IntervalsUpstreamError();
    }

    if (response.status !== 200) {
      return { status: response.status, data: null };
    }

    let data: unknown;
    try {
      data = (await response.json()) as unknown;
    } catch {
      throw new IntervalsUpstreamError();
    }
    return { status: response.status, data };
  }
}

export function createIntervalsApiClient(
  options: IntervalsClientOptions = {},
): IntervalsApiClient {
  return new IntervalsApiClient(options);
}
