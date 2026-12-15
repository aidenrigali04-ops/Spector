import { describe, expect, it } from "vitest";
import { isPhone } from "./phone";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const OLD_IPAD = "Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2 Safari/605.1.15";

describe("isPhone", () => {
  it.each([
    ["an iPhone", { "user-agent": IPHONE }, true],
    ["an Android phone", { "user-agent": ANDROID }, true],
    ["an Android tablet", { "user-agent": ANDROID_TABLET }, false],
    ["an iPad", { "user-agent": OLD_IPAD }, false],
    ["a Mac, or an iPad that asks for the desktop site", { "user-agent": MAC }, false],
    ["a browser that says it's mobile", { "user-agent": "Mozilla/5.0", "sec-ch-ua-mobile": "?1" }, true],
    ["a phone asking for the desktop site", { "user-agent": ANDROID, "sec-ch-ua-mobile": "?0" }, false],
    ["a request with neither header", {}, false],
  ])("%s", (_, headers, phone) => {
    expect(isPhone(new Headers(headers as Record<string, string>))).toBe(phone);
  });
});
