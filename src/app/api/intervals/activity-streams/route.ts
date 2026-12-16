import { type NextRequest } from "next/server";

import { parseBearerToken } from "@/server/http/handlers/intervals";
import { createIntervalsHandlers } from "@/server/composition/intervals-runtime";
import {
  runApiRoute,
  sessionTokenFrom,
} from "@/server/http/next/route-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/intervals/activity-streams?id=<activityId>&types=time,watts,...
 *
 * Identidad: Bearer de sesión o cookie HttpOnly (patrón Kubios).
 * Credenciales: fila del usuario conectado; env-demo solo admin (igual
 * que en activity-intervals). Sin conexión -> 409 {error:'not_connected'}.
 * Sin `id` válido -> 400 {error:'invalid_request'}.
 * Respuesta 200: {activityId, activityType, streams, sourceCount,
 * sampledCount}; `types` se intersecta con la allowlist (jamás `latlng`)
 * y cada stream se muestrea a <=1500 puntos redondeados a 2 decimales.
 */
export async function GET(request: NextRequest) {
  return runApiRoute(request, async () =>
    createIntervalsHandlers().activityStreams({
      token:
        parseBearerToken(request.headers.get("authorization")) ??
        sessionTokenFrom(request),
      activityId: request.nextUrl.searchParams.get("id"),
      types: request.nextUrl.searchParams.get("types"),
    }),
  );
}
