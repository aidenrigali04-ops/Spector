import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CitationChip } from "@/components/citation-chip";
import { QuoteDiff } from "@/components/check-list";
import { RunPanel } from "@/components/run-panel";
import { BADGE_DESCRIPTIONS, TrustBadge } from "@/components/trust-badge";
import { VerificationStrip } from "@/components/verification-strip";
import { Badge as UiBadge, STATUS_KINDS, STATUS_UI, StatusBadge } from "@/components/ui/badge";
import { Button, type ButtonVariant } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/dialog";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Input } from "@/components/ui/input";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRichItem,
  MenuRichRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { Meter } from "@/components/ui/meter";
import { UI_SCOPE } from "@/components/ui/scope";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card, CardBody, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { contrastRatio, parseDesignTokens } from "@/lib/contrast";
import { SPACE_SCALE, TYPE_SCALE } from "@/lib/design-scale";
import { sampleRunEvents } from "@/lib/sample-run";
import { Badge, reduceRun } from "@spector/core";
import { ChevronDown, FileUp, Paperclip } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import type { ReactNode } from "react";
import { ChipDemo } from "./chip-demo";
import { ThemeToggle } from "./theme-toggle";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

// The CSS is the single source of truth; this page reads it at build time to show names and values.
const TOKENS = parseDesignTokens(readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8"));

const GROUPS: { title: string; names: string[]; pairs?: Record<string, string> }[] = [
  {
    title: "Surfaces and text",
    names: ["background", "foreground", "card", "card-foreground", "popover", "popover-foreground"],
    pairs: { foreground: "background", "card-foreground": "card", "popover-foreground": "popover" },
  },
  {
    title: "Primary",
    names: ["primary", "primary-hover", "primary-foreground"],
    pairs: { "primary-foreground": "primary", primary: "background" },
  },
  {
    title: "Quiet",
    names: ["secondary", "secondary-foreground", "muted", "muted-foreground", "accent", "accent-foreground"],
    pairs: { "secondary-foreground": "secondary", "muted-foreground": "background", "accent-foreground": "accent" },
  },
  {
    title: "Feedback",
    names: ["destructive", "destructive-foreground", "destructive-subtle", "destructive-subtle-foreground", "success", "warning"],
    pairs: {
      "destructive-foreground": "destructive",
      destructive: "background",
      "destructive-subtle-foreground": "destructive-subtle",
      success: "background",
    },
  },
  {
    title: "Lines and focus",
    names: ["border", "input", "ring"],
    pairs: { input: "background", ring: "background", border: "background" },
  },
  {
    title: "Status",
    names: ["verified", "review", "problem", "unchecked"].flatMap((s) => [`status-${s}`, `status-${s}-bg`, `status-${s}-fg`]),
    pairs: Object.fromEntries(["verified", "review", "problem", "unchecked"].map((s) => [`status-${s}-fg`, `status-${s}-bg`])),
  },
];

const ratio = (mode: "light" | "dark", fg: string, bg: string) => contrastRatio(TOKENS[mode][fg], TOKENS[mode][bg]).toFixed(2);

/** Hover and focus forced on, so every state is visible at once. Same classes the components use. */
const HOVER: Record<ButtonVariant, string> = {
  primary: "bg-primary-hover",
  secondary: "bg-accent",
  outline: "bg-accent",
  ghost: "bg-accent",
  destructive: "opacity-90",
  link: "underline",
};
const FOCUSED = "outline-2 outline-solid outline-offset-2 outline-ring";
const STATES = ["Default", "Hover", "Focus", "Disabled", "Error"] as const;

const CORE_TO_STATUS: Record<(typeof STATUS_KINDS)[number], string> = {
  verified: "verified",
  review: "caution",
  not_found: "unverified, existence failed",
  mismatch: "unverified, another check failed",
  unchecked: "out_of_coverage",
};

/** Internal reference: the 2026 design system (tokens, type, base components), then the retiring Ink & Glass pieces. */
export default function DesignPage() {
  const events = sampleRunEvents();
  const run = reduceRun(events);
  const cite = (id: string) => run.citations.find((c) => c.id === id)!;

  return (
    <TooltipProvider>
      <div className={`${UI_SCOPE} min-h-dvh bg-background text-foreground`}>
        <main className="mx-auto flex max-w-6xl flex-col gap-16 px-5 py-12 sm:px-8">
          <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2.5">
                <Image src="/brand/spector-logo.png" alt="" width={24} height={24} className="size-6" />
                <span className="text-sm font-medium text-muted-foreground">Spector · internal</span>
              </div>
              <h1 className="text-[40px] leading-[1.1] font-medium tracking-headline">Design system</h1>
              <p className="max-w-xl text-[15px] leading-6 text-muted-foreground">
                Tokens, type and base components. Every value below is read from globals.css. Contrast ratios are
                measured with WCAG 2.2; text needs 4.5:1 and the focus ring and field edges need 3:1.
              </p>
            </div>
            <ThemeToggle />
          </header>

          <Section title="Colour tokens" note="Name, light value, dark value. Ratios are against the paired token.">
            <div className="flex flex-col gap-10">
              {GROUPS.map((g) => (
                <div key={g.title} className="flex flex-col gap-3">
                  <h3 className="text-sm font-medium text-muted-foreground">{g.title}</h3>
                  <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {g.names.map((name) => (
                      <Swatch key={name} name={name} pairedWith={g.pairs?.[name]} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Type" note="Plus Jakarta Sans for everything. Headlines weight 500, tracking −3.5%.">
            <div className="flex flex-col gap-5 rounded-control border border-border bg-card p-6">
              <TypeRow spec="40 / 44 · 500 · −3.5%">
                <p className="text-[40px] leading-[1.1] font-medium tracking-headline">Check every citation</p>
              </TypeRow>
              <TypeRow spec="28 / 34 · 500 · −3.5%">
                <p className="text-[28px] leading-[1.2] font-medium tracking-headline">7 citations, 2 need review</p>
              </TypeRow>
              <TypeRow spec="20 / 28 · 500 · −3.5%">
                <p className="text-xl leading-7 font-medium tracking-headline">Brown v. Board of Education</p>
              </TypeRow>
              <TypeRow spec="15 / 24 · 400">
                <p className="text-[15px] leading-6">
                  Spector checks that each case exists, that the name, year and court match, and that quotes match the
                  opinion word for word.
                </p>
              </TypeRow>
              <TypeRow spec="13 / 20 · 400 · muted">
                <p className="text-[13px] leading-5 text-muted-foreground">347 U.S. 483, 495 (1954) · checked 4 Dec 2026</p>
              </TypeRow>
            </div>
          </Section>

          <Section title="Status badges" note="Word, icon and colour, the same on every surface. Never colour alone.">
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {STATUS_KINDS.map((k) => {
                const tone = k === "not_found" || k === "mismatch" ? "problem" : k;
                return (
                  <li key={k} className="flex flex-col gap-3 rounded-control border border-border bg-card p-4">
                    <div className="flex items-center justify-between gap-3">
                      <StatusBadge status={k} />
                      <span className={`size-2.5 rounded-full ${STATUS_UI[k].dot}`} aria-hidden />
                    </div>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px] leading-5">
                      <dt className="text-muted-foreground">Word</dt>
                      <dd>{STATUS_UI[k].label}</dd>
                      <dt className="text-muted-foreground">Icon</dt>
                      <dd>{STATUS_UI[k].Icon.displayName}</dd>
                      <dt className="text-muted-foreground">Tokens</dt>
                      <dd className="font-mono text-xs">status-{tone}(-bg, -fg)</dd>
                      <dt className="text-muted-foreground">From core</dt>
                      <dd className="font-mono text-xs">{CORE_TO_STATUS[k]}</dd>
                      <dt className="text-muted-foreground">Contrast</dt>
                      <dd>
                        {ratio("light", `status-${tone}-fg`, `status-${tone}-bg`)}:1 light ·{" "}
                        {ratio("dark", `status-${tone}-fg`, `status-${tone}-bg`)}:1 dark
                      </dd>
                    </dl>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap items-center gap-2 rounded-control border border-border bg-card p-4">
              <span className="text-[13px] text-muted-foreground">Plain badges:</span>
              <UiBadge>Quick</UiBadge>
              <UiBadge variant="outline">Thorough</UiBadge>
              <UiBadge variant="default">New</UiBadge>
            </div>
          </Section>

          <Section title="Button" note="Hover and focus are forced on in their columns. Every size, icon included, has a 44 × 44px touch target; the visible size stays as shown.">
            <StateTable
              rows={(["primary", "secondary", "outline", "ghost", "destructive", "link"] as const).map((v) => ({
                label: v,
                cells: [
                  <Button key="d" variant={v}>Check citations</Button>,
                  <Button key="h" variant={v} className={HOVER[v]}>Check citations</Button>,
                  <Button key="f" variant={v} className={FOCUSED}>Check citations</Button>,
                  <Button key="x" variant={v} disabled>Check citations</Button>,
                  null,
                ],
              }))}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm">Small</Button>
              <Button size="md">Medium</Button>
              <Button size="lg">Large</Button>
              <Button size="icon" variant="outline" aria-label="Attach a file">
                <Paperclip aria-hidden />
              </Button>
            </div>
          </Section>

          <Section title="Input and textarea" note="Fields have a 3:1 edge. Errors set aria-invalid and come with a message.">
            <StateTable
              rows={[
                {
                  label: "input",
                  cells: [
                    <Input key="d" aria-label="Default input" placeholder="Matter name" />,
                    <Input key="h" aria-label="Hover input" placeholder="Matter name" className="border-muted-foreground" />,
                    <Input key="f" aria-label="Focused input" defaultValue="Smith v. Jones" className={FOCUSED} />,
                    <Input key="x" aria-label="Disabled input" defaultValue="Smith v. Jones" disabled />,
                    <Field key="e" id="demo-input-error" message="Enter a matter name.">
                      <Input aria-label="Input with error" invalid aria-describedby="demo-input-error" />
                    </Field>,
                  ],
                },
                {
                  label: "textarea",
                  cells: [
                    <Textarea key="d" aria-label="Default textarea" rows={2} placeholder="Paste a brief" />,
                    <Textarea key="h" aria-label="Hover textarea" rows={2} placeholder="Paste a brief" className="border-muted-foreground" />,
                    <Textarea key="f" aria-label="Focused textarea" rows={2} defaultValue="See Brown, 347 U.S. at 495." className={FOCUSED} />,
                    <Textarea key="x" aria-label="Disabled textarea" rows={2} defaultValue="See Brown, 347 U.S. at 495." disabled />,
                    <Field key="e" id="demo-textarea-error" message="Paste at least one citation.">
                      <Textarea aria-label="Textarea with error" rows={2} invalid aria-describedby="demo-textarea-error" />
                    </Field>,
                  ],
                },
              ]}
            />
          </Section>

          <Section title="Tabs" note="Arrow keys move between tabs. The second list shows a disabled tab.">
            <div className="flex flex-col gap-6 rounded-control border border-border bg-card p-5">
              <Tabs defaultValue="results">
                <TabsList aria-label="Run views">
                  <TabsTrigger value="results">Results</TabsTrigger>
                  <TabsTrigger value="source">Source</TabsTrigger>
                  <TabsTrigger value="log">Log</TabsTrigger>
                </TabsList>
                <TabsContent value="results" className="text-sm text-muted-foreground">7 citations checked.</TabsContent>
                <TabsContent value="source" className="text-sm text-muted-foreground">The opinion text.</TabsContent>
                <TabsContent value="log" className="text-sm text-muted-foreground">What Spector did, step by step.</TabsContent>
              </Tabs>
              <Tabs defaultValue="a">
                <TabsList aria-label="States">
                  <TabsTrigger value="a">Selected</TabsTrigger>
                  <TabsTrigger value="b" className="text-foreground">Hover</TabsTrigger>
                  <TabsTrigger value="c" className={FOCUSED}>Focus</TabsTrigger>
                  <TabsTrigger value="d" disabled>Disabled</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </Section>

          <Section title="Overlays" note="Open each with the mouse or the keyboard. Escape closes and focus returns to the trigger.">
            <div className="flex flex-wrap items-center gap-3 rounded-control border border-border bg-card p-5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="icon" variant="outline" aria-label="Attach a file">
                    <Paperclip aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Attach a file (PDF or Word)</TooltipContent>
              </Tooltip>

              <Menu>
                <MenuTrigger asChild>
                  <Button variant="outline">
                    Mode: Quick <ChevronDown aria-hidden />
                  </Button>
                </MenuTrigger>
                <MenuContent>
                  <MenuLabel>Mode</MenuLabel>
                  <MenuRadioGroup value="quick">
                    <MenuRadioItem value="quick">Quick</MenuRadioItem>
                    <MenuRadioItem value="thorough">Thorough</MenuRadioItem>
                  </MenuRadioGroup>
                  <MenuSeparator />
                  <MenuItem>Copy results</MenuItem>
                  <MenuItem disabled>Export (disabled)</MenuItem>
                  <MenuItem destructive>Delete run</MenuItem>
                </MenuContent>
              </Menu>

              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="outline">Open dialog</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Delete this run?</DialogTitle>
                    <DialogDescription>The 7 results and the document go too. This can’t be undone.</DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button variant="outline">Keep it</Button>
                    </DialogClose>
                    <DialogClose asChild>
                      <Button variant="destructive">Delete</Button>
                    </DialogClose>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              {(["right", "bottom"] as const).map((side) => (
                <Sheet key={side}>
                  <SheetTrigger asChild>
                    <Button variant="outline">Open sheet ({side})</Button>
                  </SheetTrigger>
                  <SheetContent side={side}>
                    <SheetHeader>
                      <SheetTitle>Brown v. Board of Education</SheetTitle>
                      <SheetDescription>347 U.S. 483 (1954) · Supreme Court of the United States</SheetDescription>
                    </SheetHeader>
                    <StatusBadge status="verified" className="self-start" />
                    <p className="text-[15px] leading-6">
                      “Separate educational facilities are inherently unequal.” The quote matches the opinion at page
                      495.
                    </p>
                  </SheetContent>
                </Sheet>
              ))}
            </div>
          </Section>

          <Section title="Scroll area" note="A labelled region takes focus, so the keyboard can scroll it.">
            <ScrollArea label="Sample citations" className="h-48 rounded-control border border-border bg-card">
              <ol className="flex flex-col divide-y divide-border">
                {Array.from({ length: 14 }, (_, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span>
                      Citation {i + 1} · {["Brown v. Board", "Palsgraf v. LIRR", "Roe v. Wade", "Miranda v. Arizona", "Marbury v. Madison"][i % 5]}
                    </span>
                    <StatusBadge status={STATUS_KINDS[i % 5]} />
                  </li>
                ))}
              </ol>
            </ScrollArea>
          </Section>

          <Section title="Card" note="A surface with a hairline border and a 10px radius. Header, body and footer are optional.">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>7 citations checked</CardTitle>
                  <CardDescription>Quick mode · 4 Dec 2026</CardDescription>
                </CardHeader>
                <CardBody className="flex flex-wrap gap-2">
                  <StatusBadge status="verified" />
                  <StatusBadge status="review" />
                  <StatusBadge status="mismatch" />
                </CardBody>
                <CardFooter>
                  <Button size="sm" variant="outline">Copy results</Button>
                  <Button size="sm">Open</Button>
                </CardFooter>
              </Card>
              <Card>
                <CardBody>A card with only a body: no header, no footer.</CardBody>
              </Card>
            </div>
          </Section>

          <Section
            title="Spacing scale"
            note="A 4px base with these steps only. 8 inside a group, 16 between groups on one surface, 24–32 between surfaces, 48–64 around a page's first block. An arbitrary value only where a component's geometry needs one, with a comment."
          >
            <ul className="flex flex-col gap-3 rounded-control border border-border bg-card p-5">
              {SPACE_SCALE.map((s) => (
                <li key={s.px} className="grid grid-cols-[3rem_4rem_1fr] items-center gap-4">
                  <span className="text-small font-medium tabular-nums">{s.px}px</span>
                  <span aria-hidden className="h-3 rounded-full bg-primary" style={{ width: s.px }} />
                  <span className="text-small text-muted-foreground">
                    <code className="text-foreground">*-{s.step}</code> {s.use}
                  </span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Type scale" note="Five sizes, no others. Each surface has one most-prominent element; labels, hints and status lines stay small or caption.">
            <ul className="flex flex-col gap-4 rounded-control border border-border bg-card p-5">
              {TYPE_SCALE.map((t) => (
                <li key={t.name} className="flex flex-col gap-1">
                  <span className={`${t.className} ${t.name === "Display" ? "font-serif font-medium tracking-tight" : t.name === "Title" ? "font-medium tracking-headline" : ""}`}>
                    {t.name} · {t.px}px
                  </span>
                  <span className="text-caption text-muted-foreground">
                    <code>{t.className}</code> {t.use}
                  </span>
                </li>
              ))}
            </ul>
          </Section>

          <Section
            title="Floating surfaces"
            note="Depth only for things that float: the composer bar (rounded-composer, 26px), menus and the slash listbox (rounded-menu, 12px; rows rounded-menu-item, 10px), all with shadow-float. Focus within the composer adds shadow-halo over a --ring edge. Everything else stays flat with hairlines."
          >
            <div className="flex flex-col gap-6 rounded-control border border-border bg-background p-5">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="flex h-24 flex-1 items-end justify-between rounded-composer border border-border bg-card p-2 shadow-float">
                  <span className="px-3 pb-2 text-sm text-muted-foreground">Composer at rest</span>
                  <span aria-hidden className="size-9 rounded-full bg-primary" />
                </div>
                <div className="flex h-24 flex-1 items-end justify-between rounded-composer border border-ring bg-card p-2 shadow-halo">
                  <span className="px-3 pb-2 text-sm text-muted-foreground">Focus within (halo)</span>
                  <span aria-hidden className="size-9 rounded-full bg-primary" />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Menu>
                  <MenuTrigger asChild>
                    <Button variant="outline">
                      Rich menu: Quick <ChevronDown aria-hidden />
                    </Button>
                  </MenuTrigger>
                  <MenuContent className="w-[340px]">
                    <MenuRadioGroup aria-label="Mode" value="quick">
                      <MenuRichRadioItem
                        value="quick"
                        title="Quick"
                        description="Checks every citation"
                        extra={
                          <span className="mt-1 flex gap-3">
                            <Meter label="Speed" value={4} />
                            <Meter label="Depth" value={2} />
                          </span>
                        }
                      />
                      <MenuRichRadioItem
                        value="thorough"
                        title="Thorough"
                        description="Adds a second opinion on every citation"
                        extra={
                          <span className="mt-1 flex gap-3">
                            <Meter label="Speed" value={2} />
                            <Meter label="Depth" value={4} />
                          </span>
                        }
                      />
                    </MenuRadioGroup>
                    <MenuSeparator />
                    <MenuRichItem icon={<FileUp />} title="Upload a file" description="PDF, Word, text or a photo, up to 4 MB" />
                  </MenuContent>
                </Menu>
                <span className="text-sm text-muted-foreground">
                  MenuRichRadioItem and MenuRichItem: a title over a one-line description, with Meter pips where they help.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <HoverCard>
                  <HoverCardTrigger asChild>
                    <Button variant="outline">Hover card: Brown, 347 U.S. at 495</Button>
                  </HoverCardTrigger>
                  <HoverCardContent side="top" align="start">
                    <StatusBadge status="mismatch" className="self-start" />
                    <p className="text-small">One word differs from the opinion.</p>
                    <blockquote className="border-l-2 border-border pl-3 text-small text-muted-foreground">
                      Separate educational facilities are inherently unequal.
                    </blockquote>
                    <p className="text-caption text-muted-foreground">Select to open its source.</p>
                  </HoverCardContent>
                </HoverCard>
                <span className="text-sm text-muted-foreground">
                  HoverCard: a rich, non-interactive preview on hover and focus, in the menus&apos; family. Citation chips use it.
                </span>
              </div>
            </div>
          </Section>

          <Section title="Chip" note="A compact tag. The × is a real button named “Remove <label>”, with a 44 × 44px target; Delete and Backspace also remove.">
            <div className="rounded-control border border-border bg-card p-5">
              <ChipDemo />
            </div>
          </Section>

          <Section title="Separator" note="Hairlines. role=separator, with aria-orientation when vertical; decorative ones are hidden.">
            <div className="flex flex-col gap-4 rounded-control border border-border bg-card p-5 text-sm">
              <span>Above</span>
              <Separator />
              <div className="flex h-6 items-center gap-3">
                <span>Quick</span>
                <Separator orientation="vertical" />
                <span>Federal</span>
                <Separator orientation="vertical" decorative />
                <span>7 citations</span>
              </div>
            </div>
          </Section>

          <Section title="Skeleton" note="Placeholders while content loads. They stop pulsing under reduced motion.">
            <div className="flex flex-col gap-3 rounded-control border border-border bg-card p-5" aria-busy="true">
              <span className="sr-only">Loading results</span>
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
              <div className="flex gap-2">
                <Skeleton className="h-6 w-20 rounded-full" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
            </div>
          </Section>
        </main>
      </div>

      <LegacySections run={run} events={events} cite={cite} />
    </TooltipProvider>
  );
}

function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-1 border-b border-border pb-3">
        <h2 className="text-2xl leading-8 font-medium tracking-headline">{title}</h2>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
      {children}
    </section>
  );
}

function Swatch({ name, pairedWith }: { name: string; pairedWith?: string }) {
  const light = TOKENS.light[name];
  const dark = TOKENS.dark[name];
  return (
    <li className="flex overflow-hidden rounded-control border border-border bg-card">
      <div className="flex w-20 shrink-0 flex-col">
        <div className="flex-1" style={{ background: light }} />
        <div className="flex-1" style={{ background: dark }} />
      </div>
      <div className="flex min-w-0 flex-col gap-0.5 border-l border-border px-3 py-2.5 text-[13px] leading-5">
        <code className="truncate font-mono text-xs font-medium">--{name}</code>
        <span className="text-muted-foreground">
          {light} · {dark}
        </span>
        {pairedWith ? (
          <span className="text-muted-foreground">
            on {pairedWith}: {ratio("light", name, pairedWith)} · {ratio("dark", name, pairedWith)}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function TypeRow({ spec, children }: { spec: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-6">
      <span className="w-40 shrink-0 font-mono text-xs text-muted-foreground">{spec}</span>
      {children}
    </div>
  );
}

function StateTable({ rows }: { rows: { label: string; cells: (ReactNode | null)[] }[] }) {
  return (
    <div className="overflow-x-auto rounded-control border border-border bg-card">
      <table className="w-full min-w-[720px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="px-4 py-2.5 font-medium">
              <span className="sr-only">Variant</span>
            </th>
            {STATES.map((s) => (
              <th key={s} scope="col" className="px-4 py-2.5 font-medium">
                {s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-border last:border-0">
              <th scope="row" className="px-4 py-3 align-top font-mono text-xs font-normal text-muted-foreground">
                {r.label}
              </th>
              {r.cells.map((c, i) => (
                <td key={i} className="px-4 py-3 align-top">
                  {c ?? <span className="text-xs text-muted-foreground">n/a</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Field({ id, message, children }: { id: string; message: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      {children}
      <p id={id} className="text-xs text-destructive">
        {message}
      </p>
    </div>
  );
}

/** Ink & Glass, still used by the live app until Task U6. Rendered outside `.spector-ui` so it keeps its own tokens. */
function LegacySections({
  run,
  events,
  cite,
}: {
  run: ReturnType<typeof reduceRun>;
  events: ReturnType<typeof sampleRunEvents>;
  cite: (id: string) => ReturnType<typeof reduceRun>["citations"][number];
}) {
  return (
    <div className="border-t border-border bg-bg">
      <main className="mx-auto flex max-w-3xl flex-col gap-10 px-6 py-12">
        <header>
          <h2 className="text-2xl font-semibold">Ink &amp; Glass (retiring)</h2>
          <p className="text-muted">The current app&apos;s components and tokens. Task U6 removes them.</p>
        </header>

        <section className="flex flex-col gap-3">
          <h3 className="text-lg font-medium">Trust badges</h3>
          <ul className="flex flex-col gap-3">
            {Badge.options.map((b) => (
              <li key={b} className="flex items-start gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
                <TrustBadge badge={b} asOf="Dec 4, 2026" />
                <span className="text-sm text-muted">{BADGE_DESCRIPTIONS[b].description}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-lg font-medium">Answer with verification (sample)</h3>
          <article className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-5">
            <VerificationStrip run={run} />
            <p className="font-serif text-[17px] leading-7">
              A defendant owes a duty only to people within the zone of foreseeable risk{" "}
              <CitationChip citation={cite("palsgraf")} />. Your draft quotes Brown on segregated schools{" "}
              <CitationChip citation={cite("brown")} />, but one word differs from the opinion. Don&apos;t cite Roe as
              current law <CitationChip citation={cite("roe")} />.
            </p>
          </article>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-lg font-medium">Quote diff</h3>
          <QuoteDiff
            source="Separate educational facilities are inherently unequal."
            quoted="Separate educational facilities are always unequal."
          />
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-lg font-medium">Live panel: sample run</h3>
          <div className="h-[620px] overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface pt-4">
            <RunPanel events={events} />
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-lg font-medium">Old colour tokens</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(["bg", "surface", "surface-2", "text", "muted", "border", "accent"] as const).map((s) => (
              <div key={s} className="overflow-hidden rounded-xl border border-border">
                <div className="h-14" style={{ background: `var(--${s})` }} />
                <p className="bg-surface px-2 py-1 text-xs">{s}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
