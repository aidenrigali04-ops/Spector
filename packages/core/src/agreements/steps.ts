/*
 * An agreement's way from draft to filed, as ordered steps: the draft, its approval to send (when one was asked for),
 * each place in the signing order, the client's record, and the copies for whoever is outside the firm. One model for
 * every bar, chip and number that shows how far it has gone, so they can't disagree.
 */
import { expiresSoon } from "./desk";
import { ago, shortName, until } from "./format";
import type { AgreementStatus, RecipientRole, RecipientStatus } from "./status";

export type StepKind = "draft" | "approval" | "sign" | "filed" | "copies";

/** Done; where it is now; still to come; where it ended without finishing; and what that ending left undone. */
export type StepState = "done" | "current" | "todo" | "stopped" | "skipped";

export interface SigningStep {
  key: string;
  kind: StepKind;
  /** Whose step it is, or what happens: "You sign", "Filed to Clients". */
  label: string;
  /** Where it stands, in a few words: "Gets the link after you". */
  detail: string;
  /** The people's full names, for a label that only has room for first names. */
  names: string | null;
  state: StepState;
  /** `warn` asks the firm to do something; `ok` is ready; `danger` was refused. */
  tone: "neutral" | "blue" | "ok" | "warn" | "danger";
  /** The recipients whose step it is, by id. */
  recipients: string[];
}

export interface StepsRecipient {
  id: string;
  name: string;
  role: RecipientRole;
  status: RecipientStatus;
  signing_order: number;
  viewed_at: string | null;
  completed_at: string | null;
  /** Someone at the firm: they sign in Spector, and nothing is passed on to them. */
  in_app: boolean;
}

/** As much of an agreement as its steps are worked out from. */
export interface StepsAgreement {
  status: AgreementStatus;
  client_name: string;
  owner_id: string;
  owner_name: string | null;
  signing_order: boolean;
  sent_at: string | null;
  expires_at: string | null;
  completed_at: string | null;
  voided_at: string | null;
  recipients: StepsRecipient[];
  /** The reader's own place on it. */
  me: { recipient_id: string } | null;
  approval: {
    status: "pending" | "approved" | "changes" | null;
    approver_id: string | null;
    approver_name: string | null;
    requested_at: string | null;
    decided_at: string | null;
    current: boolean;
    approver_can_decide: boolean;
  };
  /** A draft that can't go out yet, whoever approved it: something in `sendProblems`. */
  unready?: boolean;
  /** The messages the firm passes on, newest first. */
  outbox: { kind: string; recipient_id: string | null; to_name: string; handled_at: string | null }[];
}

/** "just now" and "yesterday" inside a line; a date keeps its capital. */
const inLine = (when: string) => when.replace(/^(Just now|Yesterday)$/, (w) => w.toLowerCase());

const finished = (r: { status: RecipientStatus }) => r.status === "signed" || r.status === "approved";

const list = (names: string[]) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export function signingSteps(a: StepsAgreement, reader: { id: string }, now: Date, timeZone = "UTC"): SigningStep[] {
  // Something read after the page was (a colleague just asked for approval) is "just now", never still to come.
  const sentence = (iso: string | null) => (iso ? ago(iso, new Date(Math.max(now.getTime(), new Date(iso).getTime())), timeZone) : "");
  const when = (iso: string | null) => (iso ? inLine(sentence(iso)) : null);
  const draft = a.status === "draft";
  const out = a.status === "sent" || a.status === "viewed";
  const ended = a.status === "declined" || a.status === "expired" || a.status === "voided";
  const x = a.approval;

  // First names; "Marcus H." and "Marcus L." when two people on it share one, in full when that's the same too.
  const everyone = [...new Set([...a.recipients.map((r) => r.name.trim()), ...(x.approver_name ? [x.approver_name.trim()] : [])])];
  const initialled = (name: string) => `${shortName(name)} ${name.trim().split(/\s+/).at(-1)!.charAt(0)}.`;
  const alone = (name: string, as: (n: string) => string) => everyone.filter((n) => as(n).toLowerCase() === as(name).toLowerCase()).length < 2;
  const short = (name: string) => (alone(name, shortName) ? shortName(name) : alone(name, initialled) ? initialled(name) : name.trim());
  const isMe = (r: StepsRecipient) => r.id === a.me?.recipient_id;
  const called = (r: StepsRecipient) => (isMe(r) ? "you" : short(r.name));
  const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  const steps: SigningStep[] = [];

  // ── The draft ──
  const changed = draft && x.status === "approved" && !x.current;
  const asked = draft && x.status === "pending";
  const ready = draft && x.status === "approved" && x.current;
  const back = draft && x.status === "changes";
  steps.push({
    key: "draft",
    kind: "draft",
    label: "Draft",
    detail: !draft
      ? a.sent_at
        ? `Sent ${when(a.sent_at)}`
        : "Sent"
      : asked
        ? "Ready for approval"
        : ready
          ? "Approved as it is"
          : back
            ? "Changes asked for"
            : changed
              ? "Changed since it was approved"
              : a.owner_id === reader.id
                ? "You're editing it"
                : a.owner_name
                  ? `${shortName(a.owner_name)}'s draft`
                  : "Not sent yet",
    names: null,
    state: draft && !asked && !ready ? "current" : "done",
    tone: draft && !asked && !ready ? (back || changed ? "warn" : "blue") : "ok",
    recipients: [],
  });

  // ── Its approval to send: only once someone was asked; nobody asked, it sends without one ──
  if (x.status !== null && (draft || x.status === "approved")) {
    const you = x.approver_id === reader.id;
    const who = you ? "You" : x.approver_name ? short(x.approver_name) : "A lawyer";
    const given = x.status === "approved" && !changed;
    steps.push({
      key: "approval",
      kind: "approval",
      label: given ? `${who} approved` : you ? "You approve" : `${who} approves`,
      detail: !draft
        ? sentence(x.decided_at)
        : ready
          ? a.unready
            ? "Not ready to send yet"
            : "Ready to send"
          : asked
            ? !x.approver_can_decide
              ? "Can't approve it any more"
              : you
                ? "Waiting on you"
                : x.requested_at
                  ? `Asked ${when(x.requested_at)}`
                  : "Asked"
            : "Ask again before it's sent",
      names: x.approver_name,
      // Approved and not sent yet, it stays the step it's on: the next thing is to send it.
      state: !draft ? "done" : asked || ready ? "current" : "todo",
      tone: given ? (ready && a.unready ? "warn" : "ok") : asked ? (x.approver_can_decide ? "blue" : "warn") : "neutral",
      recipients: [],
    });
  }

  // ── Who signs: one step for each place in the order, one for everyone when there's no order ──
  const signers = a.recipients.filter((r) => r.role !== "cc");
  const places = a.signing_order ? [...new Set(signers.map((r) => r.signing_order))].sort((p, q) => p - q) : signers.length > 0 ? [0] : [];
  const groups = places.map((place) => signers.filter((r) => !a.signing_order || r.signing_order === place));
  const isDone = (g: StepsRecipient[]) => g.every(finished);
  /** Where it is: the first place not finished. A refusal is where it ended, wherever it falls. */
  const refused = a.status === "declined" ? groups.findIndex((g) => g.some((r) => r.status === "declined")) : -1;
  const at = refused >= 0 ? refused : groups.findIndex((g) => !isDone(g));
  const unsentTo = (r: StepsRecipient) => {
    const newest = a.outbox.find((m) => m.recipient_id === r.id && (m.kind === "request" || m.kind === "reminder"));
    return r.status === "sent" && !r.in_app && newest !== undefined && newest.handled_at === null;
  };

  if (groups.length === 0 && draft) {
    steps.push({ key: "sign", kind: "sign", label: "Who signs?", detail: "Add them in Recipients", names: null, state: "todo", tone: "warn", recipients: [] });
  }

  groups.forEach((g, i) => {
    const me = g.some(isMe);
    const only = g.length === 1 ? g[0]! : null;
    const approves = g.every((r) => r.role === "approver");
    const mixed = !approves && g.some((r) => r.role === "approver");
    const verb = mixed ? "sign or approve" : approves ? "approve" : "sign";
    // The reader first, as they'd say it: "You and Marcus sign".
    const people = [...g].sort((p, q) => Number(isMe(q)) - Number(isMe(p)));
    const subject = g.length > 2 ? `${g.length} people` : capital(people.map(called).join(" and "));
    const plain = only && !me ? `${subject} ${verb}s` : `${subject} ${verb}`;
    const done = isDone(g);
    const past = mixed ? "signed or approved" : approves ? "approved" : "signed";
    const open = g.filter((r) => !finished(r));
    const signedSoFar = g.length - open.length;

    let label = plain;
    let detail: string;
    let state: StepState;
    let tone: SigningStep["tone"] = "neutral";
    if (done) {
      label = `${subject} ${past}`;
      detail = sentence(g.map((r) => r.completed_at).filter((t) => t !== null).sort().at(-1) ?? null);
      state = "done";
      tone = "ok";
    } else if (ended) {
      state = i === at ? "stopped" : "skipped";
      const decliner = g.find((r) => r.status === "declined");
      if (state === "skipped") detail = "It didn't get this far";
      else if (decliner) {
        label = `${capital(called(decliner))} declined`;
        detail = sentence(decliner.completed_at);
        tone = "danger";
      } else {
        label = only ? `${subject} didn't ${verb}` : `Not everyone ${past}`;
        detail = a.status === "expired" ? `Expired ${when(a.expires_at) ?? ""}`.trim() : `Voided ${when(a.voided_at) ?? ""}`.trim();
        tone = a.status === "expired" ? "warn" : "neutral";
      }
    } else if (out && i === at) {
      state = "current";
      tone = "blue";
      const links = open.filter(unsentTo).length;
      if (expiresSoon(a, now)) {
        detail = new Date(a.expires_at!).getTime() <= now.getTime() ? "Expires now" : `Expires ${until(a.expires_at!, now, timeZone)}`;
        tone = "warn";
      } else if (open.some(isMe)) detail = "Your turn";
      else if (links > 0) {
        detail = links === 1 ? "Link to pass on" : `${links} links to pass on`;
        tone = "warn";
      } else if (signedSoFar > 0) detail = `${signedSoFar} of ${g.length} ${past}`;
      else if (only) detail = only.status === "viewed" ? `Opened ${when(only.viewed_at) ?? "it"}` : only.in_app ? `${capital(verb)}s in Spector` : "Hasn't opened it yet";
      else {
        const opened = g.filter((r) => r.status === "viewed").length;
        detail = opened > 0 ? `${opened} of ${g.length} opened it` : "Nobody has opened it yet";
      }
    } else {
      state = "todo";
      const before = groups[i - 1];
      if (before) {
        const whom = before.length > 2 ? `all ${before.length}` : before.length === 2 ? "both" : called(before[0]!);
        detail = `${g.some((r) => r.in_app) ? "After" : only ? "Gets the link after" : "Get the links after"} ${whom}`;
      } else if (only) detail = groups.length > 1 ? `First to ${verb}` : "Once it's sent";
      else detail = a.signing_order ? "At the same time" : "In any order";
    }
    steps.push({ key: `sign:${places[i]}`, kind: "sign", label, detail, names: list(g.map((r) => r.name)), state, tone, recipients: g.map((r) => r.id) });
  });

  // ── Once everyone has: on the client's record at once, by itself; the copies go out by hand ──
  const complete = a.status === "completed";
  const later: StepState = ended ? "skipped" : "todo";
  steps.push({
    key: "filed",
    kind: "filed",
    label: complete ? "Filed to Clients" : ended ? "Not filed to Clients" : "Files to Clients",
    detail: a.client_name,
    names: null,
    state: complete ? "done" : later,
    tone: complete ? "ok" : "neutral",
    recipients: [],
  });

  const copies = a.outbox.filter((m) => m.kind === "completed");
  const outside = complete ? copies.map((m) => m.to_name) : a.recipients.filter((r) => !r.in_app).map((r) => r.name);
  if (outside.length > 0) {
    const waiting = copies.filter((m) => m.handled_at === null).map((m) => m.to_name);
    const to = waiting.length > 0 ? waiting : outside;
    steps.push({
      key: "copies",
      kind: "copies",
      label: copiesLabel(complete ? "done" : later, waiting.length, outside.length),
      detail: `To ${to.length > 2 ? `${to.length} people` : to.map(short).join(" and ")}`,
      names: list(to),
      state: complete ? (waiting.length > 0 ? "current" : "done") : later,
      tone: complete ? (waiting.length > 0 ? "warn" : "ok") : "neutral",
      recipients: [],
    });
  }
  return steps;
}

/** What's said of the copies: only once they've gone does it say so. */
function copiesLabel(state: StepState, waiting: number, outside: number): string {
  if (state === "skipped") return "No copies sent";
  if (state === "todo") return outside === 1 ? "Copy goes out" : "Copies go out";
  if (waiting > 0) return waiting === 1 ? "Copy to pass on" : `${waiting} copies to pass on`;
  return outside === 1 ? "Copy sent" : "Copies sent";
}

/** Which step an agreement is on, from 1: where it is or ended, else the last (all of them are done). */
export function stepNow(steps: readonly SigningStep[]): number {
  const i = steps.findIndex((s) => s.state === "current" || s.state === "stopped");
  return i >= 0 ? i + 1 : steps.length;
}

/** Each recipient's step, by their id, from 1: the number on their signature box. */
export function stepNumbers(steps: SigningStep[]): Record<string, number> {
  return Object.fromEntries(steps.flatMap((s, i) => s.recipients.map((id) => [id, i + 1] as const)));
}
