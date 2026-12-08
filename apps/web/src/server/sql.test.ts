import { PGlite } from "@electric-sql/pglite";
import type { Queryable } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The helpers under test take a connection; the firm database and the viewer aren't needed.
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => null }));
vi.mock("./viewer", () => ({ getViewer: async () => null }));

const { row, rows } = await import("./sql");

let pg: PGlite;
let q: Queryable;

beforeAll(async () => {
  pg = new PGlite();
  q = { query: async (sql, params) => pg.query(sql, params) } as Queryable;
  await pg.exec(`create table clients (id int primary key, name text not null, deleted_at timestamptz);
                 insert into clients (id, name) values (1, 'Bellhaven Marine'), (2, 'Ridgeway Holdings'), (3, 'Kestrel Works');`);
});

afterAll(() => pg.close());

describe("rows", () => {
  it("reads a select's rows as JSON, in its order", async () => {
    expect(await rows<{ id: number; name: string }>(q, "select id, name from clients order by name desc")).toEqual([
      { id: 2, name: "Ridgeway Holdings" },
      { id: 3, name: "Kestrel Works" },
      { id: 1, name: "Bellhaven Marine" },
    ]);
  });

  it("returns what an update returns", async () => {
    const done = await rows<{ name: string }>(q, "update clients set deleted_at = now() where id = $1 and deleted_at is null returning name", [2]);
    expect(done).toEqual([{ name: "Ridgeway Holdings" }]);
    // Nothing left to update: nothing returned.
    expect(await rows(q, "update clients set deleted_at = now() where id = $1 and deleted_at is null returning name", [2])).toEqual([]);
  });

  it("returns what an insert returns, through row", async () => {
    expect(await row<{ id: number }>(q, "insert into clients (id, name) values (4, 'Northgate Law') returning id")).toEqual({ id: 4 });
  });
});
