"use client";

import { Archive, ChevronDown, Copy, Filter, Link2, MoreHorizontal, Pencil, Plus, Search, Send, Trash2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { ProductLogo } from "@/components/brand/logos";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Checkbox,
  Dialog,
  DialogClose,
  EmptyState,
  Field,
  IconButton,
  Input,
  Kbd,
  Monogram,
  OtpField,
  Popover,
  Radios,
  Segmented,
  Select,
  Sheet,
  Skeleton,
  Status,
  Switch,
  TBody,
  TD,
  TH,
  THead,
  Table,
  Tabs,
  Textarea,
  Tip,
  ToastCard,
  TooltipProvider,
  floating,
  menuItem,
  menuItemDanger,
  menuLabel,
  menuSeparator,
} from "@/components/ui";

/** The interactive half of the design-system page: every base component, in every state. */
export function ComponentGallery() {
  return (
    <TooltipProvider>
      <div className="flex flex-col gap-12">
        <Buttons />
        <Fields />
        <Choices />
        <StatusAndPeople />
        <Floating />
        <TabsAndTable />
        <Feedback />
      </div>
    </TooltipProvider>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="text-lg font-semibold">{title}</h3>
        {note ? <p className="mt-0.5 max-w-prose text-sm text-muted">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-center gap-4 border-t border-line py-3 first:border-t-0">
      <span className="text-xs text-muted">{label}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function Buttons() {
  const [loading, setLoading] = useState(false);
  return (
    <Group title="Buttons" note="One primary per view: the blue button is the next step. Everything else is secondary or ghost.">
      <div className="paper px-4 py-1">
        <Row label="Variants">
          <Button variant="primary">Send for signature</Button>
          <Button variant="secondary">Save draft</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger">
            <Trash2 aria-hidden />
            Delete
          </Button>
          <Button variant="link">View audit log</Button>
        </Row>
        <Row label="Sizes">
          <Button variant="primary" size="lg">
            Sign in
          </Button>
          <Button variant="primary">New matter</Button>
          <Button variant="primary" size="sm">
            Approve
          </Button>
          <Button variant="secondary" size="xs">
            Add
          </Button>
        </Row>
        <Row label="With icons">
          <Button variant="primary">
            <Send aria-hidden />
            Send
          </Button>
          <Button variant="secondary">
            <Plus aria-hidden />
            Add client
          </Button>
          <Button variant="secondary">
            Filter
            <ChevronDown aria-hidden />
          </Button>
        </Row>
        <Row label="States">
          <Button
            variant="primary"
            loading={loading}
            onClick={() => {
              setLoading(true);
              window.setTimeout(() => setLoading(false), 1600);
            }}
          >
            Run a test call
          </Button>
          <Button variant="primary" disabled>
            Approve
          </Button>
          <Button variant="secondary" disabled>
            Export
          </Button>
        </Row>
        <Row label="Icon buttons">
          <IconButton label="Search" shortcut="⌘K">
            <Search />
          </IconButton>
          <IconButton label="Copy link">
            <Link2 />
          </IconButton>
          <IconButton label="More actions" variant="secondary">
            <MoreHorizontal />
          </IconButton>
          <IconButton label="Filter" size="sm">
            <Filter />
          </IconButton>
          <IconButton label="Edit" size="xs">
            <Pencil />
          </IconButton>
        </Row>
      </div>
    </Group>
  );
}

function Fields() {
  const [code, setCode] = useState("");
  const [court, setCourt] = useState<string | undefined>(undefined);
  return (
    <Group title="Fields" note="One look for everything you type into. Errors say what to do, not just that something is wrong.">
      <div className="paper grid gap-5 p-5 sm:grid-cols-2">
        <Field label="Client name" hint="As it appears on the engagement letter.">
          {(f) => <Input id={f.id} aria-describedby={f.describedBy} placeholder="Acme Corp" />}
        </Field>
        <Field label="Email" error="Enter an email address, like name@firm.com.">
          {(f) => <Input id={f.id} aria-describedby={f.describedBy} aria-invalid={f.invalid} defaultValue="rachel.lee@" />}
        </Field>
        <Field label="Search matters">
          {(f) => <Input id={f.id} leading={<Search />} placeholder="Name, number or client" />}
        </Field>
        <Field label="Hourly rate" optional>
          {(f) => <Input id={f.id} inputMode="decimal" placeholder="0.00" trailing={<span className="text-xs">USD</span>} />}
        </Field>
        <Field label="Court">
          {(f) => (
            <Select
              id={f.id}
              value={court}
              onValueChange={setCourt}
              placeholder="Choose a court"
              options={[
                { value: "sdny", label: "S.D.N.Y.", hint: "Southern District of New York" },
                { value: "edny", label: "E.D.N.Y.", hint: "Eastern District of New York" },
                { value: "nysc", label: "N.Y. Sup. Ct.", hint: "New York Supreme Court" },
              ]}
            />
          )}
        </Field>
        <Field label="Matter number">
          {(f) => <Input id={f.id} disabled defaultValue="HO-2026-0142" />}
        </Field>
        <Field label="Note to the client" className="sm:col-span-2">
          {(f) => <Textarea id={f.id} placeholder="What should the client know before signing?" />}
        </Field>
        <Field label="Sign-in code" hint="We sent a 6-digit code to rachel.lee@haleortiz.example." className="sm:col-span-2">
          {(f) => <OtpField id={f.id} aria-describedby={f.describedBy} value={code} onChange={setCode} />}
        </Field>
      </div>
    </Group>
  );
}

function Choices() {
  const [a, setA] = useState<boolean | "indeterminate">(true);
  const [b, setB] = useState<boolean | "indeterminate">("indeterminate");
  const [view, setView] = useState<"day" | "week" | "month">("week");
  const [access, setAccess] = useState("team");
  return (
    <Group title="Choices" note="Checkboxes and switches keep the sharp corners. Radios stay round, so they never read as checkboxes.">
      <div className="paper grid gap-6 p-5 sm:grid-cols-3">
        <div className="flex flex-col gap-3">
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={a} onCheckedChange={setA} /> Bill this time
          </label>
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={b} onCheckedChange={setB} /> Select all entries
          </label>
          <label className="flex items-center gap-2.5 text-sm text-muted">
            <Checkbox checked={false} disabled /> Locked by billing
          </label>
        </div>
        <div className="flex flex-col gap-3">
          <label className="flex items-center justify-between gap-3 text-sm">
            Two-step verification <Switch defaultChecked />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm">
            Email me a daily digest <Switch />
          </label>
          <Segmented aria-label="Calendar view" value={view} onValueChange={setView} options={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
            { value: "month", label: "Month" },
          ]} />
        </div>
        <Radios
          aria-label="Who can see this matter"
          value={access}
          onValueChange={setAccess}
          options={[
            { value: "firm", label: "Open to the firm" },
            { value: "team", label: "Team only", hint: "Rachel, Marcus and Priya" },
            { value: "walled", label: "Walled", hint: "Behind an ethical wall" },
          ]}
        />
      </div>
    </Group>
  );
}

function StatusAndPeople() {
  return (
    <Group title="Badges, status and people" note="Badges label a record. Status pairs a dot with a word, because color alone never carries meaning.">
      <div className="paper px-4 py-1">
        <Row label="Badges">
          <Badge>Prospect</Badge>
          <Badge tone="blue">Engagement sent</Badge>
          <Badge tone="ok">Paid</Badge>
          <Badge tone="warn">Due in 3 days</Badge>
          <Badge tone="danger">45 days overdue</Badge>
          <Badge tone="outline">Trust account</Badge>
        </Row>
        <Row label="Status">
          <Status kind="verified" />
          <Status kind="review" />
          <Status kind="failed" />
          <Status kind="unchecked" />
          <Status kind="active">Drafting</Status>
        </Row>
        <Row label="People">
          {["Rachel Lee", "Marcus Ortiz", "Priya Shah", "Dana Whitfield", "Tom Becker", "Elena Vasquez"].map((n) => (
            <Tip key={n} label={n}>
              <span tabIndex={0} className="rounded-full">
                <Avatar name={n} />
              </span>
            </Tip>
          ))}
          <span className="ml-3 flex items-center gap-2">
            <Avatar name="Rachel Lee" size="xs" />
            <Avatar name="Rachel Lee" size="sm" />
            <Avatar name="Rachel Lee" size="md" />
            <Avatar name="Rachel Lee" size="lg" />
          </span>
        </Row>
        <Row label="Organizations">
          <span className="flex items-center gap-2 text-sm">
            <Monogram name="Acme Corp" /> Acme Corp
          </span>
          <span className="flex items-center gap-2 text-sm">
            <Monogram name="Northwind Health" /> Northwind Health
          </span>
          <span className="flex items-center gap-2 text-sm">
            <Monogram letter="H" /> Hale &amp; Ortiz LLP
          </span>
        </Row>
        <Row label="Keys">
          <span className="flex items-center gap-1 text-sm text-ink-2">
            Search <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </span>
          <span className="flex items-center gap-1 text-sm text-ink-2">
            New chat <Kbd>⌘</Kbd>
            <Kbd>⇧</Kbd>
            <Kbd>O</Kbd>
          </span>
        </Row>
      </div>
    </Group>
  );
}

function Floating() {
  const [dialog, setDialog] = useState(false);
  return (
    <Group title="Menus, popovers, dialogs and sheets" note="Everything that floats shares one surface: paper with a layered shadow and its own hairline.">
      <div className="paper flex flex-wrap items-center gap-2 p-5">
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button>
              Actions
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="start" sideOffset={6} className={floating}>
              <DropdownMenu.Label className={menuLabel}>Acme Corp v. Brightline</DropdownMenu.Label>
              <DropdownMenu.Item className={menuItem}>
                <Pencil /> Rename
              </DropdownMenu.Item>
              <DropdownMenu.Item className={menuItem}>
                <Copy /> Duplicate
              </DropdownMenu.Item>
              <DropdownMenu.Item className={menuItem}>
                <Archive /> Close matter
                <span className="ml-auto text-xs text-muted">⌘E</span>
              </DropdownMenu.Item>
              <DropdownMenu.Separator className={menuSeparator} />
              <DropdownMenu.Item className={menuItemDanger}>
                <Trash2 /> Delete
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        <Popover trigger={<Button>Set a reminder</Button>}>
          <div className="flex w-64 flex-col gap-3">
            <p className="text-sm font-medium">Remind me about this deadline</p>
            <Segmented aria-label="Remind me" size="sm" fill value="1d" onValueChange={() => {}} options={[
              { value: "1h", label: "1 hour" },
              { value: "1d", label: "1 day" },
              { value: "1w", label: "1 week" },
            ]} />
            <Button variant="primary" size="sm">
              Save reminder
            </Button>
          </div>
        </Popover>

        <Dialog
          open={dialog}
          onOpenChange={setDialog}
          trigger={<Button>Delete a draft</Button>}
          title="Delete this draft?"
          description="The NDA draft for Acme Corp and its 4 versions will be deleted. Signed copies are not affected."
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary">Cancel</Button>
              </DialogClose>
              <Button variant="destructive" onClick={() => setDialog(false)}>
                Delete draft
              </Button>
            </>
          }
        />

        <Sheet
          trigger={<Button>Open a record</Button>}
          title="Dana Whitfield"
          description="General counsel, Acme Corp"
          footer={
            <>
              <Button variant="secondary">Message</Button>
              <Button variant="primary">Schedule a call</Button>
            </>
          }
        >
          <dl className="grid grid-cols-[110px_1fr] gap-y-3 text-sm">
            <dt className="text-muted">Email</dt>
            <dd>dana.whitfield@acme.example</dd>
            <dt className="text-muted">Phone</dt>
            <dd className="tabular-nums">(212) 555-0148</dd>
            <dt className="text-muted">Matters</dt>
            <dd>Acme Corp v. Brightline, Supplier NDA</dd>
            <dt className="text-muted">Owner</dt>
            <dd className="flex items-center gap-2">
              <Avatar name="Rachel Lee" size="sm" /> Rachel Lee
            </dd>
          </dl>
        </Sheet>

        <Tip label="Tooltips are paper too" shortcut="⌘.">
          <Button variant="ghost">Hover for a tooltip</Button>
        </Tip>
      </div>
    </Group>
  );
}

const INVOICES = [
  { id: "INV-1031", client: "Northwind Health", matter: "Data processing agreement", amount: 12450, status: "Sent" },
  { id: "INV-1029", client: "Acme Corp", matter: "Acme Corp v. Brightline", amount: 3900, status: "Overdue" },
  { id: "INV-1027", client: "Harbor & Pine", matter: "Lease renewal", amount: 1820.5, status: "Paid" },
] as const;

function TabsAndTable() {
  const [tab, setTab] = useState<"invoices" | "time" | "expenses">("invoices");
  const [picked, setPicked] = useState<Set<string>>(new Set(["INV-1029"]));
  const all = picked.size === INVOICES.length ? true : picked.size ? "indeterminate" : false;
  return (
    <Group title="Tabs and tables" note="Tables are for scanning: hairline rows, right-aligned money in tabular figures, a hover to follow a line.">
      <div className="paper overflow-hidden">
        <div className="px-4 pt-2">
          <Tabs
            aria-label="Billing"
            value={tab}
            onValueChange={setTab}
            tabs={[
              { value: "invoices", label: "Invoices", count: 3 },
              { value: "time", label: "Time", count: 28 },
              { value: "expenses", label: "Expenses" },
            ]}
          />
        </div>
        <Table>
          <THead>
            <tr>
              <TH className="w-10">
                <Checkbox
                  aria-label="Select all invoices"
                  checked={all}
                  onCheckedChange={(v) => setPicked(v === true ? new Set(INVOICES.map((i) => i.id)) : new Set())}
                />
              </TH>
              <TH>Invoice</TH>
              <TH>Client</TH>
              <TH>Matter</TH>
              <TH align="right">Amount</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {INVOICES.map((inv) => (
              <tr key={inv.id} className={picked.has(inv.id) ? "[&>td]:bg-cta-soft/60" : undefined}>
                <TD>
                  <Checkbox
                    aria-label={`Select ${inv.id}`}
                    checked={picked.has(inv.id)}
                    onCheckedChange={(v) =>
                      setPicked((s) => {
                        const n = new Set(s);
                        if (v === true) n.add(inv.id);
                        else n.delete(inv.id);
                        return n;
                      })
                    }
                  />
                </TD>
                <TD className="font-medium">{inv.id}</TD>
                <TD>
                  <span className="flex items-center gap-2">
                    <Monogram name={inv.client} />
                    {inv.client}
                  </span>
                </TD>
                <TD className="text-ink-2">{inv.matter}</TD>
                <TD numeric>{inv.amount.toLocaleString("en-US", { style: "currency", currency: "USD" })}</TD>
                <TD>
                  <Badge tone={inv.status === "Paid" ? "ok" : inv.status === "Overdue" ? "danger" : "blue"}>{inv.status}</Badge>
                </TD>
              </tr>
            ))}
          </TBody>
        </Table>
      </div>
    </Group>
  );
}

function Feedback() {
  return (
    <Group title="Loading, empty and notes" note="Skeletons take the shape of what's coming. An empty view says what goes there and offers the one way to start.">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="paper flex flex-col gap-3 p-5" aria-label="Loading example">
          <div className="flex items-center gap-3">
            <Skeleton className="size-7 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3 w-2/5" />
              <Skeleton className="h-2.5 w-3/5" />
            </div>
          </div>
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-4/6" />
        </div>
        <div className="paper">
          <EmptyState
            art={<ProductLogo product="agreements" size={40} />}
            title="No agreements yet"
            action={
              <Button variant="primary" size="sm">
                Prepare an agreement
              </Button>
            }
          >
            Send an engagement letter or an NDA for signature. Nothing goes out until you approve it.
          </EmptyState>
        </div>
        <div className="flex flex-col gap-3 sm:col-span-2">
          <Callout title="Replaying a recorded answer">
            No Anthropic API key is set, so test calls replay a recording. Add the key to run live.
          </Callout>
          <Callout tone="warn" title="Two citations need review" action={<Button size="sm">Review</Button>}>
            Spector couldn&apos;t confirm the pin cites in sections 2 and 4.
          </Callout>
          <Callout tone="danger" title="This case was not found">
            <em className="font-serif">Marlowe v. Kestrel Freight</em>, 455 F.3d 912 isn&apos;t in any reporter Spector can reach. Remove it or add a source.
          </Callout>
          <Callout tone="ok">Signed by both parties on Dec 4. A copy is filed to the matter.</Callout>
        </div>
        <div className="flex flex-col items-start gap-2 sm:col-span-2">
          <ToastCard>Saved to Acme Corp</ToastCard>
          <ToastCard tone="info" action="Undo">
            Moved 3 entries to the draft invoice
          </ToastCard>
          <ToastCard tone="danger" action="Retry">
            Couldn&apos;t reach the court&apos;s docket
          </ToastCard>
        </div>
      </div>
    </Group>
  );
}
