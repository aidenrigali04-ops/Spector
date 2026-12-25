import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { memberPath } from "./sign-up-intent";
import { HOME_PATH } from "./site-routing";

const SRC = fileURLToPath(new URL("..", import.meta.url));

/** The app's own screens: a link to "/" from these would drop a signed-in person on the landing page. */
const APP = ["app/(paper)/(app)", "app/(paper)/(onboarding)", "components/shell", "components/setup", "components/chat", "components/history"];

describe("the workspace's home", () => {
  it("is where signing in leads, unless they came to claim a page", () => {
    expect(memberPath(undefined)).toBe(HOME_PATH);
    expect(memberPath("claim")).toBe("/settings/profile?claim=1");
  });

  it("is what the app's own screens link to, never the landing page", () => {
    const bad = APP.flatMap((dir) =>
      readdirSync(join(SRC, dir), { recursive: true, encoding: "utf8" })
        .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
        .map((f) => join(dir, f))
        .filter((f) => /(href="\/"|(push|replace|redirect)\("\/"\)|["`]\/\?(client|matter)=)/.test(readFileSync(join(SRC, f), "utf8"))),
    );
    expect(bad).toEqual([]);
  });
});
