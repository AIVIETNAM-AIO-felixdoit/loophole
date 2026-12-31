import { connection } from "next/server";
import { healthReport } from "@/app/api/health/report";

/** Returns only { ok, model, storage } as booleans. Configuration details stay in the server. */
export async function GET(): Promise<Response> {
  // Env is read per request; without this the handler would be prerendered at build time.
  await connection();
  return Response.json(healthReport(), { headers: { "Cache-Control": "no-store" } });
}
