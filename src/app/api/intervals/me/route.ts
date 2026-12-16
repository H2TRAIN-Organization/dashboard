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
 * GET /api/intervals/me
 *
 * Identidad: Bearer de sesión o cookie HttpOnly (patrón Kubios).
 * La conexión se lee de BBDD (`intervals_private.user_integrations`
 * vía RPC pública), nunca de una cookie.
 */
export async function GET(request: NextRequest) {
  return runApiRoute(request, async () =>
    createIntervalsHandlers().me({
      token:
        parseBearerToken(request.headers.get("authorization")) ??
        sessionTokenFrom(request),
    }),
  );
}
