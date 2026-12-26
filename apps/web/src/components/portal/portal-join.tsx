"use client";

import { clsx } from "clsx";
import { useActionState, useState } from "react";
import { join, newPassword, takeLink } from "@/app/(paper)/(portal)/portal/[address]/actions";
import type { LinkOffer, PortalFirm } from "@/server/portal/client";
import { BRAND_LINK, FirmButton, MUTED } from "./firm-page";
import { EMPTY_FORM, PASSWORD_RULE_COPY } from "./forms";
import { PortalCard, PortalFrame } from "./portal-frame";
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
      <PortalFrame firm={firm} narrow>
        <PortalCard title="This link doesn't open any more" said={`A link works once, for seven days. Ask ${firm.firm} for a new one.`}>
          <p className="mt-4 text-sm">
            Already chose a password?{" "}
            <a href={`/portal/${address}${to ? `/requests/${to}` : ""}`} className={BRAND_LINK}>
              Sign in
            </a>
          </p>
        </PortalCard>
      </PortalFrame>
    );
  }
  if (link.offer === "password" || (link.offer === "yours" && changing)) {
    return (
      <PortalFrame firm={firm} narrow>
        <PortalCard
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
        </PortalCard>
      </PortalFrame>
    );
  }
  if (link.offer === "yours") {
    return (
      <PortalFrame firm={firm} narrow>
        <PortalCard title="You're signed in already" said={`Add what ${firm.firm} shared with this link to your portal.`}>
          <form
            action={add}
            onSubmit={(e) => {
              if (adding) e.preventDefault();
            }}
            className="mt-6"
          >
            <SentFrom address={address} token={token} to={to} />
            <FirmButton type="submit" busy={adding} className="w-full">
              {to ? "Add it and continue" : "Add it and go to my portal"}
            </FirmButton>
          </form>
          <Switch onSwitch={() => setChanging(true)}>Choose a new password instead</Switch>
        </PortalCard>
      </PortalFrame>
    );
  }
  return (
    <PortalFrame firm={firm} narrow>
      {has ? (
        <PortalCard title="Sign in" said={`Sign in to add what ${firm.firm} shared with this link to your portal.`}>
          <SignInForm address={address} token={token} to={to} />
          <Switch onSwitch={() => setHas(false)}>I don&apos;t have a password yet</Switch>
        </PortalCard>
      ) : (
        <PortalCard title="Set up your sign-in" said={to ? `Choose a password, and see what ${firm.firm} asked you for.` : `See your agreements and updates from ${firm.firm} in one place.`}>
          <PortalForm from={{ address, token, to }} state={state} action={action} pending={pending} send="Set password and sign in" sending="Setting up…">
            <EmailField state={state} hint="The address the firm has for you." />
            <PasswordField label="Choose a password" autoComplete="new-password" hint={PASSWORD_RULE_COPY} state={state} />
          </PortalForm>
          <Switch onSwitch={() => setHas(true)}>I already have a password here</Switch>
        </PortalCard>
      )}
    </PortalFrame>
  );
}

function Switch({ onSwitch, children }: { onSwitch: () => void; children: React.ReactNode }) {
  return (
    <p className={clsx("mt-5 text-sm", MUTED)}>
      <button type="button" onClick={onSwitch} className={BRAND_LINK}>
        {children}
      </button>
    </p>
  );
}
