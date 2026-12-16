import "server-only";

import {
  decryptKubiosToken,
  encryptKubiosToken,
  KUBIOS_ENCRYPTION_KEY_ENV,
  type KubiosCryptoEnv,
} from "@/lib/kubios-crypto";
import { KubiosAuthError } from "@/lib/kubios-authz";
import {
  ServiceUnavailableError,
  UnauthorizedError,
  isAppError,
} from "@/server/domain/errors";
import type { IntervalsCredential } from "@/server/domain/intervals";
import { assertPrivacyAcknowledged } from "@/server/domain/privacy";
import { toActiveActor } from "@/server/domain/session";
import type { ActiveActor } from "@/server/domain/user";
import {
  createIntervalsUseCases,
  type IntervalsCredentialCipher,
  type IntervalsUseCases,
} from "@/server/application/intervals/intervals-use-cases";
import { createIntervalsApiClient } from "@/server/infrastructure/intervals/intervals-client";
import { createIntervalsConnectionRepository } from "@/server/infrastructure/intervals/intervals-connection-repository";
import {
  createIntervalsHttpHandlers,
  type IntervalsHttpHandlers,
} from "@/server/http/handlers/intervals";
import type { ServerApplication } from "./container";
import { getServerRuntime } from "./runtime";
import { createKubiosRpcClient } from "./kubios-runtime";

/**
 * Composición de Intervals, espejo de Kubios:
 *
 * - La identidad se resuelve como en `kubios-runtime` /
 *   `kubios-admin-runtime`: `getServerRuntime().useCases.auth.getSession`
 *   recarga usuario y rol desde la base en cada petición; después se
 *   exige el reconocimiento de privacidad y se deriva el `ActiveActor`
 *   (userId + rol salen de la sesión verificada, nunca del cliente).
 * - La persistencia usa el cliente service-role de Kubios
 *   (`createKubiosRpcClient`, `db.schema = 'public'`) y RPCs públicas
 *   sobre `intervals_private.user_integrations`; el esquema privado no
 *   se expone por REST (ver adaptador en infrastructure).
 * - La credencial se cifra con kubios-crypto (purpose `token`), ligada
 *   al userId de la sesión (teamId) y al atleta (memberId). Sin
 *   `KUBIOS_ENCRYPTION_KEY_V1` en el entorno, cifrar/descifrar falla y
 *   los casos de uso lo traducen a un 503 controlado (`unavailable`).
 */

export type IntervalsEnv = Record<string, string | undefined>;

export interface IntervalsRuntimeDeps {
  readonly getRuntime?: () => Promise<ServerApplication>;
  readonly env?: IntervalsEnv;
  readonly now?: () => Date;
}

function trimmedEnvValue(
  env: IntervalsEnv,
  name: string,
): string | null {
  const value = env[name];
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function envDemoCredential(env: IntervalsEnv): IntervalsCredential | null {
  const athleteId = trimmedEnvValue(env, "INTERVALS_API_ID");
  const apiKey = trimmedEnvValue(env, "INTERVALS_API_KEY");
  if (athleteId === null || apiKey === null) {
    return null;
  }
  return { athleteId, apiKey };
}

/**
 * Cifrado con kubios-crypto ligado a (userId, athleteId). El fallo por
 * clave ausente/inválida lo mapea la capa application a 503.
 */
export function createIntervalsCredentialCipher(
  env: KubiosCryptoEnv = process.env,
): IntervalsCredentialCipher {
  return {
    encrypt(plaintext, scope) {
      if (trimmedEnvValue(env, KUBIOS_ENCRYPTION_KEY_ENV) === null) {
        throw new Error("intervals encryption key missing");
      }
      return encryptKubiosToken(
        plaintext,
        { teamId: scope.userId, memberId: scope.athleteId },
        { env },
      );
    },
    decrypt(envelope, scope) {
      if (trimmedEnvValue(env, KUBIOS_ENCRYPTION_KEY_ENV) === null) {
        throw new Error("intervals encryption key missing");
      }
      return decryptKubiosToken(
        envelope,
        { teamId: scope.userId, memberId: scope.athleteId },
        { env },
      );
    },
  };
}

/** Dependencias inyectables; por defecto, runtime real y `process.env`. */
export interface IntervalsActorDeps {
  readonly getRuntime?: () => Promise<ServerApplication>;
}

/**
 * Resuelve el actor (identidad + rol) desde el token de sesión, igual
 * que `resolveKubiosRequestIdentity`: sin token -> 401 sin construir el
 * runtime; con token -> sesión recargada, privacidad exigida y actor.
 * Errores de kubios-authz se traducen a AppError del dominio.
 */
export async function resolveIntervalsActor(
  sessionToken: string | null | undefined,
  deps: IntervalsActorDeps = {},
): Promise<ActiveActor> {
  if (typeof sessionToken !== "string" || sessionToken.length === 0) {
    throw new UnauthorizedError();
  }

  const getRuntime = deps.getRuntime ?? getServerRuntime;

  try {
    const application = await getRuntime();
    const session = await application.useCases.auth.getSession(sessionToken);
    if (!session) {
      throw new UnauthorizedError();
    }
    assertPrivacyAcknowledged(session);
    return toActiveActor(session);
  } catch (error) {
    if (isAppError(error)) {
      throw error;
    }
    if (error instanceof KubiosAuthError && error.status === 401) {
      throw new UnauthorizedError();
    }
    throw new ServiceUnavailableError(
      "El servicio de identidad no está disponible",
    );
  }
}

export function createIntervalsUseCasesFromEnvironment(
  env: IntervalsEnv = process.env,
  now?: () => Date,
): IntervalsUseCases {
  return createIntervalsUseCases({
    gateway: createIntervalsApiClient(),
    connections: createIntervalsConnectionRepository({
      // Mismo cliente service-role que Kubios (schema public + RPCs).
      createRpcClient: () => createKubiosRpcClient(env),
    }),
    cipher: createIntervalsCredentialCipher(env),
    envCredential: () => envDemoCredential(env),
    ...(now === undefined ? {} : { now }),
  });
}

export function createIntervalsHandlers(
  deps: IntervalsRuntimeDeps = {},
): IntervalsHttpHandlers {
  const env = deps.env ?? process.env;
  return createIntervalsHttpHandlers({
    useCases: createIntervalsUseCasesFromEnvironment(env, deps.now),
    resolveActor: (token) =>
      resolveIntervalsActor(token, {
        ...(deps.getRuntime === undefined
          ? {}
          : { getRuntime: deps.getRuntime }),
      }),
  });
}
