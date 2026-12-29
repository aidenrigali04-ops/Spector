// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, Suspense, use, useState, type ReactNode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../ui";
import { KeepsEarly } from "./keeps-early";

/*
 * A page the server drew, before its scripts are here. The browser runs the lines that come with it as the page
 * arrives; jsdom doesn't run a script set as HTML, so `arrive` does.
 */

let root: Root | undefined;
const said = vi.fn<(...what: unknown[]) => void>();

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  // The lines stay for the life of a page, and all of these tests share one.
  if (window.spectorEarly) window.spectorEarly.steps = [];
  document.body.replaceChildren();
});

function arrive(page: ReactNode) {
  const box = document.createElement("div");
  box.innerHTML = renderToString(page);
  document.body.append(box);
  for (const script of box.querySelectorAll("script")) new Function(script.textContent)();
  return box;
}
const wake = async (box: HTMLElement, page: ReactNode) => {
  const faults: unknown[] = [];
  await act(async () => {
    root = hydrateRoot(box, page, { onRecoverableError: (e) => faults.push(e) });
  });
  expect(faults).toEqual([]);
};
const at = <T extends Element = HTMLButtonElement>(box: HTMLElement, what: string) => box.querySelector<T>(what)!;
/** As a browser does it: the value goes in through the field's own setter, and then the page is told. */
function type(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, words: string) {
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!;
  own.set!.call(field, words);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  if (field instanceof HTMLSelectElement) field.dispatchEvent(new Event("change", { bubbles: true }));
}

/** A form as most of ours are: all of it in one state, each change made from the last one drawn. */
function Letter() {
  const [l, setL] = useState({ name: "", about: "price", note: "", copy: false, by: "post" });
  const [sent, setSent] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setSent(true);
        said("sent", l);
      }}
    >
      <input name="name" value={l.name} onChange={(e) => setL({ ...l, name: e.target.value })} />
      <select name="about" value={l.about} onChange={(e) => setL({ ...l, about: e.target.value })}>
        <option value="price">A price</option>
        <option value="help">Help</option>
      </select>
      <textarea name="note" value={l.note} onChange={(e) => setL({ ...l, note: e.target.value })} />
      <input type="checkbox" name="copy" checked={l.copy} onChange={(e) => setL({ ...l, copy: e.target.checked })} />
      {["post", "email"].map((by) => (
        <input key={by} type="radio" name="by" value={by} checked={l.by === by} onChange={() => setL({ ...l, by })} />
      ))}
      <button type="button" onClick={() => said("read", l)}>
        <span>Read it back</span>
      </button>
      <button type="submit">Send</button>
      <p>{sent ? "Sent" : JSON.stringify(l)}</p>
    </form>
  );
}
const letter = (
  <KeepsEarly>
    <Letter />
    <a href="#trial">Start free trial</a>
  </KeepsEarly>
);
const filled = { name: "Robin Vale", about: "help", note: "One line.\nAnother.", copy: true, by: "email" };

function fill(box: HTMLElement) {
  type(at<HTMLInputElement>(box, "[name=name]"), "Robin");
  type(at<HTMLSelectElement>(box, "[name=about]"), filled.about);
  type(at<HTMLTextAreaElement>(box, "[name=note]"), filled.note);
  type(at<HTMLInputElement>(box, "[name=name]"), filled.name);
  at<HTMLInputElement>(box, "[name=copy]").click();
  at<HTMLInputElement>(box, "[value=email]").click();
}

it("keeps every word and choice made before the page was awake, and React knows them", async () => {
  const box = arrive(letter);
  fill(box);
  await wake(box, letter);
  expect(JSON.parse(at(box, "p").textContent!)).toEqual(filled);
  expect(at<HTMLInputElement>(box, "[name=name]").value).toBe(filled.name);
  expect(at<HTMLTextAreaElement>(box, "[name=note]").value).toBe(filled.note);
  expect([at<HTMLInputElement>(box, "[name=copy]").checked, at<HTMLInputElement>(box, "[value=email]").checked, at<HTMLInputElement>(box, "[value=post]").checked]).toEqual([true, true, false]);
  // And typing goes on as usual.
  act(() => type(at<HTMLInputElement>(box, "[name=name]"), "Robin Vale Jr."));
  expect(JSON.parse(at(box, "p").textContent!)).toEqual({ ...filled, name: "Robin Vale Jr." });
});

it("keeps a field that was emptied, and the caret where it was", async () => {
  function Ask() {
    const [q, setQ] = useState("a lease");
    const [who, setWho] = useState("");
    return (
      <>
        <input name="q" value={q} onChange={(e) => setQ(e.target.value)} />
        <input name="who" value={who} onChange={(e) => setWho(e.target.value)} />
        <p>{JSON.stringify([q, who])}</p>
      </>
    );
  }
  const page = (
    <KeepsEarly>
      <Ask />
    </KeepsEarly>
  );
  const box = arrive(page);
  type(at<HTMLInputElement>(box, "[name=q]"), "");
  const who = at<HTMLInputElement>(box, "[name=who]");
  who.focus();
  who.value = "Priya Shah";
  who.setSelectionRange(5, 5);
  who.dispatchEvent(new Event("input", { bubbles: true }));
  // They went back into it since, to put something right.
  who.setSelectionRange(2, 4);
  await wake(box, page);
  expect(at(box, "p").textContent).toBe('["","Priya Shah"]');
  expect([document.activeElement, who.selectionStart, who.selectionEnd]).toEqual([who, 2, 4]);
});

it("presses the button again once the page is awake, after the words are in, and once", async () => {
  const box = arrive(letter);
  fill(box);
  at(box, "button span").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  // It didn't answer, so they pressed it again.
  at(box, "button").click();
  expect(said).not.toHaveBeenCalled();
  await wake(box, letter);
  expect(said.mock.calls).toEqual([["read", filled]]);
  // From here a press goes straight to its button.
  act(() => at(box, "button").click());
  expect(said).toHaveBeenCalledTimes(2);
});

it("sends a form that was sent early, with what was typed, in place of loading the page again", async () => {
  const box = arrive(letter);
  const loaded = vi.fn<(prevented: boolean) => void>();
  const watch = (e: Event) => loaded(e.defaultPrevented);
  window.addEventListener("submit", watch);
  fill(box);
  at(box, "[type=submit]").click();
  // The page's own listeners never hear of it, and the browser is told not to load anything.
  expect(loaded).not.toHaveBeenCalled();
  await wake(box, letter);
  window.removeEventListener("submit", watch);
  expect(said.mock.calls).toEqual([["sent", filled]]);
  expect(at(box, "p").textContent).toBe("Sent");
});

it("makes each press in the order they were made, and sends a form only when that was the last thing done", async () => {
  let box = arrive(letter);
  at(box, "button").click();
  at(box, "[type=submit]").click();
  await wake(box, letter);
  expect(said.mock.calls.map(([what]) => what)).toEqual(["read", "sent"]);

  act(() => root!.unmount());
  box.remove();
  said.mockClear();
  box = arrive(letter);
  at(box, "[type=submit]").click();
  at(box, "button").click();
  await wake(box, letter);
  expect(said.mock.calls.map(([what]) => what)).toEqual(["read"]);
});

it("does what was typed and what was pressed in the order it was done", async () => {
  /** A card form with a button that fills it in, as the payment page's test cards do. */
  function Pay() {
    const [number, setNumber] = useState("");
    const [code, setCode] = useState("");
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          said(number, code);
        }}
      >
        <input name="number" value={number} onChange={(e) => setNumber(e.target.value)} />
        <input name="code" value={code} onChange={(e) => setCode(e.target.value)} />
        <button
          type="button"
          onClick={() => {
            setNumber("4242");
            setCode("123");
          }}
        >
          Use a test card
        </button>
        <button type="submit">Pay</button>
      </form>
    );
  }
  const page = (
    <KeepsEarly>
      <Pay />
    </KeepsEarly>
  );
  // Filled in, and paid.
  let box = arrive(page);
  type(at<HTMLInputElement>(box, "[name=number]"), "5");
  at(box, "[type=button]").click();
  at(box, "[type=submit]").click();
  await wake(box, page);
  expect(said.mock.calls).toEqual([["4242", "123"]]);

  // Filled in, and then a number of their own.
  act(() => root!.unmount());
  box.remove();
  box = arrive(page);
  type(at<HTMLInputElement>(box, "[name=number]"), "5");
  at(box, "[type=button]").click();
  type(at<HTMLInputElement>(box, "[name=number]"), "5555");
  await wake(box, page);
  expect([...box.querySelectorAll("input")].map((el) => el.value)).toEqual(["5555", "123"]);
});

it("doesn't send a form that was changed after it was sent: whoever went on typing wasn't done", async () => {
  const box = arrive(letter);
  fill(box);
  at(box, "[type=submit]").click();
  type(at<HTMLTextAreaElement>(box, "[name=note]"), "One line, and half of ano");
  await wake(box, letter);
  expect(said).not.toHaveBeenCalled();
  expect(JSON.parse(at(box, "p").textContent!)).toEqual({ ...filled, note: "One line, and half of ano" });
  act(() => at(box, "[type=submit]").click());
  expect(said).toHaveBeenCalledOnce();
});

it("ends on the last choice made, though it was made before too", async () => {
  const box = arrive(letter);
  for (const by of ["email", "post", "email"]) at<HTMLInputElement>(box, `[value=${by}]`).click();
  await wake(box, letter);
  expect(JSON.parse(at(box, "p").textContent!).by).toBe("email");
});

it("keeps a press on a button that says no type, and a menu's", async () => {
  function Tools() {
    const [shown, setShown] = useState("nothing");
    return (
      <>
        <button className="bare" onClick={() => setShown("the finding")}>
          Show it
        </button>
        <Menu>
          <MenuTrigger asChild>
            <button type="button" className="more">
              More
            </button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem>Print a copy</MenuItem>
          </MenuContent>
        </Menu>
        <p>{shown}</p>
      </>
    );
  }
  const page = (
    <KeepsEarly>
      <Tools />
    </KeepsEarly>
  );
  let box = arrive(page);
  // A menu that didn't open, and then something else: it doesn't open over it.
  at(box, ".more").click();
  at(box, ".bare").click();
  await wake(box, page);
  expect(document.querySelector("[role=menuitem]")).toBeNull();
  expect(at(box, "p").textContent).toBe("the finding");

  act(() => root!.unmount());
  box.remove();
  box = arrive(page);
  at(box, ".more").click();
  await wake(box, page);
  expect(document.querySelector("[role=menuitem]")?.textContent).toBe("Print a copy");
});

it("keeps the choices drawn as buttons as well as the last press", async () => {
  function Consent() {
    const [agreed, setAgreed] = useState(false);
    const [copy, setCopy] = useState(false);
    const [role, setRole] = useState("");
    return (
      <>
        <button type="button" role="checkbox" aria-checked={agreed} onClick={() => setAgreed(!agreed)} />
        <button type="button" role="switch" aria-checked={copy} onClick={() => setCopy(!copy)} />
        {["lawyer", "student"].map((r) => (
          <button key={r} type="button" role="radio" aria-checked={role === r} value={r} onClick={() => setRole(r)} />
        ))}
        <button type="button" className="go" onClick={() => said(agreed, copy, role)}>
          Start
        </button>
      </>
    );
  }
  const page = (
    <KeepsEarly>
      <Consent />
    </KeepsEarly>
  );
  const box = arrive(page);
  at(box, "[role=checkbox]").click();
  // On, and off again.
  at(box, "[role=switch]").click();
  at(box, "[role=switch]").click();
  for (const r of ["lawyer", "student", "lawyer"]) at(box, `[value=${r}]`).click();
  at(box, ".go").click();
  await wake(box, page);
  expect(said.mock.calls).toEqual([[true, false, "lawyer"]]);
});

it("leaves the caret after the words when the field writes its own spaces in", async () => {
  function Card() {
    const [n, setN] = useState("");
    return <input value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 "))} />;
  }
  const page = (
    <KeepsEarly>
      <Card />
    </KeepsEarly>
  );
  const box = arrive(page);
  const field = at<HTMLInputElement>(box, "input");
  field.focus();
  type(field, "41234567");
  await wake(box, page);
  expect([field.value, field.selectionStart]).toEqual(["4123 4567", 9]);
});

it("is in the frame of every page of the site: a page wakes after the layout around it, so the layout's can't stand in", () => {
  const src = join(import.meta.dirname, "../..");
  const frames = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
    .map((f) => [f, readFileSync(join(src, f), "utf8")] as const)
    .filter(([, text]) => /<SiteHeader\b/.test(text));
  expect(frames.length).toBeGreaterThan(5);
  expect(frames.filter(([, text]) => !text.includes("<KeepsEarly page>")).map(([f]) => f)).toEqual([]);
});

it("leaves links, a form with an action and the rest of the page alone", async () => {
  const page = (
    <KeepsEarly>
      <a href="#trial">Start free trial</a>
      <form action="/lawyers">
        <button type="submit">Find a lawyer</button>
      </form>
    </KeepsEarly>
  );
  const box = arrive(page);
  const outside = document.createElement("button");
  outside.type = "button";
  document.body.append(outside);
  const heard = vi.fn<(e: Event) => void>((e) => e.preventDefault());
  for (const [el, what] of [[at(box, "a"), "click"], [at(box, "form"), "submit"], [outside, "click"]] as const) el.addEventListener(what, heard);
  at(box, "a").click();
  at(box, "[type=submit]").click();
  outside.click();
  expect(heard).toHaveBeenCalledTimes(3);
  await wake(box, page);
  expect(heard).toHaveBeenCalledTimes(3);
});

it("leaves a part that's still asleep to itself", async () => {
  const [outer, inner] = [document.createElement("div"), document.createElement("div")];
  outer.innerHTML = renderToString(letter);
  inner.dataset.asleep = "";
  inner.innerHTML = "<button type='button'>Later</button>";
  document.body.append(outer);
  for (const script of outer.querySelectorAll("script")) new Function(script.textContent)();
  // A screen whose script hasn't come: it's in the page, and nothing of it answers yet.
  outer.firstElementChild!.append(inner);
  inner.querySelector("button")!.click();
  await act(async () => {
    root = hydrateRoot(outer, letter, { onRecoverableError: () => undefined });
  });
  expect(window.spectorEarly!.steps.map((s) => s.el.textContent)).toEqual(["Later"]);
  expect(said).not.toHaveBeenCalled();
});

it("keeps what's typed in a part that comes later than the page around it, when that part has its own", async () => {
  let come = () => {};
  const script = new Promise<void>((done) => (come = done));
  const late: { ready: boolean } = { ready: true };
  // The server has the part's script; the browser waits for it, as it does for one that's still on its way.
  function Part() {
    if (!late.ready) use(script);
    return <Letter />;
  }
  const page = (
    <KeepsEarly>
      <p>Around it</p>
      <Suspense>
        <KeepsEarly>
          <Part />
        </KeepsEarly>
      </Suspense>
    </KeepsEarly>
  );
  const box = arrive(page);
  late.ready = false;
  type(at<HTMLInputElement>(box, "[name=name]"), "Robin");
  await wake(box, page);
  // The page around it is awake, and the part isn't: typing goes on, and it's sent.
  expect(box.querySelectorAll("[data-asleep]")).toHaveLength(1);
  fill(box);
  at(box, "[type=submit]").click();
  late.ready = true;
  await act(async () => come());
  expect(said.mock.calls).toEqual([["sent", filled]]);
  expect(at<HTMLInputElement>(box, "[name=name]").value).toBe(filled.name);
});

it("brings no script to a page opened from another one: it's awake from the start", () => {
  const box = document.createElement("div");
  document.body.append(box);
  act(() => {
    root = createRoot(box);
    root.render(letter);
  });
  expect(box.querySelector("script")).toBeNull();
  expect(box.querySelector("[data-asleep]")).toBeNull();
  act(() => at(box, "button").click());
  expect(said).toHaveBeenCalledOnce();
});
