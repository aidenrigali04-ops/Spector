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
