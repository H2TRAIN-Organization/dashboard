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
 * GET /api/intervals/overview[?athleteId=...]
 *
 * Identidad: Bearer de sesión o cookie HttpOnly (patrón Kubios).
 * `athleteId` solo lo usa un admin para leer la conexión de ese atleta
 * (aunque sea de otro usuario); para el resto se ignora.
 */
export async function GET(request: NextRequest) {
  return runApiRoute(request, async () =>
    createIntervalsHandlers().overview({
      token:
        parseBearerToken(request.headers.get("authorization")) ??
        sessionTokenFrom(request),
      athleteId: request.nextUrl.searchParams.get("athleteId"),
    }),
  );
}
