import { handleWorkflowE2eRequest } from "@/server/workflows/e2e-data";

/**
 * Test data for the recovery list's browser test: a 404 anywhere but the local database on this computer, on a
 * server Playwright started (see `server/workflows/e2e-data.ts`).
 */
export async function POST(request: Request) {
  return handleWorkflowE2eRequest(request);
}

/** Anything else Next would answer with a 405 says the route exists: a plain 404 instead. */
const notFound = () => new Response(null, { status: 404 });
export const GET = notFound;
export const HEAD = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const OPTIONS = notFound;
