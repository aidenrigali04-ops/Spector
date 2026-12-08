import { handleE2eRequest } from "@/server/docs/e2e-data";

/**
 * Test data for Docs' browser tests: a 404 anywhere but the local database on this computer (see
 * `server/docs/e2e-data.ts`). A POST of { op, ... } plants or reads what a test needs.
 */
export async function POST(request: Request) {
  return handleE2eRequest(request);
}
