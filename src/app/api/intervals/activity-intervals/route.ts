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
 * GET /api/intervals/activity-intervals?id=<activityId>
 *
 * Identidad: Bearer de sesión o cookie HttpOnly (patrón Kubios).
 * Credenciales: fila del usuario conectado; env-demo solo admin (igual
 * que en overview). Sin conexión -> 409 {error:'not_connected'}.
 * Respuesta 200: {activityId, intervals, groups} passthrough redactado
 * de GET /activity/{id}/intervals de Intervals.icu.
 */
export async function GET(request: NextRequest) {
  return runApiRoute(request, async () =>
    createIntervalsHandlers().activityIntervals({
      token:
        parseBearerToken(request.headers.get("authorization")) ??
        sessionTokenFrom(request),
      activityId: request.nextUrl.searchParams.get("id"),
    }),
  );
}
