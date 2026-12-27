"use client";

import { useActionState, useState } from "react";
import { join, newPassword, takeLink } from "@/app/(paper)/(portal)/portal/[address]/actions";
import type { LinkOffer, PortalFirm } from "@/server/portal/client";
import { FirmButton, firmButtonClass } from "./firm-page";
import { EMPTY_FORM, PASSWORD_RULE_COPY } from "./forms";
import { DoorHelp, PortalDoor } from "./portal-frame";
import { EmailField, PasswordField, PortalForm, SentFrom, SignInForm } from "./portal-sign-in";

/*
 * A link the firm passed on. The first time, or after forgetting: the email address it was made for, and a password of
 * their own. Someone with a password already signs in with it instead, so everything stays in one place. Signed in
 * already, it's one press; or a new password, when someone at the firm other than whoever made this link could know the
 * one they have.
 */

export function PortalJoin({
  address,
  token,
  to = null,
  firm,
  link,
}: {
  address: string;
  token: string;
  /** What they're asked for, when the link goes on to it. */
  to?: string | null;
  firm: PortalFirm;
  link: LinkOffer | null;
}) {
  const [state, action, pending] = useActionState(join, EMPTY_FORM);
  const [renewed, renew, renewing] = useActionState(newPassword, EMPTY_FORM);
  const [, add, adding] = useActionState(takeLink, undefined);
  const [has, setHas] = useState(false);
  const [changing, setChanging] = useState(false);
  if (link === null || state.closed || renewed.closed) {
    return (
      <PortalDoor firm={firm} title="This link doesn't open any more" said="A link works once, for seven days. If you chose a password already, you can sign in with it.">
        <a href={`/portal/${address}${to ? `/requests/${to}` : ""}`} className={firmButtonClass("mt-8")}>
          Sign in
        </a>
        <DoorHelp title="Need a new link?">Ask {firm.firm} for one.</DoorHelp>
      </PortalDoor>
    );
  }
  if (link.offer === "password" || (link.offer === "yours" && changing)) {
    return (
      <PortalDoor
        firm={firm}
        title="Choose a new password"
        said={
          link.offer === "password"
            ? `This link needs one. It opens what ${firm.firm} shared with it, and everything you see here now.`
            : `It opens what ${firm.firm} shared with this link, and everything you see here now.`
        }
      >
        <PortalForm from={{ address, token, to }} state={renewed} action={renew} pending={renewing} send={to ? "Set password and continue" : "Set password and go to my portal"} sending="Setting up…">
          {/* For whatever keeps their passwords: which one this replaces. */}
          <input type="text" name="email" autoComplete="username" value={link.email} readOnly hidden />
          <PasswordField label="New password" autoComplete="new-password" hint={PASSWORD_RULE_COPY} state={renewed} />
        </PortalForm>
        {link.offer === "yours" ? <Switch onSwitch={() => setChanging(false)}>Keep the password I have</Switch> : null}
      </PortalDoor>
    );
  }
  if (link.offer === "yours") {
    return (
      <PortalDoor firm={firm} title="You're signed in already" said={`Add what ${firm.firm} shared with this link to your portal.`}>
        <form
          action={add}
          onSubmit={(e) => {
            if (adding) e.preventDefault();
          }}
          className="mt-8"
        >
          <SentFrom address={address} token={token} to={to} />
          <FirmButton type="submit" busy={adding} className="w-full">
            {to ? "Add it and continue" : "Add it and go to my portal"}
          </FirmButton>
        </form>
        <Switch onSwitch={() => setChanging(true)}>Choose a new password instead</Switch>
      </PortalDoor>
    );
  }
  if (has) {
    return (
      <PortalDoor firm={firm} title="Sign in to your portal" said={`Sign in to add what ${firm.firm} shared with this link to your portal.`}>
        <SignInForm address={address} token={token} to={to} />
        <Switch onSwitch={() => setHas(false)}>I don&apos;t have a password yet</Switch>
      </PortalDoor>
    );
  }
  return (
    <PortalDoor
      firm={firm}
      title="Set up your sign-in"
      said={to ? `Choose a password, and see what ${firm.firm} asked you for.` : `Choose a password, and everything ${firm.firm} shares with you is in one place.`}
    >
      <PortalForm from={{ address, token, to }} state={state} action={action} pending={pending} send="Set password and sign in" sending="Setting up…">
        <EmailField state={state} hint={`Use the address ${firm.firm} has for you.`} />
        <PasswordField label="Choose a password" autoComplete="new-password" hint={PASSWORD_RULE_COPY} state={state} />
      </PortalForm>
      <Switch onSwitch={() => setHas(true)}>I already have a password here</Switch>
    </PortalDoor>
  );
}

function Switch({ onSwitch, children }: { onSwitch: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onSwitch}
      className="mt-2 min-h-12 w-full rounded-md text-[16px] font-semibold text-[var(--brand-soft-text)] underline-offset-[3px] outline-[var(--brand-soft-text)] hover:underline focus-visible:outline-2"
    >
      {children}
    </button>
  );
}
