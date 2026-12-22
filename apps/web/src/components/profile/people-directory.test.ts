import { describe, expect, it } from "vitest";
import type { Colleague } from "@/server/member-profiles";
import { findColleagues } from "./people-directory";

const person = (name: string, more: Partial<Colleague> = {}): Colleague => ({
  userId: name,
  name,
  role: "attorney",
  roleLabel: "Attorney",
  title: null,
  headline: null,
  practiceAreas: [],
  city: null,
  state: null,
  visibility: null,
  email: "",
  photo: null,
  you: false,
  ...more,
});

const people = [
  person("Dana Okafor", { role: "owner", roleLabel: "Owner", practiceAreas: ["employment", "intellectual_property"], city: "Newark", state: "NJ" }),
  person("Sam Reyes", { headline: "Trial lawyer for business disputes", practiceAreas: ["litigation"] }),
  person("Priya Natarajan", { role: "paralegal", roleLabel: "Paralegal" }),
];
const names = (q: string) => findColleagues(people, q).map((c) => c.name);

describe("findColleagues", () => {
  it("matches every word typed against name, role, headline, practice areas and place", () => {
    expect(names("")).toEqual(["Dana Okafor", "Sam Reyes", "Priya Natarajan"]);
    expect(names("intellectual property")).toEqual(["Dana Okafor"]);
    expect(names("TRIAL")).toEqual(["Sam Reyes"]);
    expect(names("paralegal")).toEqual(["Priya Natarajan"]);
    expect(names("newark employment")).toEqual(["Dana Okafor"]);
    expect(names("newark litigation")).toEqual([]);
  });
});
