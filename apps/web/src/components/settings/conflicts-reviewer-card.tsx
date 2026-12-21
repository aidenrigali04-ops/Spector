"use client";

import { useState, useTransition } from "react";
import { saveConflictsReviewer, type ReviewerSaved } from "@/app/(paper)/(app)/settings/firm/actions";
import type { ConflictsReviewerSetting } from "@/server/conflicts-reviewer";
import { Card, CardBody, CardDescription, CardHeader, CardTitle, Select } from "../ui";

const NOBODY = "none";

/** Settings → Firm: who is asked when a party joins a matter after its conflicts were cleared. */
export function ConflictsReviewerCard({ setting }: { setting: ConflictsReviewerSetting }) {
  const [value, setValue] = useState(setting.reviewerId ?? NOBODY);
  const [message, setMessage] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const current = setting.choices.find((c) => c.id === setting.reviewerId);

  const save = (next: string) => {
    const before = value;
    setValue(next);
    setMessage(null);
    startTransition(async () => {
      let result: ReviewerSaved;
      try {
        result = await saveConflictsReviewer(next === NOBODY ? null : next);
      } catch {
        result = { ok: false, message: "Couldn't save. Try again." };
      }
      if (result.ok) setMessage({ tone: "ok", text: "Saved" });
      else {
        setValue(before);
        setMessage({ tone: "danger", text: result.message });
      }
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Conflicts reviewer</CardTitle>
        <CardDescription>
          When a party is added to a matter after its conflicts were cleared, the matter goes on hold and this person is asked, privately,
          whether to reopen the check. With no one named, the firm&apos;s owners and admins are asked.
        </CardDescription>
      </CardHeader>
      <CardBody>
        {setting.canEdit ? (
          <div className="flex max-w-sm flex-col gap-1.5">
            <Select
              aria-label="Conflicts reviewer"
              value={value}
              disabled={pending}
              onValueChange={save}
              options={[{ value: NOBODY, label: "No one: owners and admins" }, ...setting.choices.map((c) => ({ value: c.id, label: c.name }))]}
            />
            {message ? (
              <p role={message.tone === "danger" ? "alert" : "status"} className={message.tone === "danger" ? "text-xs text-danger" : "text-xs text-muted"}>
                {message.text}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-ink">{current ? current.name : "No one named: the firm's owners and admins are asked."}</p>
        )}
      </CardBody>
    </Card>
  );
}
