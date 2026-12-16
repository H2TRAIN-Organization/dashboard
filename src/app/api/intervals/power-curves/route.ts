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
 * GET /api/intervals/power-curves
 *
 * Identidad: Bearer de sesión o cookie HttpOnly (patrón Kubios).
 * Credenciales: fila del usuario conectado; env-demo solo admin (igual
 * que en activity-intervals). Sin conexión -> 409 {error:'not_connected'}.
 * Respuesta 200: {curves:[...]} procesado en application desde
 * GET /athlete/{id}/power-curves.json?type=Ride (null -> {curves:[]}).
 */
export async function GET(request: NextRequest) {
  return runApiRoute(request, async () =>
    createIntervalsHandlers().powerCurves({
      token:
        parseBearerToken(request.headers.get("authorization")) ??
        sessionTokenFrom(request),
    }),
  );
}
