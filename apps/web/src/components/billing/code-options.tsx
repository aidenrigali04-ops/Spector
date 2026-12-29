import { ACTIVITY_CODES, billingCodeLabel, isActivityCode, isTaskCode, TASK_SETS } from "@spector/core";

/*
 * The choices in a task code's and an activity code's list (M5, Slice 5d), None first. A code the lists don't have, one
 * brought in from elsewhere, stays a choice where it is.
 */

export function TaskOptions({ current }: { current: string }) {
  return (
    <>
      <option value="">None</option>
      {current && !isTaskCode(current) ? <option value={current}>{current}</option> : null}
      {TASK_SETS.map((set) => (
        <optgroup key={set.id} label={set.label}>
          {set.codes.map((c) => (
            <option key={c.code} value={c.code}>
              {billingCodeLabel(c.code)}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

export function ActivityOptions({ current }: { current: string }) {
  return (
    <>
      <option value="">None</option>
      {current && !isActivityCode(current) ? <option value={current}>{current}</option> : null}
      {ACTIVITY_CODES.map((c) => (
        <option key={c.code} value={c.code}>
          {billingCodeLabel(c.code)}
        </option>
      ))}
    </>
  );
}
