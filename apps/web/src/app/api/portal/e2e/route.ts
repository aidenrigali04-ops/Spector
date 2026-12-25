import { handlePortalE2e } from "@/server/portal/e2e-data";

/** Test data for the client portal's browser tests: a 404 anywhere but the local test server (see server/portal/e2e-data.ts). */
export async function POST(request: Request) {
  return handlePortalE2e(request);
}

const notFound = () => new Response(null, { status: 404 });
export const GET = notFound;
export const HEAD = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const OPTIONS = notFound;
