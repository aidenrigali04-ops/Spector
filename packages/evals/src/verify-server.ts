import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const VERIFY_DIR = fileURLToPath(new URL("../../../services/verify/", import.meta.url));
const STARTUP_TIMEOUT_MS = 60_000;

export interface VerifyServer {
  url: string;
  /** Stops the service if this process started it; a no-op for one given by SPECTOR_VERIFY_URL. */
  stop(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function healthy(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2_000) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * The real verify service for an eval run. Uses SPECTOR_VERIFY_URL when it is set; otherwise starts
 * `uv run uvicorn spector_verify.app:app` on a free local port (with no key, as in development) and waits
 * for `/health`. `uv` is taken from UV_BIN, else PATH.
 */
export async function startVerifyServer(env: Record<string, string | undefined> = process.env): Promise<VerifyServer> {
  const given = env.SPECTOR_VERIFY_URL?.trim();
  if (given) return { url: given.replace(/\/+$/, ""), stop: async () => undefined };

  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const uv = env.UV_BIN?.trim() || "uv";
  const childEnv: NodeJS.ProcessEnv = { ...process.env, SPECTOR_ENV: "development" };
  delete childEnv.SPECTOR_VERIFY_KEY;
  const child: ChildProcess = spawn(
    uv,
    ["run", "--frozen", "uvicorn", "spector_verify.app:app", "--host", "127.0.0.1", "--port", String(port), "--log-level", "warning"],
    { cwd: VERIFY_DIR, env: childEnv, stdio: ["ignore", "ignore", "pipe"] },
  );
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-4_000);
  });
  let exited: string | null = null;
  child.on("error", (err) => {
    exited = (err as NodeJS.ErrnoException).code === "ENOENT" ? `"${uv}" was not found: install uv or set UV_BIN` : err.message;
  });
  child.on("exit", (code) => {
    exited ??= `exited with code ${code}`;
  });

  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGTERM");
    for (let i = 0; i < 50 && child.exitCode === null && child.signalCode === null; i++) await sleep(100);
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  };

  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited) throw new Error(`The verify service did not start: ${exited}\n${stderr}`);
    if (await healthy(url)) return { url, stop };
    await sleep(300);
  }
  await stop();
  throw new Error(`The verify service did not answer /health within ${STARTUP_TIMEOUT_MS / 1000}s.\n${stderr}`);
}
