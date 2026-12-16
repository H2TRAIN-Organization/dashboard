import { type NextRequest } from "next/server";

import { parseBearerToken } from "@/server/http/handlers/intervals";
import { createIntervalsHandlers } from "@/server/composition/intervals-runtime";
import {
  readJsonBody,
  runApiRoute,
  sessionTokenFrom,
} from "@/server/http/next/route-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/intervals/connect
 *
 * Identidad: `Authorization: Bearer <token de sesión>` si viene; si no,
 * la cookie HttpOnly de sesión (mismo patrón que /api/kubios/me, que usa
 * la cookie). Body JSON {athleteId, apiKey}; la clave jamás se ecoa.
 */
export async function POST(request: NextRequest) {
  return runApiRoute(request, async () =>
    createIntervalsHandlers().connect({
      token:
        parseBearerToken(request.headers.get("authorization")) ??
        sessionTokenFrom(request),
      body: await readJsonBody(request),
    }),
  );
}
