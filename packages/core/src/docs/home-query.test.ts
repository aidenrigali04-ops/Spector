import { describe, expect, it } from "vitest";
import { type DocsHomeQuery, docsHomeHref, parseDocsHomeQuery } from "./home-query";

const ID = "3f2b8c1e-4a5d-4e6f-8a9b-0c1d2e3f4a5b";
const defaults: DocsHomeQuery = {
  q: "",
  client: null,
  matter: null,
  owner: "anyone",
  starred: false,
  sort: "opened",
  layout: "list",
};

describe("Docs home query", () => {
  it("falls back to defaults for bad values", () => {
    expect(
      parseDocsHomeQuery(
        new URLSearchParams("sort=secret&owner=x&client=not-a-uuid&layout=y&matter=1&starred=yes"),
      ),
    ).toEqual(defaults);
    expect(parseDocsHomeQuery(new URLSearchParams(""))).toEqual(defaults);
  });

  it("writes only non-defaults", () => {
    expect(docsHomeHref(defaults)).toBe("/docs");
    expect(docsHomeHref({ ...defaults, sort: "title" })).toBe("/docs?sort=title");
    expect(docsHomeHref({ ...defaults, starred: true })).toBe("/docs?starred=1");
  });

  it("round trips", () => {
    const q: DocsHomeQuery = {
      q: "lease & more",
      client: ID,
      matter: ID,
      owner: "not-me",
      starred: true,
      sort: "modified",
      layout: "grid",
    };
    const href = docsHomeHref(q);
    expect(href.startsWith("/docs?")).toBe(true);
    expect(parseDocsHomeQuery(new URL(href, "http://x").searchParams)).toEqual(q);
  });

  it("trims the search text", () => {
    expect(parseDocsHomeQuery(new URLSearchParams("q=%20%20hi%20")).q).toBe("hi");
  });
});
