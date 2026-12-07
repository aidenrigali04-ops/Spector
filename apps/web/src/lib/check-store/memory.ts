import "server-only";
import { listLimit, type CheckRecord } from "@/lib/check-record";
import { maySettle, visibleTo, type CheckStore } from "./index";
import { assertReownable } from "./owner";

/** A check store in memory, for tests. */
export function memoryCheckStore(): CheckStore {
  const rows = new Map<string, CheckRecord>();
  const copy = (r: CheckRecord): CheckRecord => ({ ...r, counts: r.counts ? { ...r.counts } : null });
  return {
    async add(c) {
      if (rows.has(c.id)) return;
      rows.set(c.id, { ...c, state: "running", finishedAt: null, counts: null, summary: null });
    },
    async get(id, viewer) {
      const r = rows.get(id);
      return r && visibleTo(r, viewer) ? copy(r) : null;
    },
    async list(opts) {
      return [...rows.values()]
        .filter((r) => visibleTo(r, opts?.viewer))
        .reverse()
        .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))
        .slice(0, listLimit(opts?.limit))
        .map(copy);
    },
    async settle(id, s) {
      const r = rows.get(id);
      if (!r || !maySettle(r, s)) return false;
      const finishedAt = s.gone ? null : s.finishedAt;
      rows.set(id, { ...r, state: s.state, finishedAt, counts: { ...s.counts }, summary: s.summary });
      return true;
    },
    async reown(from, to) {
      assertReownable(from, to);
      let moved = 0;
      for (const [id, r] of rows) {
        if (r.ownerId !== from) continue;
        rows.set(id, { ...r, ownerId: to });
        moved += 1;
      }
      return moved;
    },
    async delete(id) {
      return rows.delete(id);
    },
    async listFinishedBefore(iso) {
      return [...rows.values()].filter((r) => r.state !== "running" && (r.finishedAt ?? r.startedAt) < iso).map((r) => r.id);
    },
    async listRunningBefore(iso) {
      return [...rows.values()].filter((r) => r.state === "running" && r.startedAt < iso).map((r) => r.id);
    },
  };
}
