"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { FIRST_STEPS, FIRST_STEP_KEY, SITE_LINKS, START_TRIAL, TRIAL_NOTE, type FirstStep } from "@/components/site/links";
import { Button, buttonClass, Dialog } from "@/components/ui";
import { useDemoShell } from "./ui";

/**
 * Every way out of the sample and into an account. The rule: the sample is free to play with, and the moment a visitor
 * reaches for their own work (a client, a file, a team), this asks them to create an account, says what they get, and
 * after sign-up opens the page they were heading for. Nothing here interrupts someone who didn't ask.
 */
export const OWN: Record<FirstStep, { title: string; body: string }> = {
  clients: { title: "Add your own client", body: "This firm is a sample. In your own workspace you can add your clients one by one, or bring them in from a spreadsheet." },
  matters: { title: "Open your own matter", body: "Your workspace keeps each matter with its documents, dates, agreements and invoices, like the ones you see here." },
  docs: { title: "Use your own documents", body: "The demo can’t take files. Your workspace can, and they stay private to your firm." },
  agreements: { title: "Send your own agreement", body: "Start from the same templates, fill in your client, and send it for signature when you’re ready." },
  invoices: { title: "Bill your own client", body: "Set up your firm first, then keep your clients’ invoices beside their matters." },
  calendar: { title: "Put your own dates here", body: "Your deadlines, hearings and meetings, each tied to its matter." },
  meetings: { title: "Add your own meeting", body: "Keep the notes and to-dos from your own calls with the client and matter they’re about." },
  team: { title: "Bring your team", body: "Invite the people you work with, and choose what each of them can see." },
  firm: { title: "Set up your own firm", body: "It takes a few minutes: your name, your practice and your first client. You can work alone or invite your team later." },
};

/** Remembers where they were heading, so the new workspace opens there. */
export function rememberStep(step: FirstStep) {
  try {
    if (FIRST_STEPS[step]) sessionStorage.setItem(FIRST_STEP_KEY, step);
    else sessionStorage.removeItem(FIRST_STEP_KEY);
  } catch {
    // Storage refused: sign-up still works and opens the home page.
  }
}

export function OwnWorkDialog({ step, onClose }: { step: FirstStep; onClose: () => void }) {
  const { signUp } = useDemoShell();
  const { title, body } = OWN[step];
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={body}
      width={440}
      footer={
        <>
          <Button onClick={onClose}>Keep looking around</Button>
          <Button
            variant="primary"
            onClick={() => {
              rememberStep(step);
              signUp();
            }}
          >
            {START_TRIAL}
          </Button>
        </>
      }
    >
      <p className="text-ink-2">{TRIAL_NOTE}</p>
      <p className="mt-4 text-muted">
        Already have an account?{" "}
        <Link href={SITE_LINKS.signIn} className="font-medium text-cta-ink hover:underline">
          Sign in
        </Link>
        . Not ready for a workspace?{" "}
        <Link href={SITE_LINKS.claimSignUp} className="font-medium text-cta-ink hover:underline">
          Create a free lawyer profile
        </Link>
        .
      </p>
    </Dialog>
  );
}

/** A quiet line after something worked in the sample: now do it for real. */
export function NowYours({ step, children, action }: { step: FirstStep; children: ReactNode; action: string }) {
  const { own } = useDemoShell();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-cta-soft px-4 py-3">
      <p className="min-w-0 flex-1 basis-60 text-ink">{children}</p>
      <button type="button" onClick={() => own(step)} className={buttonClass("primary")}>
        {action}
      </button>
    </div>
  );
}
