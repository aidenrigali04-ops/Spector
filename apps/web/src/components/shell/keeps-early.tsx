"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useHydrated } from "./use-layout";

/*
 * The server draws a page before its scripts are here, so on a slow phone it can be read, typed in and pressed a second
 * or two before it's awake. Left alone, React puts its own values back over the words, a button does nothing, and a
 * form loads the page again. What is done inside KeepsEarly in that time is kept, and done again once the page can
 * answer, in the order it was done: so words typed after a button that fills them in stay, and what's sent has both.
 * Links work by themselves, and so does a form with an action.
 */

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
interface Step {
  el: HTMLElement;
  /** What a field held and where the caret stood; null for a tick box or a choice drawn as a button. Not there for a press. */
  was?: readonly [value: string | boolean, caret?: number | null] | null;
}

declare global {
  interface Window {
    /** What was done before the page was awake, in order. Between two presses, each field and choice is there once, as it was left. */
    spectorEarly?: { steps: Step[] };
  }
}

/**
 * Comes with the page and listens from then on. React never hears of a press kept here, so it isn't answered twice.
 * Pressing again what didn't answer is one press. Sending a form, or opening a menu or a dialog, is kept only when it's
 * the last thing done: whoever went on typing or pressed something else wasn't done, and sending can't be taken back.
 */
const LISTEN = `(function(){
if(window.spectorEarly)return;
var kept=window.spectorEarly={steps:[]};
function on(type,then){addEventListener(type,function(e){if(e.target.closest&&e.target.closest("[data-asleep]"))then(e,e.target)},true)}
function add(el,was){var all=kept.steps,i=all.length;while(i--&&all[i].was!==undefined)if(all[i].el===el){all.splice(i,1);if(was===null&&el.getAttribute("role")!=="radio")return;break}all.push({el:el,was:was})}
function typed(e,el){add(el,el.type==="checkbox"||el.type==="radio"?[el.checked]:[el.value,el.selectionStart])}
function more(el,press){kept.steps=kept.steps.filter(function(s){var b=s.el,form=b.tagName==="FORM"?b:b.type==="submit"&&b.form;
return s.was!==undefined||b!==el&&!b.hasAttribute("aria-haspopup")&&!(form&&(press||form===el.form))})}
function stop(e){e.preventDefault();e.stopImmediatePropagation()}
function keep(e,el){stop(e);more(el,true);kept.steps.push({el:el})}
on("input",function(e,el){typed(e,el);more(el)});on("change",typed);
on("click",function(e,el){var b=el.closest("button"),role=b&&b.getAttribute("role");if(!b)return;
if(role==="checkbox"||role==="switch"||role==="radio"){stop(e);more(b);add(b,null)}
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
    // Where the caret is now: they may have moved it since the last word.
    const here = document.activeElement;
    const typing = here instanceof HTMLInputElement || here instanceof HTMLTextAreaElement ? ([here.value, here.selectionStart, here.selectionEnd] as const) : null;
    // After React's own work, so that each change is drawn before the next is made.
    queueMicrotask(() => {
      const now = kept.steps.filter(({ el }) => mine(el));
      kept.steps = kept.steps.filter((s) => !now.includes(s));
      for (const { el, was } of now) {
        // A press before this one may have taken it off the page.
        if (!mine(el)) continue;
        if (was) retype(el as Field, was[0], el === here && typing?.[0] === was[0] ? [typing[1], typing[2]] : [was[1], was[1]]);
        else if (el instanceof HTMLFormElement) el.requestSubmit();
        // A menu opens as it's pressed, and not on the click after.
        else if (el.getAttribute("aria-haspopup") === "menu") el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
        // Drawn at once, so that the next one finds this one done.
        else flushSync(() => el.click());
      }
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
function retype(field: Field, was: string | boolean, [from, to]: readonly [from?: number | null, to?: number | null]) {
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
  if (typeof from !== "number" || typeof to !== "number" || field !== document.activeElement) return;
  // A field that writes its own spaces in, as a card number's does, has moved the words along: the caret goes to their end.
  const moved = field.value !== was;
  (field as HTMLInputElement).setSelectionRange(moved ? field.value.length : from, moved ? field.value.length : to);
}
