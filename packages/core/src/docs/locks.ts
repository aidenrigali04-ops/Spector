/*
 * One editor at a time: a document's lease, as the editor keeps it. The lease is free 60 seconds after its last
 * heartbeat; the editor holding it renews every 20 seconds, and every editor polls every 10 (for a free lease, or
 * for someone asking to edit) until Messages brings realtime. The database's literals name this file
 * (supabase/migrations/20261224000300_document_locks.sql): change them together.
 */

/** A lease lapses this long after its holder's last heartbeat. */
export const LOCK_LEASE_MS = 60_000;
/** How often the editor holding a lease renews it. */
export const LOCK_RENEW_MS = 20_000;
/** How often an editor asks about the lease: a reader whether it's free, the holder whether someone asks. */
export const LOCK_POLL_MS = 10_000;

/** Whether a lease whose last heartbeat was `heartbeat` is still someone's at `now`. */
export function leaseLive(heartbeat: Date | string, now: Date): boolean {
  const at = typeof heartbeat === "string" ? Date.parse(heartbeat) : heartbeat.getTime();
  return Number.isFinite(at) && now.getTime() - at < LOCK_LEASE_MS;
}

/**
 * Whether the holder renews on the poll at `now`, having last renewed at `lastRenewed` (both in milliseconds): on
 * every second poll, give or take half a poll for timers that fire a little early or late.
 */
export function renewDue(lastRenewed: number, now: number): boolean {
  return now - lastRenewed >= LOCK_RENEW_MS - LOCK_POLL_MS / 2;
}
