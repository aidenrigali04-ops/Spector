"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useHydrated } from "./use-layout";

/*
 * The server draws a page before its scripts are here, so on a slow phone it can be read, typed in and pressed a second
 * or two before it's awake. Left alone, React puts its own values back over the words, a button does nothing, and a
 * form loads the page again. What is done inside KeepsEarly in that time is kept, and done again once the page can
 * answer: the words and choices first, in the order they were made, then the last press. Links work by themselves, and
 * so does a form with an action.
 */

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
/** What a field held and where the caret stood. A tick box or a choice drawn as a button holds nothing: it's pressed. */
type Kept = readonly [was: string | boolean, caret?: number | null];

declare global {
  interface Window {
    /** What was done before the page was awake: what was changed, the last change last, and the button or the form pressed last. */
    spectorEarly?: { typed: Map<Field | HTMLButtonElement, Kept | null>; pressed: HTMLElement | null };
  }
}

/**
 * Comes with the page and listens from then on. React never hears of a press kept here, so it isn't answered twice. A
 * form that was sent and then changed isn't sent: whoever went on typing wasn't done, and it can't be taken back.
 */
const LISTEN = `(function(){
if(window.spectorEarly)return;
var kept=window.spectorEarly={typed:new Map(),pressed:null};
function on(type,then){addEventListener(type,function(e){if(e.target.closest&&e.target.closest("[data-asleep]"))then(e,e.target)},true)}
function add(el,was){kept.typed.delete(el);kept.typed.set(el,was)}
function typed(e,el){add(el,el.type==="checkbox"||el.type==="radio"?[el.checked]:[el.value,el.selectionStart])}
function more(el){var p=kept.pressed,form=p&&(p.tagName==="FORM"?p:p.type==="submit"&&p.form);if(form&&form===el.form)kept.pressed=null}
function stop(e){e.preventDefault();e.stopImmediatePropagation()}
function keep(e,el){stop(e);kept.pressed=el}
on("input",function(e,el){typed(e,el);more(el)});on("change",typed);
on("click",function(e,el){var b=el.closest("button"),role=b&&b.getAttribute("role");if(!b)return;
if(role==="checkbox"||role==="switch"||role==="radio"){stop(e);more(b);if(role!=="radio"&&kept.typed.has(b))kept.typed.delete(b);else add(b,null)}
else if(b.type==="button"||!b.form)keep(e,b)});
on("submit",function(e,form){if(!form.hasAttribute("action"))keep(e,e.submitter||form)});
})()`;

/**
 * Around a part of a page that's awake all at once. A layout isn't awake with the pages in it: Next wakes each page after
 * the layout around it, once the page's own scripts are here. What's in a `<Suspense>` wakes later still. So a page has
 * its own, a part in a `<Suspense>` has one inside the `<Suspense>`, and a layout has one only for what is the layout's.
 * One can hold another.
 *
 * `page` when it holds the whole page: it's then a box of its own, as Next scrolls to the top of a new page by its boxes.
 */
export function KeepsEarly({ children, page = false }: { children: ReactNode; page?: boolean }) {
  // False on the server and while React takes the page over; a page opened from another one is awake from the start.
  const awake = useHydrated();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const kept = window.spectorEarly;
    if (!awake || !kept) return;
    // Not what is in a part that's still asleep: it does the same when it wakes.
    const mine = (el: Element) => box.current?.contains(el) === true && !el.closest("[data-asleep]");
    // After React's own work, so that each change is drawn before the next is made.
    queueMicrotask(() => {
      for (const [field, was] of [...kept.typed]) {
        if (!mine(field)) continue;
        kept.typed.delete(field);
        if (was) retype(field as Field, ...was);
        // Drawn at once, so that the next press finds this one made.
        else flushSync(() => field.click());
      }
      const last = kept.pressed;
      if (!last || !mine(last)) return;
      kept.pressed = null;
      if (last instanceof HTMLFormElement) last.requestSubmit();
      // A menu opens as it's pressed, and not on the click after.
      else if (last.getAttribute("aria-haspopup") === "menu") last.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
      else last.click();
    });
  }, [awake]);
  return (
    <div ref={box} data-asleep={awake ? undefined : ""} className={page ? undefined : "contents"}>
      {awake ? null : <script dangerouslySetInnerHTML={{ __html: LISTEN }} />}
      {children}
    </div>
  );
}

/** Makes a change again so that React takes it for typing: it passes over a value it already knows. */
function retype(field: Field, was: string | boolean, caret?: number | null) {
  const tell = (type: string) => field.dispatchEvent(new Event(type, { bubbles: true }));
  // A part of the page that React hasn't come to yet wakes at this.
  tell("input");
  if (field instanceof HTMLInputElement && field.type === "file") return void tell("change");
  if (typeof was === "boolean") {
    (field as HTMLInputElement).checked = !was;
    return field.click();
  }
  const kind = field instanceof HTMLSelectElement ? HTMLSelectElement : field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  field.value = was === "" ? " " : "";
  // The field's own setter, not the one React has put over it: this is how a person's typing gets in.
  Object.getOwnPropertyDescriptor(kind.prototype, "value")!.set!.call(field, was);
  tell("input");
  tell("change");
  if (typeof caret !== "number" || field !== document.activeElement) return;
  // A field that writes its own spaces in, as a card number's does, has moved the words along: the caret goes to their end.
  const at = field.value === was ? caret : field.value.length;
  (field as HTMLInputElement).setSelectionRange(at, at);
}
