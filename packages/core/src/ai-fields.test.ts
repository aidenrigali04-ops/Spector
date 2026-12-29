import { describe, expect, it } from "vitest";
import { sameValue, valueIn, type FillType } from "./ai-fields";

describe("a value read out of the words that give it", () => {
  it.each<[FillType, string, string | number | null]>([
    ["email", "her new email is lena.marsh@harbor.example.", "lena.marsh@harbor.example"],
    ["email", "lena@harbor.example or lmarsh@harbor.example", null],
    ["email", "lena at harbor dot example", null],
    ["phone", "cell is now (206) 555-0177", "(206) 555-0177"],
    ["phone", "206.555.0177 ext. 12, before 5", "206.555.0177 ext. 12"],
    ["phone", "+44 20 7946 0018", "+44 20 7946 0018"],
    ["phone", "555-0177 or 555-0178", null],
    ["phone", "call after 2026-03-04", null],
    ["phone", "extension 4410", null],
    ["website", "their site is www.harbor.example/about", "www.harbor.example/about"],
    ["website", "lena@harbor.example", null],
    ["text", "“Director of Operations”", "Director of Operations"],
    ["text", "1200 Pier Road, Suite 4,", "1200 Pier Road, Suite 4"],
    ["text", "Marsh Holdings Inc.", "Marsh Holdings Inc."],
    ["text", "marine insurance.", "marine insurance"],
    ["text", "  ", null],
    ["number", "14 employees", 14],
    ["number", "1,250.5 square feet", 1250.5],
    ["number", "$14", null],
    ["number", "between 10 and 14", null],
    ["number", "at 10:30", null],
    ["money", "$13,900 a month", 13900],
    ["money", "deductible of $20k", null],
    ["money", "about 3 million", null],
    ["money", "1.2 M", null],
    ["date", "the accident was March 4, 2026", "2026-03-04"],
    ["date", "on the 4th of March 2026", "2026-03-04"],
    ["date", "3/4/2026", "2026-03-04"],
    ["date", "2026-03-04", "2026-03-04"],
    ["date", "March 4", null],
    ["date", "next Friday", null],
    ["date", "February 30, 2026", null],
    ["date", "March 4, 2026 to March 9, 2026", null],
    ["choice", "referral", null],
  ])("%s: %s", (type, words, value) => {
    expect(valueIn(type, words)).toBe(value);
  });
});

it("two values are the same however each is written", () => {
  expect(sameValue("phone", "+1 (206) 555-0101", "206.555.0101 x4")).toBe(true);
  expect(sameValue("phone", "(206) 555-0101", "(206) 555-0177")).toBe(false);
  expect(sameValue("text", "Marine  insurance", "marine insurance")).toBe(true);
  expect(sameValue("money", 13900, 13900)).toBe(true);
  expect(sameValue("text", null, "Seattle")).toBe(false);
});
