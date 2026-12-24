import { describe, expect, it } from "vitest";
import { countsNow, isRobot } from "./visit-once";

const ENV = { VERCEL: "1", SPECTOR_SESSION_SECRET: "a-secret-of-some-length-for-tests-only" };
const from = (ip: string) => new Headers({ "x-real-ip": ip });
const MINUTE = 60_000;

describe("whether an opening is a visit", () => {
  it("counts a person once in half an hour, for each page", () => {
    expect(countsNow(from("203.0.113.7"), "opened:elena-park", ENV, 0)).toBe(true);
    expect(countsNow(from("203.0.113.7"), "opened:elena-park", ENV, 5 * MINUTE)).toBe(false);
    expect(countsNow(from("203.0.113.7"), "saved:elena-park", ENV, 5 * MINUTE)).toBe(true);
    expect(countsNow(from("203.0.113.7"), "opened:hana-lee", ENV, 5 * MINUTE)).toBe(true);
    expect(countsNow(from("203.0.113.8"), "opened:elena-park", ENV, 5 * MINUTE)).toBe(true);
    expect(countsNow(from("203.0.113.7"), "opened:elena-park", ENV, 31 * MINUTE)).toBe(true);
  });

  it("counts every opening when it can't tell people apart", () => {
    expect(countsNow(new Headers(), "opened:x", {}, 0)).toBe(true);
    expect(countsNow(new Headers(), "opened:x", {}, 1)).toBe(true);
  });

  it("knows a robot by its name", () => {
    for (const agent of [null, "", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "facebookexternalhit/1.1", "curl/8.7.1", "Mozilla/5.0 HeadlessChrome/140.0"]) expect(isRobot(agent), String(agent)).toBe(true);
    for (const agent of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
      "Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0",
      "Mozilla/5.0 (Linux; Android 14; CUBOT KINGKONG 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
    ])
      expect(isRobot(agent), agent).toBe(false);
  });
});
