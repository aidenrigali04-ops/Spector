import { beforeEach, expect, it, vi } from "vitest";

const countVisit = vi.hoisted(() => vi.fn<(request: Request, slug: string, kind: string) => Promise<void>>());
vi.mock("@/server/visits", () => ({ countVisit }));

import { POST } from "@/app/api/directory/visits/route";

/** What a browser sends when a page says it was opened. */
const tell = (body: string, headers: Record<string, string> = {}, origin: Record<string, string> = { origin: "https://spector.example" }) =>
  POST(new Request("https://spector.example/api/directory/visits", { method: "POST", body, headers: { host: "spector.example", ...origin, ...headers } }));
const counted = () => countVisit.mock.calls.map(([, slug, kind]) => [slug, kind]);

beforeEach(() => countVisit.mockClear());

it("counts what our own page tells it, by where the visitor came from", async () => {
  await tell('{"slug":"elena-park","from":"card"}', { "sec-fetch-site": "same-origin", "content-length": "35" });
  // An older iPhone names only the site it's on, and not every server passes a length along.
  await tell('{"slug":"elena-park","from":null}');
  // Someone made up a word in the address.
  await tell('{"slug":"elena-park","from":"moon"}');
  expect(counted()).toEqual([["elena-park", "card"], ["elena-park", "other"], ["elena-park", "other"]]);
});

it("counts nothing else, and never says so", async () => {
  const answers = [
    await tell('{"slug":"elena-park","from":"card"}', { "sec-fetch-site": "cross-site" }),
    await tell('{"slug":"elena-park","from":"card"}', {}, { origin: "https://elsewhere.example" }),
    await tell('{"slug":"elena-park","from":"card"}', {}, {}),
    await tell('{"slug":"elena-park","from":"card"}', { "content-length": "4000" }),
    await tell("not json"),
    await tell('{"from":"card"}'),
    await tell(JSON.stringify({ slug: "x".repeat(61), from: "card" })),
  ];
  expect(counted()).toEqual([]);
  for (const a of answers) expect([a.status, await a.text()]).toEqual([204, ""]);
});
