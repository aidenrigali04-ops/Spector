// @vitest-environment jsdom
import { CLIENT_PROPERTIES, CLIENT_TABLE, type CustomProperty, type FilterProperty, type TableColumns } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * The firm's own properties in an index (Task 29b): what More filters, Advanced filters, Edit columns and bulk Edit
 * are given, and a custom column's cell. custom-index.test.ts in clients/ runs the reads and writes on the database.
 */

const saveProperty = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/clients/property-actions", () => ({ saveProperty }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { FirmPropertiesProvider, useBulkProperties, useCustomCells, useCustomTable, useFilterProperties } = await import("./custom-index");
const { IndexTable } = await import("./index-table");

const def = (p: Partial<CustomProperty> & Pick<CustomProperty, "key" | "label" | "type">): CustomProperty => ({
  id: `def-${p.key}`,
  object: "client",
  options: [],
  group: "Custom properties",
  description: null,
  position: 0,
  archived: false,
  ...p,
});
const tier = def({
  key: "tier",
  label: "Tier",
  type: "choice",
  options: [
    { value: "gold", label: "Gold" },
    { value: "bronze", label: "Bronze", archived: true },
  ],
});
const partner = def({ key: "partner", label: "Relationship partner", type: "person" });
const fax = def({ key: "fax", label: "Fax", type: "text", archived: true });
const MEMBERS = [
  { value: "00000000-0000-4000-8000-0000000000a1", label: "Dana Okafor" },
  { value: "00000000-0000-4000-8000-0000000000a2", label: "Priya Natarajan" },
];

type Row = { id: string; name: string; custom: Record<string, unknown>; fixed?: boolean };
const ROWS: Row[] = [
  { id: "00000000-0000-4000-8000-0000000000c1", name: "Acme Corp", custom: { tier: "gold", partner: MEMBERS[1]!.value } },
  { id: "00000000-0000-4000-8000-0000000000c2", name: "Jo Park", custom: {}, fixed: true },
];

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(node: React.ReactNode, defs: CustomProperty[] = [tier, partner, fax]) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <TooltipProvider>
        <FirmPropertiesProvider defs={defs} members={MEMBERS}>
          {node}
        </FirmPropertiesProvider>
      </TooltipProvider>,
    ),
  );
}

describe("a firm's own properties in an index", () => {
  it("are offered to the filters after the index's own, a person as anyone at the firm, and never an archived one", () => {
    let got: FilterProperty[] = [];
    function Probe() {
      got = useFilterProperties(CLIENT_PROPERTIES);
      return null;
    }
    render(<Probe />);
    expect(got.slice(0, CLIENT_PROPERTIES.length)).toEqual(CLIENT_PROPERTIES);
    const own = got.slice(CLIENT_PROPERTIES.length);
    expect(own.map((p) => p.key)).toEqual(["properties.tier", "properties.partner"]);
    expect(own[1]).toMatchObject({ type: "member", options: MEMBERS });
  });

  it("are columns in Edit columns after the table's own, without changing what the table shows by default", () => {
    let table: TableColumns = CLIENT_TABLE;
    function Probe() {
      table = useCustomTable(CLIENT_TABLE);
      return null;
    }
    render(<Probe />);
    expect(table.columns.slice(CLIENT_TABLE.columns.length).map((c) => c.label)).toEqual(["Tier", "Relationship partner"]);
    expect(table.defaults).toBe(CLIENT_TABLE.defaults);
  });

  it("show each row's value as its type reads, and nothing to edit on a row that can't hold them", () => {
    function Cells() {
      const cells = useCustomCells<Row>("client", (r) => r.name, "America/New_York", (r) => Boolean(r.fixed));
      return (
        <table>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.id}>
                <td data-key="tier">{cells["properties.tier"]!.render(r)}</td>
                <td data-key="partner">{cells["properties.partner"]!.render(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    render(<Cells />);
    const [acme, jo] = [...container.querySelectorAll("tr")];
    expect(acme!.querySelector('[data-key="tier"]')!.textContent).toContain("Gold");
    expect(acme!.querySelector('[data-key="partner"]')!.textContent).toContain("Priya Natarajan");
    expect(jo!.querySelector('[data-key="tier"]')!.textContent).toBe("—");
    // Each value edits where it is, named for its row.
    expect(acme!.querySelector('[data-key="tier"] button')?.getAttribute("aria-label")).toMatch(/Tier.*Acme Corp|Acme Corp.*Tier/);
  });

  it("sort from their headers: a choice A to Z first, money largest first, and Shift adds one as the second sort", () => {
    const fee = def({ key: "fee", label: "Fee cap", type: "money" });
    const onSort = vi.fn();
    function Table() {
      const cells = useCustomCells<Row>("client", (r) => r.name, "America/New_York");
      return (
        <IndexTable<Row>
          label="Clients"
          rows={ROWS}
          name={{ header: "Name", width: 240, render: (r) => r.name, text: (r) => r.name, href: (r) => `/clients/${r.id}` }}
          columns={[
            { key: "properties.tier", header: "Tier", width: 160, ...cells["properties.tier"]! },
            { key: "properties.fee", header: "Fee cap", width: 160, ...cells["properties.fee"]! },
          ]}
          sort={[{ key: "name", dir: "asc" }]}
          onSort={onSort}
          selected={new Set()}
          onSelectedChange={() => {}}
          onPreview={() => {}}
        />
      );
    }
    render(<Table />, [tier, fee]);
    const header = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("th button")].find((b) => b.textContent?.startsWith(label))!;
    act(() => header("Tier").click());
    expect(onSort).toHaveBeenLastCalledWith([{ key: "properties.tier", dir: "asc" }]);
    act(() => header("Fee cap").dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })));
    expect(onSort).toHaveBeenLastCalledWith([
      { key: "name", dir: "asc" },
      { key: "properties.fee", dir: "desc" },
    ]);
  });

  it("are offered to bulk Edit with their live options and Not set, a person as anyone at the firm", () => {
    let bulk: ReturnType<typeof useBulkProperties> | null = null;
    function Probe() {
      bulk = useBulkProperties();
      return null;
    }
    render(<Probe />);
    const [tierDef, partnerDef] = bulk!.defs;
    expect(bulk!.defs.map((d) => d.key)).toEqual(["properties.tier", "properties.partner"]);
    expect(tierDef!.options?.map((o) => o.label)).toEqual(["Gold", "Not set"]);
    const own = { attorneys: [{ value: "x", label: "An attorney" }], practices: ["Litigation"] };
    expect(bulk!.choicesFor(partnerDef!, own).attorneys).toEqual(MEMBERS);
    expect(bulk!.choicesFor({ key: "responsible_id", label: "Attorney", input: "member" }, own)).toBe(own);
  });
});
