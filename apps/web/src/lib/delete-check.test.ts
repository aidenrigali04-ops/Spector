import { describe, expect, it, vi } from "vitest";
import { DELETE_RUNNING_COPY, DELETE_UNAVAILABLE_COPY, deleteCheckRequest } from "./delete-check";

const answer = (status: number, body?: unknown) =>
  vi.fn(async () => (status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body ?? {}), { status })));

describe("deleteCheckRequest", () => {
  it("sends DELETE to the check's address and is done on 204", async () => {
    const fetchImpl = answer(204);
    expect(await deleteCheckRequest("run 1", { fetch: fetchImpl })).toEqual({ kind: "deleted" });
    expect(fetchImpl).toHaveBeenCalledWith("/api/checks/run%201", { method: "DELETE" });
  });

  it("treats a check that is already gone (404) as deleted", async () => {
    expect(await deleteCheckRequest("r", { fetch: answer(404, { error: "This check wasn't found." }) })).toEqual({ kind: "deleted" });
  });

  it("says a running check must be stopped first, with no retry", async () => {
    expect(await deleteCheckRequest("r", { fetch: answer(409, { error: "x" }) })).toEqual({
      kind: "failed",
      message: "This check is still running. Stop it first.",
      retry: false,
    });
    expect(DELETE_RUNNING_COPY).toBe("This check is still running. Stop it first.");
  });

  it("says it couldn't delete right now on 503, with a retry", async () => {
    expect(await deleteCheckRequest("r", { fetch: answer(503, { error: "x" }) })).toEqual({
      kind: "failed",
      message: "Spector couldn't delete this check right now. Please try again.",
      retry: true,
    });
    expect(DELETE_UNAVAILABLE_COPY).toBe("Spector couldn't delete this check right now. Please try again.");
  });

  it("treats any other answer, or no connection, the same as 503", async () => {
    expect(await deleteCheckRequest("r", { fetch: answer(500) })).toMatchObject({ kind: "failed", retry: true });
    expect(await deleteCheckRequest("r", { fetch: vi.fn(async () => Promise.reject(new TypeError("offline"))) })).toMatchObject({
      kind: "failed",
      retry: true,
    });
  });
});
