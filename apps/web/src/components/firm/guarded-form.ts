import { unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useRef, type FormEvent } from "react";
import type { FormState } from "./form-bits";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

/**
 * A form for a server action, for client components only (a hook; kept out of `form-bits.tsx`, which
 * server files import). One submit at a time: a ref, set before React has re-rendered the button off. A
 * thrown action (the network dropped, a database error, a new deploy) answers `failed` in place rather
 * than reaching the page's error boundary; a redirect or not-found from the action still goes through.
 * What was typed stays when the action answers an error (a form `action` would reset it). `onDone` runs
 * on success, with the form.
 */
export function useGuardedForm(run: Action, failed: string, onDone?: (form: HTMLFormElement) => void, initial?: FormState) {
  const inFlight = useRef(false);
  const [state, dispatch, pending] = useActionState(async (prev: FormState, sent: { data: FormData; form: HTMLFormElement }) => {
    let answer: FormState;
    try {
      answer = await run(prev, sent.data);
    } catch (err) {
      unstable_rethrow(err);
      answer = { error: failed };
    }
    inFlight.current = false;
    if (!answer) onDone?.(sent.form);
    return answer;
  }, initial);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    const form = e.currentTarget;
    const data = new FormData(form);
    startTransition(() => dispatch({ data, form }));
  }
  return { state, pending, onSubmit };
}
