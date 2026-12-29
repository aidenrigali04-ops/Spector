import { describe, expect, it } from "vitest";
import { howItHappened, isQuickNoteKind, lengthLabel, meetingsHref, meetingTerms, parseMeetingsAddress, videoService } from "./index";

describe("howItHappened", () => {
  it("says what the meeting's own medium says first", () => {
    expect(howItHappened({ medium: "phone", videoUrl: "https://acme.zoom.us/j/1", location: null })).toBe("Phone");
    expect(howItHappened({ medium: "in_person", videoUrl: null, location: null })).toBe("In person");
    expect(howItHappened({ medium: "video", videoUrl: null, location: null })).toBe("Video call");
  });
  it("names a video link's service, else goes by the place", () => {
    expect(howItHappened({ medium: null, videoUrl: "https://acme.zoom.us/j/123", location: "Room 4" })).toBe("Zoom");
    expect(howItHappened({ medium: null, videoUrl: "https://meet.google.com/abc-defg-hij", location: null })).toBe("Google Meet");
    expect(howItHappened({ medium: null, videoUrl: null, location: "Suffolk Superior Court" })).toBe("In person");
    // An invitation read from a file has its call as the place. A map isn't a call.
    expect(howItHappened({ medium: null, videoUrl: null, location: "https://us02web.zoom.us/j/123?pwd=x" })).toBe("Zoom");
    expect(howItHappened({ medium: null, videoUrl: null, location: "12 Mill Lane, or https://meet.google.com/abc-defg-hij" })).toBe("Google Meet");
    expect(howItHappened({ medium: null, videoUrl: null, location: "https://maps.example/12-mill-lane" })).toBe("In person");
    expect(howItHappened({ medium: null, videoUrl: null, location: null })).toBeNull();
  });
  it("doesn't take a look-alike host for a known service", () => {
    expect(videoService("https://zoom.us.example.com/j/1")).toBe("Video call");
    expect(videoService("https://teams.microsoft.com/l/meetup-join/1")).toBe("Teams");
    expect(videoService("not a link")).toBe("Video call");
  });
});

describe("lengthLabel", () => {
  it("says minutes, hours, or both", () => {
    expect(lengthLabel("2026-12-22T14:00:00Z", "2026-12-22T14:18:00Z")).toBe("18 min");
    expect(lengthLabel("2026-12-22T14:00:00Z", "2026-12-22T15:00:00Z")).toBe("1 hr");
    expect(lengthLabel("2026-12-22T14:00:00Z", "2026-12-22T15:30:00Z")).toBe("1 hr 30 min");
  });
});

describe("Home's address", () => {
  const MATTER = "5EED0000-0000-4000-8000-00000000A771";
  it("reads a folder and a search, and falls back to Home", () => {
    expect(parseMeetingsAddress({})).toEqual({ folder: { kind: "home" }, q: "" });
    expect(parseMeetingsAddress({ in: "shared" })).toEqual({ folder: { kind: "shared" }, q: "" });
    expect(parseMeetingsAddress({ in: "everything", q: "  deposition " })).toEqual({ folder: { kind: "home" }, q: "deposition" });
    expect(parseMeetingsAddress({ matter: MATTER, in: "mine" }).folder).toEqual({ kind: "matter", matterId: MATTER.toLowerCase() });
    expect(parseMeetingsAddress({ matter: "not-an-id" }).folder).toEqual({ kind: "home" });
    expect(parseMeetingsAddress({ q: "x".repeat(500) }).q).toHaveLength(200);
  });
  it("writes each folder's address back", () => {
    expect(meetingsHref({ kind: "home" })).toBe("/meetings");
    expect(meetingsHref({ kind: "unfiled" })).toBe("/meetings?in=unfiled");
    expect(meetingsHref({ kind: "matter", matterId: "m1" })).toBe("/meetings?matter=m1");
  });
  it("knows Quick note's kinds", () => {
    expect(isQuickNoteKind("phone")).toBe(true);
    expect(isQuickNoteKind("toString")).toBe(false);
  });
});

describe("meetingTerms", () => {
  it("asks for each word from its start, and words in quotes together", () => {
    expect(meetingTerms("depo")).toEqual(["('depo':*)"]);
    expect(meetingTerms("  Bellhaven   depo ")).toEqual(["('bellhaven':*)", "('depo':*)"]);
    expect(meetingTerms('march "exhibit list"')).toHaveLength(2);
    expect(meetingTerms('march "exhibit list"')[1]).toBe("('exhibit' <-> 'list')");
  });
  it("asks for nothing when there's no word, and never lets a sign through", () => {
    for (const q of ["", "   ", "?!", '""', "' | &", "-"]) expect(meetingTerms(q)).toEqual([]);
    for (const q of ["o'brien", "a & b", "x:*", "!no", "(hale", "a\\b"]) for (const t of meetingTerms(q)) expect(t).toMatch(/^\((\(?'[\p{L}\p{N}]+'(:\*)?\)?( <-> | \| )?)+\)$/u);
  });
  it("keeps to twelve", () => {
    expect(meetingTerms("a1 b2 c3 d4 e5 f6 g7 h8 i9 j10 k11 l12 m13 n14")).toHaveLength(12);
  });
});
