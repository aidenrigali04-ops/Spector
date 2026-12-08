import { handleE2eRequest } from "@/server/docs/e2e-data";

/**
 * Test data for Docs' browser tests: a 404 anywhere but the local database on this computer (see
 * `server/docs/e2e-data.ts`). A POST of { op, ... } plants or reads what a test needs.
 */
export async function POST(request: Request) {
  return handleE2eRequest(request);
}

/** Anything else Next would answer with a 405 says the route exists: a plain 404 instead. */
const notFound = () => new Response(null, { status: 404 });
export const GET = notFound;
export const HEAD = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const OPTIONS = notFound;
