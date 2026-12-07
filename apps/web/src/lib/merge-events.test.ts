import { RunEvent, type RunEventInput } from "@spector/core";
import { describe, expect, it } from "vitest";
import { mergeEvents } from "./merge-events";

const ev = (seq: number, input: RunEventInput = { type: "step_started", step: "look_up" }): RunEvent =>
  RunEvent.parse({ ...input, runId: "r1", seq, at: new Date(seq * 1000).toISOString() });

const seqs = (events: readonly RunEvent[]) => events.map((e) => e.seq);

describe("mergeEvents", () => {
  it("dedupes by seq", () => {
    const existing = [ev(0), ev(1), ev(2)];
    const merged = mergeEvents(existing, [ev(1), ev(2), ev(3)]);
    expect(seqs(merged)).toEqual([0, 1, 2, 3]);
  });

  it("dedupes within one incoming batch", () => {
    expect(seqs(mergeEvents([], [ev(4), ev(4), ev(5)]))).toEqual([4, 5]);
  });

  it("keeps the event it already has when a seq repeats", () => {
    const first = ev(1, { type: "citation_extracted", citationId: "c1", rawText: "347 U.S. 483" });
    const replay = ev(1, { type: "citation_extracted", citationId: "c1", rawText: "a later copy" });
    const merged = mergeEvents([ev(0), first], [replay]);
    expect(merged[1]).toBe(first);
  });

  it("keeps seq order across out-of-order batches", () => {
    let events: RunEvent[] = [];
    events = mergeEvents(events, [ev(4), ev(5), ev(6), ev(7)]);
    events = mergeEvents(events, [ev(0), ev(1), ev(2), ev(3)]);
    events = mergeEvents(events, [ev(9), ev(8)]);
    expect(seqs(events)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("tolerates gaps and never waits for a missing seq", () => {
    const merged = mergeEvents([ev(0), ev(1)], [ev(3), ev(4)]);
    expect(seqs(merged)).toEqual([0, 1, 3, 4]);
  });

  it("rebuilds the same log when a refresh replays the stream from the start", () => {
    const before = mergeEvents([], [ev(0), ev(1), ev(2), ev(3)]);
    const afterRefresh = mergeEvents(before, [ev(0), ev(1), ev(2), ev(3), ev(4)]);
    expect(seqs(afterRefresh)).toEqual([0, 1, 2, 3, 4]);
  });

  it("returns the existing array when nothing new arrived, so React can skip a render", () => {
    const existing = [ev(0), ev(1)];
    expect(mergeEvents(existing, [ev(1)])).toBe(existing);
    expect(mergeEvents(existing, [])).toBe(existing);
  });

  it("does not change its inputs", () => {
    const existing = [ev(2)];
    const incoming = [ev(1)];
    mergeEvents(existing, incoming);
    expect(seqs(existing)).toEqual([2]);
    expect(seqs(incoming)).toEqual([1]);
  });
});
