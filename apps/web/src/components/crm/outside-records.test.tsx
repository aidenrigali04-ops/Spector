// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { OutsideRecord } from "@/server/crm/outside-records";
import { OutsideRecords } from "./outside-records";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const drawn = (records: OutsideRecord[]) => {
  const at = document.createElement("dl");
  act(() => createRoot(at).render(<OutsideRecords records={records} />));
  return at;
};
const record = (o: Partial<OutsideRecord>): OutsideRecord => ({ id: "1", kind: "company", made: true, url: "https://app-eu1.hubspot.com/contacts/248/record/0-2/71", ...o });

it("shows nothing for a record that isn't linked", () => {
  expect(drawn([]).innerHTML).toBe("");
});

it("says whether they came from HubSpot or are there too, and opens each record", () => {
  const from = drawn([
    record({}),
    record({ id: "2", kind: "contact", made: false, url: "https://app-eu1.hubspot.com/contacts/248/record/0-1/5" }),
    record({ id: "3", made: false, url: "https://app-eu1.hubspot.com/contacts/248/record/0-2/72" }),
  ]);
  expect(from.querySelector("dt")!.textContent).toBe("From HubSpot");
  expect([...from.querySelectorAll("a")].map((a) => [a.textContent!.replace("in HubSpot, in a new tab", ""), a.href, a.target, a.rel])).toEqual([
    ["Open company", "https://app-eu1.hubspot.com/contacts/248/record/0-2/71", "_blank", "noopener noreferrer"],
    ["Open contact", "https://app-eu1.hubspot.com/contacts/248/record/0-1/5", "_blank", "noopener noreferrer"],
    ["Open company 2", "https://app-eu1.hubspot.com/contacts/248/record/0-2/72", "_blank", "noopener noreferrer"],
  ]);
  expect(drawn([record({ made: false })]).querySelector("dt")!.textContent).toBe("Also in HubSpot");
});
