# Plan usage: checks per month, shown as usage only

Status: approved direction (owner, 2026-12-07). Build with billing (Stripe), not before.

## Intent
A firm's plan sets how much it can use Spector each month. People see how much of that they have used and when it
resets, the way Claude Code shows plan usage. They never see dollars, model names or Spector's costs.

## Owner decisions
- Plans are sold as **checks per month**.
- The usage screen shows **usage only**: a bar, a percentage and a reset time. No dollars, no spend, no cost per check.
- The look and behaviour follow Claude Code's plan usage view: plain rows, one bar each, "N% used", "Resets …".

## What people see

Settings → Usage (every member):

```
Plan usage

Your firm this month                                   62% used
████████████████████░░░░░░░░░░░░
Resets Jan 1

You this month                                         18% used
██████░░░░░░░░░░░░░░░░░░░░░░░░░░
Resets Jan 1

Learn how usage works
```

- "You this month" is the member's share of the firm's allowance, so they can see their own part.
- Owners and admins also see the plan's name and a "Change plan" button. Members see neither.

In the work area, near the prompt, one line and only at thresholds:

- 80%: "Your firm has used 80% of this month's checks. Resets Jan 1."
- 100%: "Your firm has used this month's checks. They reset Jan 1." The run button is disabled. Admins get "Change
  plan"; members get "Ask an admin".
- A check already running always finishes; the limit applies when a new one starts.

## Visual spec
Follows Claude's plan usage view: one calm column, label and percentage on one line, a thin full-width bar, the
reset time underneath, generous space between rows. Built only from Spector's tokens in `apps/web/src/app/globals.css`,
so it sits with the rest of the app in light and dark.

**Layout.** Settings page column, max width 640px, left aligned. 4px grid.

| Element | Spec |
|---|---|
| Page title "Plan usage" | 20px, semibold, `--foreground`; 8px to the description |
| Description "How much of your plan's checks are used this month." | 14px, `--muted-foreground`; 32px to the first row |
| Row label ("Your firm this month") | 14px, medium, `--foreground`, left |
| "62% used" | 14px, regular, `--muted-foreground`, right, tabular numbers |
| Bar | 8px tall, full width, fully rounded; 8px below the label line |
| Bar track | `--muted` |
| "Resets Jan 1" | 13px, `--muted-foreground`; 6px below the bar |
| Between rows | 24px |
| Firm group and "You" group | split by a 1px `--border` hairline with 24px above and below |
| Admin plan line ("Firm plan · Change plan") | below the last row, 32px gap; plan name 14px `--foreground`, "Change plan" a secondary button, `--radius-control` |

**Bar colour by level.** The percentage text always carries the meaning, so colour is never the only signal.

| Used | Fill | "N% used" text |
|---|---|---|
| under 80% | `--primary` | `--muted-foreground` |
| 80% to 99% | `--status-review` | `--status-review-fg` |
| 100% | `--status-problem` | `--status-problem-fg`, reads "Limit reached" |

**The notice near the prompt** (80% and 100% only). One line above the composer, the composer's width, 10px 14px
padding, `--radius-control`, 13px text. 80%: `--status-review-bg` with `--status-review-fg`. 100%:
`--status-problem-bg` with `--status-problem-fg`, and the action ("Change plan" or "Ask an admin") as a text button
at the right. It can be dismissed at 80% (back at the next threshold); not at 100%.

**Behaviour.** The bar fills from its last value over 300ms on load; no motion with `prefers-reduced-motion`. Each
bar is a `progressbar` with `aria-valuenow`, `aria-valuemin` 0, `aria-valuemax` 100 and an accessible name ("Your
firm's usage this month"). Percentages are whole numbers, rounded down, so 100% appears only when the limit is
reached. No loading spinner: rows render with an empty track and fill when the numbers arrive.

## How it works (for the builder)
- A `plans` table: monthly check allowance, seats, whether Thorough is included. A firm has one plan.
- Stripe sets the firm's plan: subscription created, changed, renewed or cancelled updates the plan through a
  webhook. A paid renewal starts a new month.
- Every AI call is charged against the firm's monthly allowance and against the owner's overall limit (the spend
  ledger), atomically, before the call. Either one used up refuses the call.
- Internally the allowance is measured in cost, so chat and Thorough checks draw from it too. On screen it is one
  percentage; the plan page sells it as "about N checks a month". Builder's call: Thorough counts as more than one
  check-equivalent, derived from its measured cost.
- Percentages come from the AI work log (`ai_work_log`), summed per firm and per member for the current period.
- Copy follows the existing rules: no provider or model names, no dollars, no tokens.

## Not in scope
Overage billing (pay as you go past the allowance), per-member limits set by admins, .edu pricing. Add later.
