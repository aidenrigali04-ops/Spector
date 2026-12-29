"use client";

import {
  accessText,
  ago,
  approvalText,
  dateText,
  EVENT_LABELS,
  FIELD_INFO,
  FEE_TABLE,
  feeTableGaps,
  fieldsIn,
  inPersonText,
  isClosed,
  isOwnParty,
  missingVariables,
  money,
  sendTodos,
  signingSteps,
  stepNumbers,
  variablesIn,
  type PMDoc,
  type PMNode,
  reassignedText,
  RECIPIENT_COLORS,
  RECIPIENT_ROLE_LABELS,
  RECIPIENT_STATUS_LABELS,
  stampText,
  until,
  variableInfo,
  type RecipientRole,
  type SendTodo,
} from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { clsx } from "clsx";
import { ChevronDown, ChevronLeft, ChevronUp, CloudOff, History as History2, Link2, PenLine, Plus, Send, Sparkles, TriangleAlert, UserPen, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import { askForRetainerNow } from "@/app/(paper)/(app)/agreements/retainer-actions";
import { retainerLine, type AgreementRetainer } from "@/lib/agreement-retainers";
import { scrollWithin } from "@/lib/scroll-within";
import type { AgreementChat } from "@/server/agreements/chat";
import type { AgreementDetail } from "@/server/agreements/queries";
import type { ViewOnly } from "@/server/crm/view-only";
import { ViewOnlyBanner } from "../crm/view-only-banner";
import { goToSpot } from "../docs/go-to-passage";
import type { WriteControl } from "../docs/help-me-write";
import type { Spot } from "../docs/rewrite-selection";
import type { SelectionControl } from "../docs/selection-spector";
import { useIsWide } from "../shell/use-layout";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Callout, Field, IconButton, Input, Segmented, Select, Skeleton, Switch, TabPanel, Tabs, Tip } from "../ui";
import { AgreementBody, type BodyValue } from "./agreement-body";
import { AgreementMenu } from "./agreement-menu";
import { SAVE_LABEL, useBodySaves, type BodySaveStatus } from "./body-saves";
import { AccessCode, canRemoveAccessCode, canSetAccessCode } from "./access-code";
import { goToBlank } from "./go-to-blank";
import { ApprovalBanner, approvalHold, AskApproval, canAskApproval, useApprovalAfterSaves } from "./approval";
import { canChangeRecipient, ChangeRecipient } from "./change-recipient";
import { canSignInPerson, SignInPerson } from "./in-person";
import { partiesOf, roleName } from "./parties";
import { HandledNote, MessageActions } from "./outbox";
import { useKeptPlan, wordsOfReword, wordsOfWriting } from "./plan-rows";
import { ProgressChip, ProgressStrip } from "./progress-strip";
import { RecipientDot } from "./recipients";
import { names, PassItOnDialog, SendDialog } from "./send-dialog";
import { SheetHandle } from "./sheet-handle";
import { StatusPill } from "./status-pill";
import { wordsOnPage } from "./words-on-page";

/*
 * One agreement, as PandaDoc's document page: a top bar (back, name, status, save state, what it's filed under, Send),
 * how far it has gone, the agreement on its page, and the panel beside it. A draft is edited in place (its text, fields, recipients and values), with a
 * Preview of what its signers will see, and a lawyer sends it. Once sent it reads as signed so far, with each
 * signer's link to pass on. The editor loads only for a draft.
 */

/** The tools and Spector take the same place at the same width: changing one for the other doesn't move the page. */
const PANEL_WIDTH = "lg:w-[360px] 2xl:w-[400px]";

/** The editor and its tools load with Tiptap, for a draft's page alone. */
const AgreementEditor = dynamic(() => import("./agreement-editor"), { ssr: false, loading: () => <BodyLoading /> });
const DraftToolbar = dynamic(() => import("./draft-tools").then((m) => m.DraftToolbar), { ssr: false, loading: () => <div className="h-8" /> });
const FieldsPanel = dynamic(() => import("./draft-tools").then((m) => m.FieldsPanel), { ssr: false });
const ClausesPanel = dynamic(() => import("./clause-tools").then((m) => m.ClausesPanel), { ssr: false });

/** Brings the fee table with this left to fill in into view, on its Edit fees button: the table selected, a key typed would take its place. */
function goToFees(editor: Editor, problem: string) {
  let at = -1;
  editor.state.doc.forEach((n, pos) => {
    if (at < 0 && n.type.name === FEE_TABLE && feeTableGaps({ type: "doc", content: [n.toJSON() as PMNode] }).includes(problem)) at = pos;
  });
  const drawn = at < 0 ? null : editor.view.nodeDOM(at);
  if (!(drawn instanceof HTMLElement)) return;
  drawn.querySelector("button")?.focus({ preventScroll: true });
  scrollWithin(drawn, { block: "center" });
}

const RewordCard = dynamic(() => import("./reword-card").then((m) => m.RewordCard), { ssr: false });
const WriteCard = dynamic(() => import("./write-card").then((m) => m.WriteCard), { ssr: false });

const loadAiPanel = () => import("./ai-panel");
const AiPanel = dynamic(loadAiPanel, {
  ssr: false,
  // As wide as it will be, so the page is laid out once.
  loading: () => <div aria-busy className={clsx("shrink-0 border-l border-line bg-paper max-lg:hidden", PANEL_WIDTH)} />,
});

type Panel = "fields" | "clauses" | "recipients" | "variables" | "history";
type Mode = "edit" | "preview";

/** "Signs as" with no party: a recipient with no fields (a CC, say). */
const NO_ROLE = "none";

export function AgreementView({
  agreement: given,
  reader,
  viewOnly = null,
  filed = null,
  retainer = null,
  now,
  timeZone,
  justSigned = false,
  chatOn = false,
  canReword = false,
  canWrite = false,
  canProofread = false,
  canImprove = false,
  canFill = false,
  openAi = false,
  keptChat,
}: {
  agreement: AgreementDetail;
  reader: { id: string };
  /** The reader can only look at the matter (or the client) it's filed under: it reads as it stands, and says who to ask. */
  viewOnly?: ViewOnly | null;
  /** The onboarding of a signed engagement filed on its matter from the intake queue, when the reader may take it off. */
  filed?: string | null;
  /** What it asks the client to pay once it's signed, when the reader sees its matter's billing. */
  retainer?: AgreementRetainer | null;
  /** When the server read it, so "2h ago" in its progress reads the same there and here. */
  now: string;
  timeZone: string;
  /** Back from signing it in Spector: say so, and hand over the links that opened. */
  justSigned?: boolean;
  /** The firm's chat answers here. */
  chatOn?: boolean;
  /** Spector can reword what's selected in a draft (its switch). */
  canReword?: boolean;
  /** Spector can find or write a clause for a draft (its switch). */
  canWrite?: boolean;
  /** Spector can proofread a draft, in its panel (its switch). */
  canProofread?: boolean;
  /** And find its loose ends there (its switch). */
  canImprove?: boolean;
  /** And look up what goes in its blanks (its switch). */
  canFill?: boolean;
  /** Opened with Spector beside it (?ai=1). */
  openAi?: boolean;
  /** The reader's latest chat on it, still being read as the page opens: only Spector's panel waits for it. */
  keptChat?: Promise<AgreementChat | null>;
}) {
  const looks = viewOnly !== null;
  // Whoever can only look sends nothing, whatever their role, and has nothing to pass on.
  const saved = useMemo(() => (looks ? { ...given, canSend: false, outbox: [] } : given), [looks, given]);
  // One being written here. A draft somebody can only look at reads as a sent one does.
  const draft = saved.status === "draft" && !looks;
  // A draft's text is the editor's from the moment it opens; what's derived from it (fields, empty values) follows it.
  const [doc, setDoc] = useState<PMDoc>(saved.content);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [mode, setMode] = useState<Mode>("edit");
  const saves = useBodySaves(saved.id, saved.body_version);
  const approval = useApprovalAfterSaves(saved.id, saved.approval, draft, saves.status);
  const a = useMemo<AgreementDetail>(
    () =>
      draft
        ? { ...saved, approval, content: doc, fields: fieldsIn(doc), missing: missingVariables(doc, saved.variables), usedVariables: variablesIn(doc) }
        : saved,
    [draft, saved, doc, approval],
  );
  const [panel, setPanel] = useState<Panel>(!draft ? "recipients" : saved.missing.length > 0 ? "variables" : "fields");
  const roleLabels = useMemo(() => Object.fromEntries(a.fields.map((f) => [f.role, roleName(f.role)])), [a.fields]);
  // What still stops a draft going out, as Send says it: an approval doesn't make it ready.
  const todos = useMemo(() => (a.status === "draft" ? sendTodos(a) : []), [a]);
  const steps = useMemo(() => {
    const all = signingSteps({ ...a, unready: todos.length > 0 }, reader, new Date(now), timeZone);
    // With no signers yet, the step says to add them: that's for whoever writes it.
    return looks ? all.map((s) => (s.kind === "sign" && s.recipients.length === 0 ? { ...s, detail: "Nobody yet" } : s)) : all;
  }, [a, looks, todos, reader, now, timeZone]);
  // The firm's own view numbers each signature box with its signer's step; Preview, what they'll see, doesn't.
  const numbers = useMemo(() => stepNumbers(steps), [steps]);
  const numbered = useMemo(() => a.recipients.map((r) => ({ ...r, step: numbers[r.id] })), [a.recipients, numbers]);
  const partySteps = useMemo(() => Object.fromEntries(numbered.flatMap((r) => (r.role_key ? [[r.role_key, r.step]] : []))), [numbered]);
  const facts = useMemo(() => ({ variables: a.variables, recipients: numbered, roleLabels }), [a.variables, numbered, roleLabels]);
  const colors = useMemo(() => Object.fromEntries(a.recipients.map((r) => [r.id, r.color])), [a.recipients]);
  const parties = useMemo(() => partiesOf(a, doc), [a, doc]);
  const values = useMemo(() => Object.fromEntries(saved.values.map((v) => [v.field_id, v as BodyValue])), [saved.values]);
  // Once it's over, a request nobody passed on leads nowhere: only the notices still wait.
  const passable = useMemo(
    () => saved.outbox.filter((m) => m.link_path && !(isClosed(saved.status) && (m.kind === "request" || m.kind === "reminder"))),
    [saved.outbox, saved.status],
  );
  const waiting = useMemo(() => passable.filter((m) => !m.handled_at && m.kind !== "completed"), [passable]);
  const [sending, setSending] = useState(false);
  const [passing, setPassing] = useState(justSigned && waiting.length > 0);
  // Next can show again the page left for signing, its state kept: the links to pass on open then too.
  const [cameSigned, setCameSigned] = useState(justSigned);
  if (cameSigned !== justSigned) {
    setCameSigned(justSigned);
    if (justSigned && waiting.length > 0) setPassing(true);
  }
  // The signers a step of its progress just pointed to, in Recipients (none yet: where they're added).
  const [pointed, setPointed] = useState<string[] | null>(null);
  // On a narrow screen the panel is a sheet under the page: its tabs show, and one of them pressed opens it.
  const [sheet, setSheet] = useState(false);
  // Counts the toolbar's asks for a clause: each puts the keyboard in the library's search.
  const [clauseAsks, setClauseAsks] = useState(0);
  // Spector in place of the tools, as the AI button, ⌘J and the address (?ai=1) say. Once opened it's kept, closed or not.
  const [ai, setAi] = useState(openAi);
  const [aiUsed, setAiUsed] = useState(openAi);
  const [aiAsks, setAiAsks] = useState(0);
  // Counts the toolbar's asks for a proofread: each starts one in Spector's panel.
  const [proofAsks, setProofAsks] = useState(0);
  const [improveAsks, setImproveAsks] = useState(0);
  const [fillAsks, setFillAsks] = useState(0);
  const aiButton = useRef<HTMLButtonElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const wide = useIsWide();
  const covered = ai && !wide;
  const openSpector = useCallback(() => {
    before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAi(true);
    setAiUsed(true);
    setAiAsks((n) => n + 1);
  }, []);
  /** Back to the tools, with the keyboard where it was before Spector opened. */
  const closeSpector = useCallback(() => {
    setAi(false);
    const back = before.current;
    before.current = null;
    requestAnimationFrame(() => {
      (back?.isConnected && back !== document.body ? back : aiButton.current)?.focus({ preventScroll: true });
    });
  }, []);
  const show = (next: Panel) => {
    setPanel(next);
    setPointed(null);
    setSheet(true);
    // The tools are behind Spector while it's open.
    setAi(false);
  };
  // Whose fields are being placed, once it's been said.
  const [party, setParty] = useState<string | null>(null);
  const tools = useRef<HTMLElement>(null);
  const focusTab = () => tools.current?.querySelector<HTMLElement>("[role=tab][aria-selected=true]")?.focus({ preventScroll: true });
  /** Where something Spector says is left gets done: its panel, with the keyboard on the value to fill in or on its tab. */
  const fix = ({ fix: where, problem, blank, variable, party: whose }: SendTodo) => {
    if (where === "text" || where === "fees") {
      setMode("edit");
      if (!wide) setAi(false);
      if (where === "text" && !blank) editor?.commands.focus("start");
      // Once the page is off its preview, which hides the editor.
      else requestAnimationFrame(() => editor && (blank ? goToBlank(editor, blank) : goToFees(editor, problem)));
      return;
    }
    show(where);
    if (whose) setParty(whose);
    requestAnimationFrame(() => {
      const value = variable ? [...(tools.current?.querySelectorAll<HTMLElement>("[data-variable]") ?? [])].find((el) => el.dataset.variable === variable) : null;
      if (!value) return focusTab();
      value.focus({ preventScroll: true });
      scrollWithin(value, { block: "center" });
    });
  };
  const { change, flush, settle } = saves;
  /** Its text can be changed and saved now: not in its preview, nor once someone else's save or its sending stopped this one's. */
  const editing = mode === "edit" && saves.status !== "stale" && saves.status !== "locked";
  const reword = useRef<SelectionControl>(null);
  const writer = useRef<WriteControl>(null);
  /** The card for a clause, where the caret is, or for a request made elsewhere: one card at a time, and on a narrow screen the tools step aside. */
  const openClause: WriteControl["open"] = (asked) => {
    reword.current?.putAway();
    if (!wide) setSheet(false);
    setMode("edit");
    requestAnimationFrame(() => writer.current?.open(asked));
  };
  /** What was asked for as the draft was made and its template lacks, still to put in ("agreements-draft"). A card opened for anything else isn't for a row of it. */
  const plan = useKeptPlan(saved.id);
  const askForClause: WriteControl["open"] = (asked) => {
    plan.opened(null);
    openClause(asked);
  };
  /** Why a fix can't go into the text now; null when it can. */
  const cantFix = editing ? null : saves.status === "stale" || saves.status === "locked" ? SAVE_LABEL[saves.status] : "Go back to Edit to make these.";
  /** Shows a place in the text. On a narrow screen Spector steps aside for it. */
  const toText = (show: () => void) => {
    setMode("edit");
    if (!wide) setAi(false);
    // Once the page is off its preview, which hides the editor.
    requestAnimationFrame(show);
  };
  const showSpot = (spot: Spot) => toText(() => editor && goToSpot(editor, spot));
  const { notify } = useShell();
  const router = useRouter();
  const page = useRef<HTMLElement>(null);
  /** Words an answer quotes, selected where they are in the text. On a narrow screen Spector steps aside for them. */
  const showWords = (words: string) => {
    const found = page.current && wordsOnPage(page.current, words);
    if (!found) return notify("Those words aren't in the agreement's text now.");
    if (!wide) setAi(false);
    requestAnimationFrame(() => {
      const { startContainer, startOffset, endContainer, endOffset } = found;
      if (editor && draft && mode === "edit") {
        goToSpot(editor, { from: editor.view.posAtDOM(startContainer, startOffset), to: editor.view.posAtDOM(endContainer, endOffset) });
        return;
      }
      if (!wide) page.current?.closest("main")?.focus({ preventScroll: true });
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(found);
      scrollWithin(startContainer.parentElement, { block: "center" });
    });
  };

  // Back from signing it in Spector (?signed=1): said once, and the address loses it, so a reload doesn't say it again.
  useEffect(() => {
    if (!justSigned) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("signed");
    // With no state of its own, Next's router takes the address in, and the next refresh keeps it.
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    const verb = saved.me?.status === "approved" ? "approved" : "signed";
    if (saved.status === "completed") notify(`You've ${verb} it. Everyone has signed: it's complete.`);
    else if (waiting.length > 0) notify(`You've ${verb} it. ${waiting.length === 1 ? `${waiting[0]!.to_name}'s link is` : "Their links are"} ready to pass on.`);
    else notify(`You've ${verb} it.`);
    // Once each time they come back from signing, not as the agreement changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [justSigned]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("ai") === ai) return;
    if (ai) url.searchParams.set("ai", "1");
    else url.searchParams.delete("ai");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [ai]);

  // ⌘J opens Spector and puts it away, from the text too. Not under a dialog, which has the keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "j") return;
      e.preventDefault();
      const dialogs = [...document.querySelectorAll("[role=dialog][data-state=open]")];
      if (dialogs.some((d) => !d.closest("[data-radix-popper-content-wrapper]"))) return;
      if (ai) closeSpector();
      else openSpector();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ai, openSpector, closeSpector]);

  // ⌘S saves now, as everywhere else text is typed.
  useEffect(() => {
    if (!draft) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void flush();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, flush]);

  const progress = {
    steps,
    colors,
    clientHref: `/clients/${a.client_id}`,
    onSigners: (ids: string[]) => {
      show("recipients");
      setPointed([...ids]);
      // Chosen from the chip, which goes as Spector closes: the keyboard goes where it led.
      if (ai && ids.length > 0) requestAnimationFrame(focusTab);
    },
    onCopies: () => setPassing(true),
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header inert={covered} className="flex flex-wrap items-center gap-3 border-b border-line bg-paper px-4 py-2.5 md:px-6">
        <Tip label="Back to Agreements">
          <Link href="/agreements" aria-label="Back to Agreements" className="-ml-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-surface hover:text-ink">
            <ChevronLeft aria-hidden className="size-[18px]" />
          </Link>
        </Tip>
        <div className="flex min-w-0 flex-1 basis-72 flex-col">
          <div className="flex min-w-0 items-center gap-2">
            <Title agreement={a} editable={draft} />
            <StatusPill status={a.status} />
            {draft ? <SaveState status={saves.status} /> : null}
          </div>
          <FiledUnder agreement={a} now={now} timeZone={timeZone} />
        </div>
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
          {ai ? <ProgressChip {...progress} /> : null}
          <Tip label={ai ? "Close Spector" : "Ask Spector about this agreement"} shortcut="⌘J">
            <Button
              ref={aiButton}
              variant="secondary"
              aria-pressed={ai}
              aria-label="AI: ask Spector about this agreement"
              className="aria-pressed:border-cta-line aria-pressed:bg-cta-soft aria-pressed:text-cta-ink"
              onClick={ai ? closeSpector : openSpector}
              onPointerEnter={() => void loadAiPanel()}
            >
              <Sparkles aria-hidden className="text-cta" />
              AI
            </Button>
          </Tip>
          {draft && canAskApproval(a) && a.approval.status === null ? (
            <AskApproval agreementId={a.id} approvers={a.approvers} />
          ) : null}
          {draft ? (
            a.canSend && !approvalHold(a.approval) ? (
              <Button
                variant="primary"
                onClick={async () => {
                  // What's typed goes in before the text is locked.
                  if (await settle()) setSending(true);
                  else notify("Your latest changes aren't saved yet, so it can't be sent. Try again in a moment.");
                }}
              >
                <Send aria-hidden />
                Send
              </Button>
            ) : (
              <Tip
                label={a.canSend ? approvalHold(a.approval)! : "Only a lawyer sends agreements."}
              >
                <span>
                  <Button variant="primary" disabled>
                    <Send aria-hidden />
                    Send
                  </Button>
                </span>
              </Tip>
            )
          ) : (
            <>
              {waiting.length > 0 ? (
                <Button variant="secondary" onClick={() => setPassing(true)}>
                  <Link2 aria-hidden />
                  {waiting.length === 1 ? "1 link to pass on" : `${waiting.length} links to pass on`}
                </Button>
              ) : null}
              {a.me?.turn && a.me.link_path ? <SignNow me={a.me} /> : null}
            </>
          )}
          <AgreementMenu agreement={a} viewOnly={looks} filed={filed} onReminded={() => setPassing(true)} settle={draft ? settle : undefined} />
        </div>
      </header>
      {viewOnly ? <ViewOnlyBanner object={a.matter_id ? "matter" : "client"} {...viewOnly} /> : null}
      {ai && wide ? null : (
        <div inert={covered}>
          <ProgressStrip {...progress} />
        </div>
      )}

      {/* The page and its panel each scroll: side by side, or on a narrow screen the panel under the page as a sheet. */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Focusable so the keyboard can scroll it: a signed agreement's text has nothing else in it to focus. */}
        <main
          inert={covered}
          tabIndex={0}
          // Where Docs' tools for a text in an editor look for the page they're over.
          data-doc-desk={draft ? "" : undefined}
          className={clsx(
            "@container/desk scroll-quiet min-h-0 flex-1 overflow-y-auto bg-desk px-3 py-6 focus-visible:-outline-offset-2 md:px-8",
            // What's brought into view stops under the toolbar, which stays over the top.
            draft && "scroll-pt-14",
          )}
        >
          {draft ? (
            <div className="@container/tools sticky top-0 z-20 mx-auto mb-3 flex max-w-[816px] items-center gap-2 rounded-md border border-line bg-paper/95 px-2 py-1.5 shadow-[0_1px_2px_rgb(14_20_34/0.06)] backdrop-blur">
              {mode === "edit" ? (
                <DraftToolbar
                  editor={editor}
                  onClauses={() => {
                    show("clauses");
                    setClauseAsks((n) => n + 1);
                  }}
                  onReword={
                    canReword
                      ? (style) => {
                          plan.opened(null);
                          writer.current?.putAway();
                          reword.current?.rewrite(style);
                        }
                      : undefined
                  }
                  onWrite={canWrite ? () => askForClause() : undefined}
                  onProofread={
                    canProofread
                      ? () => {
                          openSpector();
                          setProofAsks((n) => n + 1);
                        }
                      : undefined
                  }
                  onImprove={
                    canImprove
                      ? () => {
                          openSpector();
                          setImproveAsks((n) => n + 1);
                        }
                      : undefined
                  }
                  onFill={
                    canFill
                      ? () => {
                          openSpector();
                          setFillAsks((n) => n + 1);
                        }
                      : undefined
                  }
                />
              ) : (
                <p className="px-1 text-sm text-ink-2">What the signers see: values filled in, fields to complete.</p>
              )}
              <Segmented<Mode>
                aria-label="View"
                size="sm"
                value={mode}
                onValueChange={setMode}
                options={[
                  { value: "edit", label: "Edit" },
                  { value: "preview", label: "Preview" },
                ]}
                className="ml-auto shrink-0"
              />
            </div>
          ) : null}
          {saves.status === "stale" || saves.status === "locked" ? (
            <div className="mx-auto mb-3 max-w-[816px]">
              <Callout tone="warn" title={saves.status === "stale" ? "Someone else changed this text" : "This agreement was sent"}>
                {SAVE_LABEL[saves.status]}{" "}
                <button type="button" className="font-medium underline underline-offset-2" onClick={() => window.location.reload()}>
                  Reload
                </button>
              </Callout>
            </div>
          ) : null}
          {draft && a.approval.status !== null ? (
            <div className="mx-auto mb-3 max-w-[816px]">
              <ApprovalBanner agreement={a} problem={todos[0]?.problem ?? null} timeZone={timeZone} />
            </div>
          ) : null}
          <article
            ref={page}
            data-page
            aria-label={a.title}
            className="mx-auto max-w-[816px] rounded-sm bg-paper px-6 py-10 shadow-[0_1px_3px_rgb(14_20_34/0.10),0_8px_24px_rgb(14_20_34/0.06)] @min-[480px]/desk:px-12 @min-[640px]/desk:px-[72px] @min-[640px]/desk:py-[64px]"
          >
            {draft ? (
              <>
                {/* Kept mounted in Preview, so undo and the caret are where they were on the way back. */}
                <div hidden={mode !== "edit"}>
                  <AgreementEditor
                    doc={saved.content}
                    facts={facts}
                    onChange={(next) => {
                      setDoc(next);
                      change(next);
                    }}
                    onReady={setEditor}
                    startsBlank
                    rearranges
                    onField={() => setPanel("fields")}
                  />
                </div>
                {mode === "preview" ? (
                  <AgreementBody doc={doc} variables={a.variables} recipients={a.recipients} roleLabels={roleLabels} draft={false} timeZone={timeZone} />
                ) : null}
              </>
            ) : (
              <AgreementBody
                doc={a.content}
                variables={a.variables}
                recipients={numbered}
                roleLabels={roleLabels}
                draft={false}
                timeZone={timeZone}
                values={values}
              />
            )}
          </article>
        </main>

        <aside
          ref={tools}
          aria-label="Agreement details"
          hidden={ai}
          className={clsx(
            "scroll-quiet flex w-full shrink-0 flex-col border-t border-line bg-paper max-lg:max-h-[55dvh] max-lg:overflow-y-auto lg:min-h-0 lg:border-t-0 lg:border-l",
            PANEL_WIDTH,
          )}
        >
          <SheetHandle open={sheet} onToggle={() => setSheet((o) => !o)} />
          <div className={clsx("shrink-0", !sheet && "max-lg:hidden")}>
            <Warnings agreement={a} viewOnly={looks} timeZone={timeZone} onFill={() => show("variables")} />
          </div>
          <Tabs<Panel>
            // Sent from one of the draft's own tabs, which go with it: who signs is what's looked at next.
            value={!draft && (panel === "fields" || panel === "clauses") ? "recipients" : panel}
            onValueChange={show}
            aria-label="Panels"
            className={clsx(
              "flex flex-col [&>[role=tablist]]:px-4 lg:min-h-0 lg:flex-1 max-lg:[&>[role=tablist]]:sticky max-lg:[&>[role=tablist]]:top-5 max-lg:[&>[role=tablist]]:z-10 max-lg:[&>[role=tablist]]:bg-paper",
              // Five on a draft: the history, the one least looked at while writing, is its icon at the end.
              draft && "[&>[role=tablist]]:gap-3.5 [&_[role=tab]:last-child]:ml-auto",
            )}
            onPress={() => setSheet(true)}
            tabs={[
              ...(draft
                ? [
                    { value: "fields" as const, label: "Fields", count: a.fields.length || undefined },
                    { value: "clauses" as const, label: "Clauses" },
                  ]
                : []),
              { value: "recipients", label: "Recipients", count: a.recipients.length },
              { value: "variables", label: "Variables", count: a.missing.length || undefined },
              { value: "history", label: draft ? <HistoryIcon /> : "History" },
            ]}
          >
            <div className={clsx("scroll-quiet px-4 py-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto", !sheet && "max-lg:hidden")}>
              {draft ? (
                <>
                  <TabPanel value="fields">
                    <FieldsPanel editor={editor} parties={parties} doc={doc} variables={a.variables} steps={partySteps} party={party} onParty={setParty} />
                  </TabPanel>
                  <TabPanel value="clauses">
                    <ClausesPanel
                      editor={editor}
                      focused={clauseAsks}
                      onWrite={canWrite ? (request) => askForClause(request && editor ? { request, picks: [], at: editor.state.selection.to } : undefined) : undefined}
                    />
                  </TabPanel>
                </>
              ) : null}
              <TabPanel value="recipients">
                {retainer?.asks && !draft ? <RetainerAsked agreementId={saved.id} retainer={retainer} asks={retainer.asks} status={saved.status} /> : null}
                <Recipients agreement={a} editable={draft} viewOnly={looks} numbers={numbers} timeZone={timeZone} pointed={pointed} />
              </TabPanel>
              <TabPanel value="variables">
                <Variables agreement={a} editable={draft} />
              </TabPanel>
              <TabPanel value="history">
                <History agreement={a} timeZone={timeZone} />
              </TabPanel>
            </div>
          </Tabs>
        </aside>
        {aiUsed ? (
          <AiPanel
            agreement={a}
            steps={steps}
            todos={looks ? [] : todos}
            timeZone={timeZone}
            now={now}
            chatOn={chatOn}
            kept={keptChat}
            asked={aiAsks}
            modal={!wide}
            hidden={!ai}
            toPassOn={waiting.length}
            proof={canProofread && draft ? { editor, why: cantFix, onShow: showSpot } : null}
            proofAsks={proofAsks}
            improve={canImprove && draft ? { editor, why: cantFix, onShow: showSpot, toText, onWrite: canWrite ? askForClause : null, values: a.variables } : null}
            improveAsks={improveAsks}
            fill={canFill && draft ? { editor, why: cantFix, onShow: showSpot } : null}
            fillAsks={fillAsks}
            plan={
              draft && plan.plan
                ? {
                    kept: plan,
                    host: {
                      editor,
                      why: cantFix,
                      toText,
                      onWrite: canWrite ? openClause : null,
                      onReword: canReword
                        ? ({ request, spots }) => {
                            writer.current?.putAway();
                            reword.current?.change({ request, picks: [], spots, found: true });
                          }
                        : null,
                      values: a.variables,
                    },
                  }
                : null
            }
            settle={settle}
            className={PANEL_WIDTH}
            onFix={fix}
            onPass={() => setPassing(true)}
            onShowWords={showWords}
            onClose={closeSpector}
          />
        ) : null}
      </div>
      {canReword && draft && !covered ? (
        <RewordCard
          agreement={saved}
          values={saved.variables}
          editor={editor}
          control={reword}
          editing={editing}
          readerId={reader.id}
          settle={settle}
          // For the same row of the plan, when it was opened for one.
          onWrite={canWrite ? openClause : null}
          onPut={(pieces) => plan.wentIn("reworded", wordsOfReword(pieces))}
          onAway={() => plan.opened(null)}
        />
      ) : null}
      {canWrite && draft && !covered ? (
        <WriteCard
          agreement={saved}
          values={saved.variables}
          editor={editor}
          control={writer}
          editing={editing}
          settle={settle}
          onPut={(writing) => plan.wentIn(writing.kept ? "library" : "written", wordsOfWriting(writing))}
          onAway={() => plan.opened(null)}
        />
      ) : null}
      {sending ? (
        <SendDialog
          agreement={a}
          retainer={retainer}
          onClose={() => setSending(false)}
          onSent={(signPath) => {
            setSending(false);
            if (signPath) {
              // Straight to their own signing page; the others' links open once they've signed.
              notify("Sent. Sign it now: the others get their links after you.");
              router.push(`${signPath}?from=spector`);
            } else setPassing(true);
          }}
        />
      ) : null}
      {passing ? (
        <PassItOnDialog
          // Out for signature, every request (and whatever else waits); signed, every copy, a signer's with their
          // own link and a copied person's with a copy link of their own; otherwise only what still waits: a voided agreement's requests are
          // dead links, its notices aren't.
          messages={
            saved.status === "completed"
              ? saved.outbox.filter((m) => m.kind === "completed")
              : passable.filter(
                  (m) =>
                    m.handled_how !== "in_app" &&
                    (!m.handled_at || ((saved.status === "sent" || saved.status === "viewed") && m.kind === "request")),
                )
          }
          timeZone={timeZone}
          onClose={() => setPassing(false)}
        />
      ) : null}
    </div>
  );
}

/** The history's tab on a draft, as its icon. */
function HistoryIcon() {
  return (
    <span title="History">
      <History2 aria-hidden className="size-4" />
      <span className="sr-only">History</span>
    </span>
  );
}

/** The reader's own signing page, opened in Spector; it brings them back here when they're done. */
function SignNow({ me, size = "md" }: { me: NonNullable<AgreementDetail["me"]>; size?: "xs" | "sm" | "md" }) {
  return (
    <Button variant="primary" size={size} asChild>
      <Link href={`${me.link_path}?from=spector`}>
        <PenLine aria-hidden />
        {me.role === "approver" ? "Approve now" : "Sign now"}
      </Link>
    </Button>
  );
}

/** Where the draft's text stands, as Google Docs says it beside the name. */
function SaveState({ status }: { status: BodySaveStatus }) {
  const trouble = status === "error" || status === "stale" || status === "locked";
  return (
    <span role="status" aria-live="polite" className={clsx("inline-flex shrink-0 items-center gap-1 text-xs whitespace-nowrap", trouble ? "text-warn" : "text-muted")}>
      {trouble ? <CloudOff aria-hidden className="size-3.5" /> : null}
      {status === "error" ? (
        <>
          <span className="sm:hidden">Not saved</span>
          <span className="max-sm:hidden">{SAVE_LABEL.error}</span>
        </>
      ) : trouble ? (
        "Not saved"
      ) : (
        SAVE_LABEL[status]
      )}
    </span>
  );
}

function BodyLoading() {
  return (
    <div role="status" aria-busy aria-label="Loading the editor" className="flex flex-col gap-3">
      <Skeleton className="h-7 w-1/2" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}

/** What it's filed under, as links, with what it's worth, when it expires and what it was made from. */
function FiledUnder({ agreement: a, now, timeZone }: { agreement: AgreementDetail; now: string; timeZone: string }) {
  const open = a.status === "draft" || a.status === "sent" || a.status === "viewed";
  const rest = [
    a.value_cents !== null ? money(a.value_cents, a.currency) : null,
    open && a.expires_at ? `expires ${dateText(new Date(a.expires_at), new Date(now), timeZone)}` : null,
    a.template_name ? `from ${a.template_name}` : null,
  ].filter(Boolean);
  return (
    <p className={clsx("truncate text-xs text-muted", a.status === "draft" && "pl-[5px]")}>
      <Link href={`/clients/${a.client_id}`} className="text-ink-2 hover:text-ink hover:underline">
        {a.client_name}
      </Link>
      {a.matter_id ? (
        <>
          {" · "}
          <Link href={`/matters/${a.matter_id}`} className="text-ink-2 hover:text-ink hover:underline">
            {a.matter_number} {a.matter_title}
          </Link>
        </>
      ) : null}
      {rest.map((text) => ` · ${text}`)}
    </p>
  );
}

function Title({ agreement: a, editable }: { agreement: AgreementDetail; editable: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  const [value, setValue] = useState(a.title);
  if (!editable) return <h1 className="min-w-0 truncate text-base font-semibold text-ink">{a.title}</h1>;
  const save = async () => {
    const next = value.trim();
    if (!next || next === a.title) {
      setValue(a.title);
      return;
    }
    const r = await agreementAction("rename_agreement", { agreement_id: a.id, title: next });
    if (!r.ok) {
      notify(r.message);
      setValue(a.title);
      return;
    }
    router.refresh();
  };
  return (
    <h1 className="min-w-0">
      <input
        aria-label="Agreement name"
        value={value}
        // As wide as the name: by its letters where the browser can, by their count where it can't.
        size={Math.max(12, value.length)}
        maxLength={200}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setValue(a.title);
            e.currentTarget.blur();
          }
        }}
        className="field-sizing-content max-w-full min-w-[12ch] truncate rounded-sm border border-transparent bg-transparent px-1 text-base font-semibold text-ink hover:border-line focus:border-cta focus:outline-none"
      />
    </h1>
  );
}

/** Who else waits on the lawyer whose turn it is: those signing with them, then those whose links open after. */
export function turnNote(me: NonNullable<AgreementDetail["me"]>): string {
  const list = (people: string[]) => names(people.map((name) => ({ name })));
  const all = me.alongside.length === 1 ? "you both" : "you all";
  const alongside = me.alongside.length > 0 ? `${list(me.alongside)} ${me.alongside.length === 1 ? "is" : "are"} signing too.` : "";
  if (me.after.length > 0) {
    const links = me.after.length === 1 ? "gets the link" : "get their links";
    return alongside
      ? `${alongside} ${list(me.after)} ${links} once ${all} have.`
      : `${list(me.after)} ${links} after you.`;
  }
  return alongside ? `${alongside.slice(0, -1)}: it's complete once ${all} have.` : "You're the last one: it's complete once you have.";
}

function Warnings({
  agreement: a,
  viewOnly,
  timeZone,
  onFill,
}: {
  agreement: AgreementDetail;
  viewOnly: boolean;
  timeZone: string;
  onFill: () => void;
}) {
  // What a draft still needs is for whoever writes it.
  if (viewOnly && a.status === "draft") return null;
  if (a.status !== "draft") {
    const me = a.me;
    const open = a.status === "sent" || a.status === "viewed";
    return (
      <div className="border-b border-line px-4 py-3 text-xs text-muted">
        {open && me?.turn && me.link_path ? (
          <div className="mb-3 flex flex-col gap-2 rounded-md border border-cta-line bg-cta-soft px-3 py-2.5">
            <p className="text-sm font-medium text-ink">Waiting for you to {me.role === "approver" ? "approve" : "sign"}</p>
            <p className="text-xs text-ink-2">{turnNote(me)}</p>
            <SignNow me={me} size="sm" />
          </div>
        ) : open && me && !me.turn && me.ahead.length > 0 ? (
          <p className="mb-2 text-ink-2">
            You {me.role === "approver" ? "approve" : "sign"} after {names(me.ahead.map((name) => ({ name })))}.
          </p>
        ) : null}
        {a.status === "completed" && a.completed_at
          ? `Completed ${stampText(a.completed_at, timeZone)}.`
          : a.sent_at
            ? `Sent ${stampText(a.sent_at, timeZone)}.`
            : null}{" "}
        {a.expires_at && (a.status === "sent" || a.status === "viewed") ? `Expires ${until(a.expires_at, new Date(), timeZone)}.` : null}{" "}
        {viewOnly
          ? null
          : a.status === "completed"
            ? "It's signed: duplicate it to make changes."
            : a.canSend
              ? a.status === "sent" || a.status === "viewed"
                ? "To change who signs, use Change in Recipients; to change the text, revert it to a draft (More)."
                : "To change it, revert it to a draft (More)."
              : "A sent agreement can't be edited."}
        {a.status === "voided" && a.voided_at ? (
          <span className="mt-2 block text-ink-2">
            Voided {stampText(a.voided_at, timeZone)}
            {a.voided_by_name ? ` by ${a.voided_by_name}` : ""}
            {a.void_reason ? `: “${a.void_reason}”` : "."}
          </span>
        ) : null}
        {a.content_hash ? (
          <span className="mt-1 block font-mono text-[10px] break-all text-muted" title="SHA-256 of the agreement as sent">
            {a.status === "completed" ? "Signed copy" : "Sent copy"} {a.content_hash}
          </span>
        ) : null}
      </div>
    );
  }
  if (a.exclusions.length === 0 && a.missing.length === 0 && a.recipients.length > 0) return null;
  return (
    <div className="flex flex-col gap-2 border-b border-line px-4 py-3">
      {a.exclusions.map((e) => (
        <Callout key={e.kind} tone="warn" title={`May not be signable electronically: ${e.label.toLowerCase()}`}>
          {e.why} It mentions “{e.match}”. Check before sending.
        </Callout>
      ))}
      {a.missing.length > 0 ? (
        <p className="flex items-start gap-1.5 text-xs text-warn">
          <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>
            {a.missing.length === 1 ? "1 variable is" : `${a.missing.length} variables are`} empty.{" "}
            <button type="button" className="font-medium underline underline-offset-2" onClick={onFill}>
              Fill {a.missing.length === 1 ? "it" : "them"}
            </button>
          </span>
        </p>
      ) : null}
      {a.recipients.length === 0 ? <p className="text-xs text-muted">Add who signs before sending.</p> : null}
    </div>
  );
}

/** The retainer asked for with it: that it will be, the request once it's made, or why the client wasn't asked, to ask now. */
function RetainerAsked({
  agreementId,
  retainer,
  asks,
  status,
}: {
  agreementId: string;
  retainer: AgreementRetainer;
  asks: NonNullable<AgreementRetainer["asks"]>;
  status: AgreementDetail["status"];
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [asking, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Declined, expired or withdrawn before everyone signed: nothing is asked.
  if (!asks.request && !asks.unasked && status !== "sent" && status !== "viewed") return null;
  const waits = asks.unasked !== null && !asks.askedSince;
  const link = asks.request
    ? { href: `/invoices/retainers/${asks.request.id}`, label: "Open the request" }
    : asks.unasked && asks.unasked !== "matter" && !(waits && retainer.canAskNow)
      ? { href: `/matters/${retainer.matterId}`, label: "Open the matter" }
      : null;
  const ask = () =>
    start(async () => {
      setError(null);
      const r = await askForRetainerNow(agreementId);
      if (!r.ok) return setError(r.message);
      notify(retainer.emailOn ? "Asked. The client gets an email with the link to pay." : "Asked. The client can pay from the page they signed on.");
      router.refresh();
    });
  return (
    <section aria-label="Retainer" className={clsx("mb-4 rounded-md border px-3 py-2.5 text-sm", waits ? "border-warn-line bg-warn-soft" : "border-line")}>
      <p className={waits ? "text-warn" : "text-ink-2"}>{retainerLine(asks)}</p>
      {waits && retainer.canAskNow ? (
        <Button variant="secondary" size="sm" className="mt-2" loading={asking} onClick={ask}>
          Ask for it now
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-danger">
          {error}
        </p>
      ) : null}
      {link ? (
        <Link href={link.href} className="mt-1 inline-block font-medium text-cta hover:underline">
          {link.label}
        </Link>
      ) : null}
    </section>
  );
}

function Recipients({
  agreement: a,
  editable: draft,
  viewOnly,
  numbers,
  timeZone,
  pointed,
}: {
  agreement: AgreementDetail;
  /** A draft the reader can change. */
  editable: boolean;
  viewOnly: boolean;
  /** Each signer's step, as the progress strip and their signature box number it. */
  numbers: Record<string, number>;
  timeZone: string;
  pointed: string[] | null;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const people = useRef<HTMLOListElement>(null);
  const add = useRef<HTMLDivElement>(null);
  // Pointed to from the progress strip: brought into view and lit for a moment. With nobody to show, where to add one.
  useEffect(() => {
    if (!pointed) return;
    if (pointed.length === 0) {
      scrollWithin(add.current, { block: "center" });
      add.current?.querySelector<HTMLElement>("button, input")?.focus({ preventScroll: true });
      return;
    }
    const rows = [...(people.current?.querySelectorAll<HTMLElement>("[data-recipient]") ?? [])].filter((li) => pointed.includes(li.dataset.recipient!));
    if (rows.length === 0) return;
    scrollWithin(rows[0], { block: "nearest" });
    for (const li of rows) li.setAttribute("data-pointed", "");
    const off = () => rows.forEach((li) => li.removeAttribute("data-pointed"));
    const timer = setTimeout(off, 1600);
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [pointed]);
  const [adding, setAdding] = useState(false);
  // The recipient whose Change form is open, on an agreement out for signature.
  const [changing, setChanging] = useState<string | null>(null);
  const fieldsFor = (roleKey: string | null) => a.fields.filter((f) => f.role === roleKey);
  const unassigned = [...new Set(a.fields.map((f) => f.role))].filter((role) => !a.recipients.some((r) => r.role_key === role));
  // A recipient's newest signing link, while they still have something to do with it.
  const link = (recipientId: string) => {
    const r = a.recipients.find((x) => x.id === recipientId);
    if (!r?.turn) return null;
    return a.outbox.find((m) => m.recipient_id === recipientId && m.link_path && (m.kind === "request" || m.kind === "reminder")) ?? null;
  };

  const run = async (name: "set_agreement_signing_order" | "move_agreement_recipient", input: Record<string, unknown>) => {
    const r = await agreementAction(name, { agreement_id: a.id, ...input });
    if (!r.ok) notify(r.message);
    else router.refresh();
  };

  const remove = async (id: string, name: string) => {
    const r = await agreementAction("remove_agreement_recipient", { agreement_id: a.id, recipient_id: id });
    if (!r.ok) notify(r.message);
    else {
      notify(`Removed ${name}`);
      router.refresh();
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {draft ? (
        <label className="flex items-start justify-between gap-3 rounded-md bg-surface px-3 py-2">
          <span>
            <span className="block text-sm font-medium text-ink">Sign in order</span>
            <span className="block text-xs text-muted">
              {a.signing_order ? "Each link opens when the one before has signed." : "Everyone gets their link at once."}
            </span>
          </span>
          <Switch checked={a.signing_order} onCheckedChange={(on) => run("set_agreement_signing_order", { on })} aria-label="Sign in order" />
        </label>
      ) : (
        <p className="text-xs text-muted">
          {!a.signing_order
            ? "Recipients can sign in any order."
            : new Set(a.recipients.map((r) => r.signing_order)).size < a.recipients.length
              ? "Recipients sign in this order; the same number signs together."
              : "Recipients sign in this order."}
        </p>
      )}
      <ol ref={people} className="flex flex-col gap-2">
        {a.recipients.map((r, i) => {
          const fields = fieldsFor(r.role_key);
          const c = RECIPIENT_COLORS[r.color % RECIPIENT_COLORS.length]!;
          return (
            <li key={r.id} data-recipient={r.id} className="flex items-start gap-3 rounded-md border border-line p-3 transition-colors duration-[var(--dur-fast)] data-pointed:bg-cta-soft" style={{ borderLeft: `3px solid ${c.edge}` }}>
              {a.signing_order ? (
                <span className="mt-1 w-4 text-xs text-muted tabular-nums" title={numbers[r.id] ? `Step ${numbers[r.id]}` : undefined}>
                  {numbers[r.id]}
                </span>
              ) : null}
              <RecipientDot r={r} />
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-ink">
                  <span className="truncate">{r.name}</span>
                  {r.id === a.me?.recipient_id ? <Badge tone="blue">You</Badge> : null}
                </p>
                <p className="truncate text-xs text-muted">{r.email}</p>
                <p className="mt-1 text-xs text-ink-2">
                  {RECIPIENT_ROLE_LABELS[r.role]}
                  {r.role_key && !isOwnParty(r.role_key) ? ` as ${r.role_key.replace(/_/g, " ")}` : ""} · {fields.length} {fields.length === 1 ? "field" : "fields"}
                  {a.status === "draft" ? "" : ` · ${RECIPIENT_STATUS_LABELS[r.status]}`}
                  {!draft && r.completed_at && (r.status === "signed" || r.status === "approved") ? ` ${stampText(r.completed_at, timeZone)}` : ""}
                </p>
                {r.decline_reason ? <p className="mt-1 text-xs text-ink-2">“{r.decline_reason}”</p> : null}
                {r.access_code || (!r.in_app && r.role !== "cc" && !viewOnly) ? (
                  <AccessCode agreementId={a.id} recipient={r} editable={canSetAccessCode(a, r)} removable={r.access_code && canRemoveAccessCode(a)} />
                ) : null}
                {r.in_app && a.status === "draft" ? <p className="mt-1 text-xs text-muted">{r.role === "approver" ? "Approves" : "Signs"} in Spector</p> : null}
                {!draft && r.in_app && r.turn ? (
                  // Someone at the firm, whose turn it is: nothing to pass on. Their own turn is a button; anyone
                  // else's, a note (a colleague's own link is shown to no one else).
                  <div className="mt-2 flex flex-col items-start gap-1.5">
                    {r.id === a.me?.recipient_id && a.me.turn ? <SignNow me={a.me} size="xs" /> : null}
                    <p className="flex items-center gap-1 text-xs font-medium text-accent">
                      <PenLine aria-hidden className="size-3" />
                      {r.role === "approver" ? "Approves" : "Signs"} in Spector
                    </p>
                  </div>
                ) : !r.in_app && link(r.id) ? (
                  <div className="mt-2 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <MessageActions message={link(r.id)!} size="xs" />
                      {canSignInPerson(a, r) ? <SignInPerson agreementId={a.id} recipient={r} /> : null}
                    </div>
                    <HandledNote message={link(r.id)!} timeZone={timeZone} />
                  </div>
                ) : canSignInPerson(a, r) ? (
                  <div className="mt-2">
                    <SignInPerson agreementId={a.id} recipient={r} />
                  </div>
                ) : null}
                {changing === r.id ? <ChangeRecipient agreementId={a.id} recipient={r} onDone={() => setChanging(null)} /> : null}
              </div>
              {!draft && a.canSend && canChangeRecipient(a, r) && changing !== r.id ? (
                <IconButton label={`Change ${r.name}`} variant="ghost" size="sm" className="shrink-0" onClick={() => setChanging(r.id)}>
                  <UserPen aria-hidden />
                </IconButton>
              ) : null}
              {draft ? (
                <div className="flex shrink-0 items-center">
                  {a.signing_order && a.recipients.length > 1 ? (
                    <>
                      <IconButton
                        label={`Move ${r.name} up`}
                        variant="ghost"
                        size="sm"
                        disabled={i === 0}
                        onClick={() => run("move_agreement_recipient", { recipient_id: r.id, position: i })}
                      >
                        <ChevronUp aria-hidden />
                      </IconButton>
                      <IconButton
                        label={`Move ${r.name} down`}
                        variant="ghost"
                        size="sm"
                        disabled={i === a.recipients.length - 1}
                        onClick={() => run("move_agreement_recipient", { recipient_id: r.id, position: i + 2 })}
                      >
                        <ChevronDown aria-hidden />
                      </IconButton>
                    </>
                  ) : null}
                  <IconButton label={`Remove ${r.name}`} variant="ghost" size="sm" onClick={() => remove(r.id, r.name)}>
                    <X aria-hidden />
                  </IconButton>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {draft && unassigned.length > 0 ? (
        <Callout tone="info">
          {unassigned.map((u) => u.replace(/_/g, " ")).join(" and ")}{" "}
          {unassigned.length === 1 ? "has" : "have"} fields but no recipient yet.
        </Callout>
      ) : null}
      {draft ? (
        <div ref={add}>
          {adding ? (
            <AddRecipient agreement={a} roles={unassigned} onDone={() => setAdding(false)} />
          ) : (
            <Button variant="secondary" onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              Add recipient
            </Button>
          )}
        </div>
      ) : null}
      {a.fields.length > 0 ? (
        <section aria-label="Fields" className="mt-2">
          <h2 className="text-xs font-medium text-muted">Fields in this agreement</h2>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {Object.entries(
              a.fields.reduce<Record<string, number>>((acc, f) => {
                acc[f.kind] = (acc[f.kind] ?? 0) + 1;
                return acc;
              }, {}),
            ).map(([kind, n]) => (
              <li key={kind} className="rounded-sm bg-surface px-2 py-0.5 text-xs text-ink-2">
                {FIELD_INFO[kind as keyof typeof FIELD_INFO].label} × {n}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function AddRecipient({ agreement: a, roles, onDone }: { agreement: AgreementDetail; roles: string[]; onDone: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RecipientRole>("signer");
  const [roleKey, setRoleKey] = useState(roles[0] ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-3 rounded-md border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
          setError("Give a name and a valid email.");
          return;
        }
        start(async () => {
          const r = await agreementAction("add_agreement_recipient", {
            agreement_id: a.id,
            name,
            email,
            role,
            role_key: roleKey || null,
          });
          if (!r.ok) {
            setError(r.message);
            return;
          }
          // A party of their own has no field yet, and they can't sign without one.
          notify(role === "signer" && !a.fields.some((f) => f.role === roleKey) ? `Added ${name.trim()}. Place a signature for them in Fields.` : `Added ${name.trim()}`);
          onDone();
          router.refresh();
        });
      }}
    >
      <Field label="Name">{({ id }) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} autoFocus />}</Field>
      <Field label="Email" error={error ?? undefined}>
        {({ id, describedBy, invalid }) => (
          <Input id={id} type="email" value={email} aria-describedby={describedBy} aria-invalid={invalid} onChange={(e) => setEmail(e.target.value)} />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Role">
          {({ id }) => (
            <Select
              id={id}
              value={role}
              onValueChange={(v) => setRole(v as RecipientRole)}
              options={(["signer", "approver", "cc"] as const).map((r) => ({ value: r, label: RECIPIENT_ROLE_LABELS[r] }))}
            />
          )}
        </Field>
        <Field label="Signs as">
          {({ id }) => (
            <Select
              id={id}
              value={roleKey || NO_ROLE}
              onValueChange={(v) => setRoleKey(v === NO_ROLE ? "" : v)}
              options={[
                { value: NO_ROLE, label: role === "signer" ? "Themselves" : "No fields" },
                // A party already signed for takes no second signer.
                ...[...new Set([...roles, ...a.fields.map((f) => f.role)])]
                  .filter((k) => role !== "signer" || !a.recipients.some((r) => r.role === "signer" && r.role_key === k))
                  .map((k) => ({ value: k, label: k.replace(/_/g, " ") })),
              ]}
            />
          )}
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          Add
        </Button>
      </div>
    </form>
  );
}

function Variables({ agreement: a, editable: draft }: { agreement: AgreementDetail; editable: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  if (a.usedVariables.length === 0) return <p className="text-sm text-muted">This agreement has no variables.</p>;
  const groups = new Map<string, string[]>();
  for (const k of a.usedVariables) {
    const g = variableInfo(k).group;
    groups.set(g, [...(groups.get(g) ?? []), k]);
  }
  const save = async (key: string, value: string) => {
    if ((a.variables[key] ?? "") === value.trim()) return;
    const r = await agreementAction("set_agreement_variables", { agreement_id: a.id, values: { [key]: value } });
    if (!r.ok) notify(r.message);
    else router.refresh();
  };
  return (
    <div className="flex flex-col gap-5">
      <p className="text-xs text-muted">
        Spector filled what the record knows. {draft ? "Change any value; it updates everywhere it appears." : ""}
      </p>
      {[...groups].map(([group, keys]) => (
        <section key={group} aria-label={group} className="flex flex-col gap-3">
          <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">{group}</h2>
          {keys.map((k) => {
            const info = variableInfo(k);
            const empty = !(a.variables[k] ?? "").trim();
            return (
              <Field key={`${k}:${a.variables[k] ?? ""}`} label={<span className="flex items-center gap-2">{info.label}{empty ? <span className="text-xs font-normal text-warn">Empty</span> : null}</span>} hint={<span className="font-mono">{k}</span>}>
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    data-variable={k}
                    aria-describedby={describedBy}
                    defaultValue={a.variables[k] ?? ""}
                    disabled={!draft}
                    className={clsx(empty && "border-warn-line")}
                    onBlur={(e) => save(k, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                  />
                )}
              </Field>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function History({ agreement: a, timeZone }: { agreement: AgreementDetail; timeZone: string }) {
  const now = new Date();
  return (
    <ol className="relative flex flex-col gap-4 border-l border-line pl-4">
      {[...a.events].reverse().map((e) => (
        <li key={e.id} className="relative">
          <span aria-hidden className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-paper bg-cta" />
          <p className="text-sm text-ink">
            <span className="font-medium">{EVENT_LABELS[e.kind] ?? e.kind}</span>
            {e.actor_label ? <span className="text-ink-2"> by {e.actor_label}</span> : null}
          </p>
          <p className="text-xs text-muted" title={stampText(e.at, timeZone)}>
            {stampText(e.at, timeZone)} · {ago(e.at, now, timeZone)}
            {e.ip ? ` · IP ${e.ip}` : ""}
          </p>
          {typeof e.details.reason === "string" ? <p className="mt-1 text-xs text-ink-2">“{e.details.reason}”</p> : null}
          {e.kind === "reminded" && typeof e.details.reminded === "number" ? (
            <p className="mt-1 text-xs text-ink-2">
              {e.details.reminded === 1 ? "1 reminder" : `${e.details.reminded} reminders`} to pass on
              {e.details.auto ? ", as they came due" : ""}
            </p>
          ) : null}
          {e.kind === "reassigned" && reassignedText(e.details) ? <p className="mt-1 text-xs break-words text-ink-2">{reassignedText(e.details)}</p> : null}
          {inPersonText(e.kind, e.details) ? <p className="mt-1 text-xs break-words text-ink-2">{inPersonText(e.kind, e.details)}</p> : null}
          {accessText(e.kind, e.details) ? <p className="mt-1 text-xs break-words text-ink-2">{accessText(e.kind, e.details)}</p> : null}
          {approvalText(e.kind, e.details) ? <p className="mt-1 text-xs break-words text-ink-2">{approvalText(e.kind, e.details)}</p> : null}
          {e.kind === "reverted" && typeof e.details.signatures_cleared === "number" && e.details.signatures_cleared > 0 ? (
            <p className="mt-1 text-xs text-ink-2">
              {e.details.signatures_cleared === 1 ? "1 signature cleared" : `${e.details.signatures_cleared} signatures cleared`}
            </p>
          ) : null}
          {typeof e.details.hash === "string" && e.kind === "completed" ? (
            <p className="mt-1 font-mono text-[10px] break-all text-faint">SHA-256 {e.details.hash}</p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}


export function AgreementViewSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" role="status" aria-busy aria-label="Loading the agreement">
      <div className="flex items-center gap-3 border-b border-line px-6 py-3">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-5 w-72" />
      </div>
      <div className="flex gap-2 border-b border-line px-6 py-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-[61px] flex-1" />
        ))}
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex-1 bg-desk px-8 py-6">
          <Skeleton className="mx-auto h-[600px] max-w-[816px]" />
        </div>
        <div className="hidden w-[360px] flex-col gap-3 border-l border-line p-4 lg:flex">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </div>
    </div>
  );
}
