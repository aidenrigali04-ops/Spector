"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useHydrated } from "./use-layout";

/*
 * The server draws a page before its scripts are here, so on a slow phone it can be read, typed in and pressed a second
 * or two before it's awake. Left alone, React puts its own values back over the words, a button does nothing, and a
 * form loads the page again. What is done inside KeepsEarly in that time is kept, and done again once the page can
 * answer: the words first, then the last press. Links work by themselves, and so does a form with an action.
 */

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

declare global {
  interface Window {
    /** What was done before the page was awake: each field with what it held and where the caret stood, and the button or the form that came last. */
    spectorEarly?: { typed: Map<Field, readonly [was: string | boolean, caret?: number | null]>; pressed: HTMLElement | null };
  }
}

/** Comes with the page and listens from then on. React never hears of a press kept here, so it isn't answered twice. */
const LISTEN = `(function(){
if(window.spectorEarly)return;
var kept=window.spectorEarly={typed:new Map(),pressed:null};
function on(type,then){addEventListener(type,function(e){if(e.target.closest&&e.target.closest("[data-asleep]"))then(e,e.target)},true)}
function typed(e,el){kept.typed.set(el,el.type==="checkbox"||el.type==="radio"?[el.checked]:[el.value,el.selectionStart])}
function keep(e,el){e.preventDefault();e.stopImmediatePropagation();kept.pressed=el}
on("input",typed);on("change",typed);
on("click",function(e,el){var b=el.closest("button");if(b&&b.type==="button")keep(e,b)});
on("submit",function(e,form){if(!form.hasAttribute("action"))keep(e,e.submitter||form)});
})()`;

/**
 * Around a part of a page that's awake all at once: a layout, or a screen whose script is its own. What's in a
 * `<Suspense>` wakes later than the page around it, so it has one of its own, inside the `<Suspense>`. One can hold another.
 */
export function KeepsEarly({ children }: { children: ReactNode }) {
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
      for (const [field, [was, caret]] of [...kept.typed]) {
        if (!mine(field)) continue;
        kept.typed.delete(field);
        retype(field, was, caret);
      }
      const last = kept.pressed;
      if (!last || !mine(last)) return;
      kept.pressed = null;
      if (last instanceof HTMLFormElement) last.requestSubmit();
      else last.click();
    });
  }, [awake]);
  return (
    <div ref={box} data-asleep={awake ? undefined : ""} className="contents">
      {awake ? null : <script dangerouslySetInnerHTML={{ __html: LISTEN }} />}
      {children}
    </div>
  );
}

/** Makes a change again so that React takes it for typing: it passes over a value it already knows. */
function retype(field: Field, was: string | boolean, caret: number | null | undefined) {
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
  if (typeof caret === "number" && field === document.activeElement) (field as HTMLInputElement).setSelectionRange(caret, caret);
}
