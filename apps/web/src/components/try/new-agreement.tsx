"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AgreementAbout } from "@/components/composer/composer-parts";
import { Button, Dialog, Field, Select } from "@/components/ui";
import { templateAsked } from "@/lib/template-asked";
import { ME, memberName } from "./data/people";
import { AGREEMENT_TEMPLATES } from "./data/templates";
import { termsFor } from "./data/work";
import { add, clientName, newId, useDemo } from "./store";
import type { AgreementTemplate, Demo, Signer } from "./types";
import { TRY } from "./ui";

/** The matters an agreement can be for: the open ones, and all of the client's that the sentence names, theirs first. */
function mattersFor(d: Demo, about: AgreementAbout | undefined) {
  const theirs = d.matters.filter((m) => m.client === about?.client?.id);
  return [...theirs, ...d.matters.filter((m) => m.stage !== "Closed" && !theirs.includes(m))];
}

/** Starts an agreement from a template, or from a sentence that says which one and for whom ("an engagement letter for Marisol Dean"). */
export function StartAgreement({ template, about, onClose }: { template: AgreementTemplate | null; about?: AgreementAbout; onClose: () => void }) {
  const d = useDemo();
  const router = useRouter();
  const matters = mattersFor(d, about);
  const [picked, setPicked] = useState(() => template ?? templateAsked(about?.asks ?? "", AGREEMENT_TEMPLATES) ?? AGREEMENT_TEMPLATES[0]!);
  const [matter, setMatter] = useState(about?.matter ?? matters[0]?.id ?? "");
  const start = () => {
    const m = d.matters.find((x) => x.id === matter);
    const c = d.clients.find((x) => x.id === m?.client);
    if (!m || !c) return;
    const id = newId("ag");
    const who = (key: string, label: string): Pick<Signer, "name" | "email"> => {
      if (key === "client") return { name: c.contact, email: c.email };
      if (key === "firm") return { name: memberName(ME), email: "dana@marrowlisle.example" };
      return { name: m.other[0]?.name ?? label, email: "signer@otherside.example" };
    };
    add("agreements", {
      id, name: picked.name, template: picked.id, client: c.id, matter: m.id, status: "draft", approval: null, value: null, updated: d.today, body: picked.body, terms: termsFor(d.today, c.id, m.id),
      signers: picked.roles.map((r) => ({ key: r.key, status: "pending", on: null, ...who(r.key, r.label) })),
      history: [{ on: d.today, what: `You created this from ${picked.name}` }],
    });
    router.push(`${TRY}/agreements/${id}`);
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={template ? picked.name : "New agreement"}
      description={template ? picked.about : undefined}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={start} disabled={!matter}>
            Create draft
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {template ? null : (
          <Field label="Template" hint={picked.about}>
            {({ id, describedBy }) => <Select id={id} aria-describedby={describedBy} value={picked.id} onValueChange={(v) => setPicked(AGREEMENT_TEMPLATES.find((t) => t.id === v)!)} options={AGREEMENT_TEMPLATES.map((t) => ({ value: t.id, label: t.name }))} />}
          </Field>
        )}
        <Field label="Matter" hint="Names, dates and your usual rates are filled in for you.">
          {({ id, describedBy }) => <Select id={id} aria-describedby={describedBy} value={matter} onValueChange={setMatter} options={matters.map((m) => ({ value: m.id, label: `${m.name} (${clientName(d, m.client)})` }))} />}
        </Field>
      </div>
    </Dialog>
  );
}
