/**
 * A database URL read the way postgres.js reads it (4.2: `parseUrl`/`hosts`), so a decision about "where does this
 * connect" (TLS, the test suite's guard) is made about the host postgres.js will really use. No Node imports: the
 * web app's env checks use it too. Error messages never repeat the URL (it holds a password).
 */

export interface DatabaseTarget {
  /** Lowercase, without IPv6 brackets. */
  host: string;
  /** From the URL; 5432 when it gives none. */
  port: number;
  /** The path's name, or the user's (postgres.js's default). */
  database: string;
  user: string;
  /** localhost, 127.0.0.1 or ::1. */
  local: boolean;
  /** A non-blank `sslmode`, checked against the known modes; null when the URL gives none. */
  sslmode: SslMode | null;
  /** A non-blank `sslrootcert` is given (a CA file, or `system`). */
  sslrootcert: boolean;
  /** The Supabase project this reaches (`db.<ref>.supabase.co`, or the pooler's `postgres.<ref>` user), if any. */
  supabaseRef: string | null;
}

export type SslMode = "disable" | "allow" | "prefer" | "require" | "verify-ca" | "verify-full";
const SSL_MODES = new Set<string>(["disable", "allow", "prefer", "require", "verify-ca", "verify-full"]);
/** Modes that may connect without TLS. */
const WEAK_SSL_MODES = new Set<string>(["disable", "allow", "prefer"]);

/**
 * Query parameters that would move the connection somewhere the URL's own host doesn't say (postgres.js takes
 * `?host=` over the authority; libpq-style tools read the rest), or set TLS in a form not checked here.
 */
const REFUSED_PARAMS = ["host", "hostaddr", "hostname", "port", "dbname", "service", "ssl"];

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export class DatabaseUrlError extends Error {
  override name = "DatabaseUrlError";
}

function decode(x: string): string {
  try {
    return decodeURIComponent(x);
  } catch {
    return x;
  }
}

/** Reads `url`, or throws `DatabaseUrlError` (never echoing it) for one this app won't connect to. */
export function databaseTarget(url: string): DatabaseTarget {
  const raw = url.trim();
  const scheme = /^postgres(ql)?:\/\//i.exec(raw);
  if (!scheme) throw new DatabaseUrlError("The database URL is not a postgres:// URL.");
  const rest = raw.slice(scheme[0].length);
  const end = rest.search(/[/?#]/);
  const authority = end === -1 ? rest : rest.slice(0, end);
  const at = authority.lastIndexOf("@");
  const userinfo = at === -1 ? "" : authority.slice(0, at);
  const hostPart = authority.slice(at + 1);
  let tail: URL;
  try {
    tail = new URL("postgres://x" + (end === -1 ? "" : rest.slice(end)));
  } catch {
    throw new DatabaseUrlError("The database URL could not be read.");
  }
  if (hostPart.includes(",")) throw new DatabaseUrlError("The database URL names more than one host.");
  const m = /^\[([^\]]+)\](?::(\d+))?$/.exec(hostPart) ?? /^([^:[\]]+)(?::(\d+))?$/.exec(hostPart);
  if (!m) throw new DatabaseUrlError("The database URL has no host this app can read.");
  for (const k of REFUSED_PARAMS) {
    if (tail.searchParams.has(k)) throw new DatabaseUrlError(`The database URL may not set "${k}" as a parameter.`);
  }
  const host = decode(m[1]!).toLowerCase();
  const port = m[2] ? Number(m[2]) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new DatabaseUrlError("The database URL's port is not one.");
  const colon = userinfo.indexOf(":");
  const user = decode(colon === -1 ? userinfo : userinfo.slice(0, colon));
  const database = decode(tail.pathname).replace(/^\//, "") || user;
  const modeRaw = tail.searchParams.get("sslmode")?.trim() ?? "";
  if (modeRaw && !SSL_MODES.has(modeRaw)) throw new DatabaseUrlError("The database URL's sslmode is not a known mode.");
  const local = LOCAL_HOSTS.has(host);
  if (!local && WEAK_SSL_MODES.has(modeRaw)) {
    throw new DatabaseUrlError("The database URL's sslmode allows a connection without TLS to a host off this computer.");
  }
  const ref = /^db\.([a-z0-9]+)\.supabase\.co$/.exec(host)?.[1] ?? /^postgres\.([a-z0-9]+)$/i.exec(user)?.[1]?.toLowerCase() ?? null;
  return {
    host,
    port,
    database,
    user,
    local,
    sslmode: modeRaw ? (modeRaw as SslMode) : null,
    sslrootcert: Boolean(tail.searchParams.get("sslrootcert")?.trim()),
    supabaseRef: ref,
  };
}

/** The two URLs reach the same database: the same host, port and name, or the same Supabase project. */
export function sameDatabase(a: DatabaseTarget, b: DatabaseTarget): boolean {
  if (a.supabaseRef && a.supabaseRef === b.supabaseRef) return true;
  return a.host === b.host && a.port === b.port && a.database === b.database;
}
