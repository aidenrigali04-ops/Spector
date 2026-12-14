import { handleCrmE2eRequest } from "@/server/crm/e2e-data";

/**
 * Test data for the acceptance list's browser tests: a 404 anywhere but the local database on this computer, on a
 * server Playwright started (see `server/crm/e2e-data.ts`). A POST of { op, ... } plants, signs in or reads.
 */
export async function POST(request: Request) {
  return handleCrmE2eRequest(request);
}

/** Anything else Next would answer with a 405 says the route exists: a plain 404 instead. */
const notFound = () => new Response(null, { status: 404 });
export const GET = notFound;
export const HEAD = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const OPTIONS = notFound;
