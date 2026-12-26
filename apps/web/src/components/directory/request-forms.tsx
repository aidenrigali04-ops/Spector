"use client";

import { EFFECTIVE } from "@/components/site/legal/facts";
import { clsx } from "clsx";
import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { Field, fieldClass } from "@/components/ui/field";
import { siteButton } from "@/components/site/buttons";
import { askForConsultation, inviteToInterview, type ConsultResult, type InviteResult } from "./actions";

/* The one thing to do on a published page: ask a lawyer for a consultation, or invite a student to interview. */

const INPUT = clsx(fieldClass, "h-10 px-3");

function Sent({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="site-card flex items-start gap-3 rounded-[20px] p-6">
      <CircleCheck className="mt-0.5 size-5 shrink-0 text-ok-mark" aria-hidden="true" />
      <div>
        <p className="text-[16px] font-medium text-ink">{title}</p>
        <p className="mt-1 text-[14.5px] leading-6 text-ink-2">{children}</p>
      </div>
    </div>
  );
}

export function ConsultationForm({ slug, name }: { slug: string; name: string }) {
  const [state, send, pending] = useActionState<ConsultResult | null, FormData>(askForConsultation, null);
  // What was typed survives a refused send (React clears an action's form).
  const [typed, setTyped] = useState({ name: "", email: "", phone: "", message: "", others: "" });
  const errors = state && !state.ok ? state.errors : {};
  const bind = (key: keyof typeof typed) => ({ name: key, value: typed[key], onChange: (e: { target: { value: string } }) => setTyped((t) => ({ ...t, [key]: e.target.value })) });
  if (state?.ok)
    return (
      <Sent title="Your request is on its way">
        {name} checks they&rsquo;re free to take your case, then replies to {typed.email || "the address you gave"}. Until you both agree to it, they aren&rsquo;t your lawyer. If your case has a deadline, ask{" "}
        <Link href="/lawyers" className="font-medium text-cta-ink underline decoration-cta-line underline-offset-4">
          another lawyer
        </Link>{" "}
        too.
      </Sent>
    );
  return (
    <section aria-labelledby="consult-title" className="site-card rounded-[20px] p-6">
      <h2 id="consult-title" className="scroll-mt-24 text-[19px] font-medium tracking-[-0.02em] text-ink">
        Request a consultation
      </h2>
      <p className="mt-1 flex items-center gap-1.5 text-[13.5px] font-medium text-ok">
        <span aria-hidden="true" className="size-2 rounded-full bg-ok-mark" /> Taking new clients
      </p>
      <form action={send} noValidate className="mt-5 flex flex-col gap-4">
        <input type="hidden" name="slug" value={slug} />
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
          <label>
            Website <input name="website" tabIndex={-1} autoComplete="off" />
          </label>
        </div>
        <Field label="Your name" error={errors.name}>
          {({ id, describedBy, invalid }) => <input id={id} {...bind("name")} autoComplete="name" required aria-describedby={describedBy} aria-invalid={invalid} className={INPUT} />}
        </Field>
        <Field label="Email" error={errors.email}>
          {({ id, describedBy, invalid }) => <input id={id} {...bind("email")} type="email" autoComplete="email" required aria-describedby={describedBy} aria-invalid={invalid} className={INPUT} />}
        </Field>
        <Field label="Phone" optional error={errors.phone}>
          {({ id, describedBy, invalid }) => <input id={id} {...bind("phone")} type="tel" autoComplete="tel" aria-describedby={describedBy} aria-invalid={invalid} className={INPUT} />}
        </Field>
        <Field label="What's it about?" error={errors.message} hint="A line or two. Leave out anything confidential for now.">
          {({ id, describedBy, invalid }) => (
            <textarea id={id} {...bind("message")} rows={4} maxLength={2000} required aria-describedby={describedBy} aria-invalid={invalid} className={clsx(fieldClass, "px-3 py-2")} />
          )}
        </Field>
        <Field label="Who else is involved?" optional error={errors.others} hint="A spouse, a business, the other side: one name per line. The lawyer checks they're free to help you.">
          {({ id, describedBy, invalid }) => (
            <textarea id={id} {...bind("others")} rows={2} aria-describedby={describedBy} aria-invalid={invalid} className={clsx(fieldClass, "px-3 py-2")} />
          )}
        </Field>
        {errors.form ? (
          <p role="alert" className="text-[14px] text-danger">
            {errors.form}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className={siteButton("primary", "disabled:opacity-60")}>
          {pending ? "Sending…" : "Send request"}
        </button>
        <p className="text-[12.5px] leading-5 text-muted">Sending this doesn&rsquo;t make you a client. That starts when you and the lawyer agree to it.{" "}
          {EFFECTIVE ? (
            <Link href="/privacy" target="_blank" className="underline underline-offset-2">
              How we handle what you send
            </Link>
          ) : null}
        </p>
      </form>
    </section>
  );
}

export function InviteForm({ slug, name, firmName }: { slug: string; name: string; firmName: string }) {
  const first = name.split(" ")[0] || name;
  const [message, setMessage] = useState("");
  const [times, setTimes] = useState(["", "", ""]);
  const [state, setState] = useState<InviteResult | null>(null);
  const [pending, start] = useTransition();
  const errors = state && !state.ok ? state.errors : {};
  const send = () =>
    start(async () => {
      // The boxes hold the reader's own clock; the server gets the moment itself.
      const at = times.map((t) => (t && !Number.isNaN(Date.parse(t)) ? new Date(t).toISOString() : ""));
      setState(await inviteToInterview(slug, { message, times: at }));
    });
  if (state?.ok)
    return (
      <Sent title={`${first} has your invitation`}>
        You&rsquo;ll see the answer in{" "}
        <Link href="/settings/profile/requests" className="font-medium text-cta-ink underline decoration-cta-line underline-offset-4">
          your requests
        </Link>
        .
      </Sent>
    );
  return (
    <section aria-labelledby="invite-title" className="site-card rounded-[20px] p-6">
      <h2 id="invite-title" className="text-[19px] font-medium tracking-[-0.02em] text-ink">
        Invite to interview
      </h2>
      <p className="mt-1 text-[14px] text-ink-2">From {firmName}. {first} picks a time or writes back.</p>
      <form
        noValidate
        className="mt-5 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <Field label="Message" error={errors.message}>
          {({ id, describedBy, invalid }) => (
            <textarea id={id} value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={2000} aria-describedby={describedBy} aria-invalid={invalid} className={clsx(fieldClass, "px-3 py-2")} />
          )}
        </Field>
        <fieldset className="flex flex-col gap-2" aria-describedby="invite-times-note">
          <legend className="mb-1.5 text-sm font-medium text-ink">Times that work for you</legend>
          {times.map((t, i) => (
            <input
              key={i}
              type="datetime-local"
              aria-label={`Time ${i + 1}${i > 0 ? ", optional" : ""}`}
              aria-invalid={Boolean(errors.times) && i === 0}
              value={t}
              onChange={(e) => setTimes((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
              className={INPUT}
            />
          ))}
          <p id="invite-times-note" className={clsx("text-xs", errors.times ? "text-danger" : "text-muted")}>
            {errors.times ?? "Offer up to three, in your own time zone."}
          </p>
        </fieldset>
        {errors.form ? (
          <p role="alert" className="text-[14px] text-danger">
            {errors.form}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className={siteButton("primary", "disabled:opacity-60")}>
          {pending ? "Sending…" : "Send invitation"}
        </button>
      </form>
    </section>
  );
}
