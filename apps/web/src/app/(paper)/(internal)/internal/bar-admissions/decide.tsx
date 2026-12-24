"use client";

import { useState, useTransition } from "react";
import { Button, Input } from "@/components/ui";
import { decide } from "./actions";

export function Decide({ id, name }: { id: string; name: string }) {
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const send = (verified: boolean) =>
    start(async () => {
      const r = await decide({ id, verified, note });
      if (!r.ok) setProblem(r.message ?? null);
    });
  return (
    <div className="flex w-full max-w-xs flex-col gap-2">
      <Input aria-label={`Note to ${name}`} placeholder="Note to them, if it doesn't match" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      <div className="flex gap-2">
        <Button type="button" variant="primary" disabled={pending} onClick={() => send(true)} aria-label={`Verify ${name}`}>
          Verify
        </Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => send(false)} aria-label={`${name} doesn't match`}>
          Doesn&apos;t match
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
