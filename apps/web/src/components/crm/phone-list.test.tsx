// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { clientFacts, matterFacts, personFacts } from "./phone-list";
import { useOverflowEdges } from "./use-strip";

/*
 * The phone list (M1 Slice 7, Task 46): under each name, two facts that say who it is, and a row that scrolls
 * sideways (the view tabs, the quick filters) marking an edge with more past it, for the fade.
 */

describe("the facts under a name on a phone", () => {
  it("are a client's status and attorney", () => {
    expect(clientFacts({ status: "lead", responsibleName: null })).toBe("Lead · Unassigned");
    expect(clientFacts({ status: "client", responsibleName: "Dana Okafor" })).toBe("Client · Dana Okafor");
  });

  it("are a person's title and client, their email or phone without them, and an individual client's standing", () => {
    const person = { record: "person" as const, status: null, title: null, clientName: null, email: null, phone: null };
    expect(personFacts({ ...person, title: "General counsel", clientName: "Acme Corp" })).toBe("General counsel · Acme Corp");
    expect(personFacts({ ...person, clientName: "Acme Corp" })).toBe("Acme Corp");
    expect(personFacts({ ...person, email: "jo.park@example.com", phone: "(212) 555-0142" })).toBe("jo.park@example.com");
    expect(personFacts({ ...person, phone: "(212) 555-0142" })).toBe("(212) 555-0142");
    expect(personFacts(person)).toBe("");
    expect(personFacts({ ...person, record: "client", status: "client", email: "jo.park@example.com" })).toBe("Individual client · jo.park@example.com");
  });

  it("are a matter's number and client", () => {
    expect(matterFacts({ number: "1030.003", clientName: "Acme Corp" })).toBe("1030.003 · Acme Corp");
    expect(matterFacts({ number: "1030.003", clientName: null })).toBe("1030.003");
  });
});

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
describe("a row that scrolls sideways", () => {
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function Row() {
    const ref = useRef<HTMLDivElement>(null);
    useOverflowEdges(ref);
    return <div ref={ref} data-testid="row" />;
  }

  it("marks an edge only while there's more past it", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<Row />));
    const row = container.querySelector<HTMLDivElement>('[data-testid="row"]')!;
    const size = { clientWidth: 100, scrollWidth: 300, scrollLeft: 0 };
    for (const k of Object.keys(size) as (keyof typeof size)[]) Object.defineProperty(row, k, { configurable: true, get: () => size[k] });
    const scroll = () => act(() => void row.dispatchEvent(new Event("scroll")));

    scroll();
    expect([row.hasAttribute("data-more-start"), row.hasAttribute("data-more-end")]).toEqual([false, true]);
    size.scrollLeft = 80;
    scroll();
    expect([row.hasAttribute("data-more-start"), row.hasAttribute("data-more-end")]).toEqual([true, true]);
    size.scrollLeft = 200;
    scroll();
    expect([row.hasAttribute("data-more-start"), row.hasAttribute("data-more-end")]).toEqual([true, false]);
    size.scrollWidth = 100;
    size.scrollLeft = 0;
    scroll();
    expect([row.hasAttribute("data-more-start"), row.hasAttribute("data-more-end")]).toEqual([false, false]);
  });
});
