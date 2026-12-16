import { AppError, UnauthorizedError } from "@/server/domain/errors";
import {
  IntervalsAthleteAlreadyLinkedError,
  IntervalsInvalidCredentialsError,
  IntervalsInvalidRequestError,
  IntervalsNotConnectedError,
  IntervalsUnavailableError,
  IntervalsUpstreamError,
  isIntervalsError,
} from "@/server/domain/intervals";
import type { ActiveActor } from "@/server/domain/user";
import type { IntervalsUseCases } from "@/server/application/intervals/intervals-use-cases";
import { jsonResult, type HttpResult } from "../problem";

/**
 * Adaptador HTTP de Intervals (espejo de Kubios): la identidad llega ya
 * resuelta por composition (`resolveActor`: sesión verificada + rol) y
 * este handler solo traduce petición/sesión a casos de uso y errores
 * tipados a las formas EXACTAS de la spec Fase 2:
 *
 *   connect:  200 {ok:true, athleteId, name}
 *             401 {ok:false, error:'invalid_credentials'}
 *             409 {ok:false, error:'athlete_already_linked'}
 *             400 {ok:false, error:'invalid_request'}
 *             502 {ok:false, error:'upstream_error'}
 *             503 {ok:false, error:'unavailable'}
 *   me:       200 {connected:true, athleteId} | {connected:false}
 *             401 {error:'unauthorized'} / 503 {error:'unavailable'}
 *   overview: 200 {athlete, wellness, activities, plannedEvents, extras, source}
 *             409 {error:'not_connected'}
 *             401/502/503 con {error:...} análogo
 *   activity-intervals: 200 {activityId, intervals, groups} (passthrough
 *             redactado de GET /activity/{id}/intervals; sin apiKey jamás)
 *             400 {error:'invalid_request'} (sin `id`)
 *             409 {error:'not_connected'} / 401/502/503 análogos
 *   power-curves: 200 {curves:[...]} (procesado en application desde
 *             GET /athlete/{id}/power-curves.json?type=Ride; null -> [])
 *             409 {error:'not_connected'} / 401/502/503 análogos
 *   activity-streams: 200 {activityId, activityType, streams,
 *             sourceCount, sampledCount} (allowlist + muestreo en
 *             application; jamás `latlng`)
 *             400 {error:'invalid_request'} (sin `id`)
 *             409 {error:'not_connected'} / 401/502/503 análogos
 *
 * La apiKey de entrada jamás se ecoa en ninguna respuesta.
 */

export interface IntervalsHttpHandlersDeps {
  readonly useCases: IntervalsUseCases;
  readonly resolveActor: (token: string) => Promise<ActiveActor>;
}

export interface IntervalsHttpHandlers {
  connect(input: {
    token: string | undefined;
    body: unknown;
  }): Promise<HttpResult>;
  me(input: { token: string | undefined }): Promise<HttpResult>;
  overview(input: {
    token: string | undefined;
    athleteId: string | null;
  }): Promise<HttpResult>;
  activityIntervals(input: {
    token: string | undefined;
    activityId: string | null;
  }): Promise<HttpResult>;
  powerCurves(input: { token: string | undefined }): Promise<HttpResult>;
  activityStreams(input: {
    token: string | undefined;
    activityId: string | null;
    types: string | null;
  }): Promise<HttpResult>;
}

/** Parsea `Authorization: Bearer <token>` (esquema insensible a mayúsculas). */
export function parseBearerToken(
  authorization: string | null | undefined,
): string | null {
  if (typeof authorization !== "string") {
    return null;
  }
  const match = /^Bearer[ \t]+(\S+)$/i.exec(authorization.trim());
  return match?.[1] ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ErrorShape = "connect" | "plain";

function errorResult(error: unknown, shape: ErrorShape): HttpResult {
  const bodyFor = (code: string): unknown =>
    shape === "connect" ? { ok: false, error: code } : { error: code };

  if (error instanceof IntervalsInvalidCredentialsError) {
    return jsonResult(401, bodyFor("invalid_credentials"));
  }
  if (error instanceof IntervalsAthleteAlreadyLinkedError) {
    return jsonResult(409, bodyFor("athlete_already_linked"));
  }
  if (error instanceof IntervalsInvalidRequestError) {
    return jsonResult(400, bodyFor("invalid_request"));
  }
  if (error instanceof IntervalsNotConnectedError) {
    return jsonResult(409, bodyFor("not_connected"));
  }
  if (error instanceof IntervalsUpstreamError) {
    return jsonResult(502, bodyFor("upstream_error"));
  }
  if (error instanceof IntervalsUnavailableError) {
    return jsonResult(503, bodyFor("unavailable"));
  }
  if (isIntervalsError(error)) {
    return jsonResult(error.statusCode, bodyFor(error.code));
  }
  if (error instanceof AppError) {
    // Sesión (401), privacidad (403) o config del runtime (503) ya
    // resueltas por composition con mensajes genéricos del dominio.
    if (error.code === "PRIVACY_ACTION_REQUIRED") {
      return jsonResult(403, {
        error: { code: error.code, message: error.message },
      });
    }
    const code =
      error.statusCode === 401
        ? "unauthorized"
        : error.statusCode === 503
          ? "unavailable"
          : "invalid_request";
    return jsonResult(error.statusCode, bodyFor(code));
  }
  // Fallo inesperado: cerrado y sin detalle (nunca ecoar payloads/secretos).
  return jsonResult(503, bodyFor("unavailable"));
}

async function requireActor(
  deps: IntervalsHttpHandlersDeps,
  token: string | undefined,
): Promise<ActiveActor> {
  if (token === undefined || token.length === 0) {
    // Sin Bearer ni cookie de sesión no hay identidad: 401 controlado.
    throw new UnauthorizedError();
  }
  return deps.resolveActor(token);
}

export function createIntervalsHttpHandlers(
  deps: IntervalsHttpHandlersDeps,
): IntervalsHttpHandlers {
  return {
    async connect(input) {
      try {
        const actor = await requireActor(deps, input.token);
        if (!isRecord(input.body)) {
          throw new IntervalsInvalidRequestError();
        }
        const athleteId =
          typeof input.body.athleteId === "string"
            ? input.body.athleteId
            : "";
        const apiKey =
          typeof input.body.apiKey === "string" ? input.body.apiKey : "";
        const result = await deps.useCases.connect(actor, {
          athleteId,
          apiKey,
        });
        return jsonResult(200, {
          ok: true,
          athleteId: result.athleteId,
          name: result.name,
        });
      } catch (error) {
        return errorResult(error, "connect");
      }
    },

    async me(input) {
      try {
        const actor = await requireActor(deps, input.token);
        const state = await deps.useCases.getConnectionState(actor);
        return jsonResult(
          200,
          state.connected
            ? { connected: true, athleteId: state.athleteId }
            : { connected: false },
        );
      } catch (error) {
        return errorResult(error, "plain");
      }
    },

    async overview(input) {
      try {
        const actor = await requireActor(deps, input.token);
        const overview = await deps.useCases.getOverview(actor, {
          athleteId: input.athleteId,
        });
        return jsonResult(200, overview);
      } catch (error) {
        return errorResult(error, "plain");
      }
    },

    async activityIntervals(input) {
      try {
        const actor = await requireActor(deps, input.token);
        const result = await deps.useCases.getActivityIntervals(
          actor,
          input.activityId ?? "",
        );
        return jsonResult(200, result);
      } catch (error) {
        return errorResult(error, "plain");
      }
    },

    async powerCurves(input) {
      try {
        const actor = await requireActor(deps, input.token);
        const result = await deps.useCases.getPowerCurves(actor);
        return jsonResult(200, result);
      } catch (error) {
        return errorResult(error, "plain");
      }
    },

    async activityStreams(input) {
      try {
        const actor = await requireActor(deps, input.token);
        const result = await deps.useCases.getActivityStreams(
          actor,
          input.activityId ?? "",
          { types: input.types },
        );
        return jsonResult(200, result);
      } catch (error) {
        return errorResult(error, "plain");
      }
    },
  };
}
