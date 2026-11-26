# Billing Review — RelayCloud October 2026 close

A reusable month-end workflow that checks **contracts and validated usage against billing and the ledger**, explains every difference with evidence, proposes the October journal entries, and reruns on next month's files.

**Live app:** _add Vercel URL_ · Opens straight onto the October 2026 results computed from the supplied package.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 — loads the supplied October package automatically
npm test           # engine vs. independent recalculation, to the cent
```

To review another month: **Run a review → Choose folder…** (or drag the folder in). Everything runs in the browser; files are never uploaded.

## What Priya gets

| Question | Where |
|---|---|
| 1. What should we have billed for October service, and how does it compare? | **Expected vs billed** — every customer, platform and usage separate, plus October revenue as a separate check |
| 2. Which differences need a billing correction, an October adjustment, or more investigation? | **Findings** (error / valid explanation / needs information, each with amount, evidence, team action) and **October close** (under/overbilling, proposed JEs, billing documents, plan updates) |
| 3. How do we catch this next month? | **Next month** — the checks that run every month, carry-forward items to confirm in the next billing run, preventive process changes |

### October 2026 results (supplied package)

| | |
|---|---|
| Underbilled, October service | **$6,835.53** — Juniper Signal Works $3,135.22 (wrong price), Yarrow Ridge $3,074.28 (no usage invoice), Meridian $526.03 (upgrade catch-up), Beacon Marsh $100.00 (late usage) |
| Overbilled, October service | **$3,096.80** — Cedar Harbor Labs (allowance amendment not loaded) |
| October revenue change | **+$3,638.73** — usage +$3,112.70, platform +$526.03; contract-asset reclass +$526.03; 5 proposed entries |
| Billing fix with no October revenue change | Beacon Marsh — accrual already right; the supplemental invoice only moves 1150 → 1100 |
| Not in totals | 49,762 runs on an unverified workspace — conditional $0.00–$19,904.80, held for Product Operations (Willow Passage flagged as a lead to check, not assigned) |
| Valid, no action | Zephyr approved concession, Alder void credit, Willow unapproved request, Aspen Vale under allowance, Westhaven duplicate export row |

## How it works

```
package folder ──► load (CSV + PDF text) ──► contract terms (with source line)
                                         ──► usage: de-dup → corrections → cutoff → tie to batch controls
                                         ──► per customer: expected platform invoices & usage charge
                                                           vs Stripe (net of issued credits)
                                                           revenue (days/365) vs NetSuite, roll-forward 1100/1150/1160/2200
                                         ──► findings, billing documents, October JEs, follow-ups, controls
```

- `src/engine/` — pure TypeScript, no UI. Integer cents, rates in micro-dollars, round half up once per component.
  - `contracts.ts` — deterministic term extraction from the executed PDFs (no AI at run time); every term keeps its page/line.
  - `review.ts` — usage validation, allowance (prorated / day-weighted), expected billing, revenue, contract asset, roll-forward.
  - `findings.ts` — classification rules, proposed documents and entries, controls, carry-forward checks.
- `src/ui/` — React views; reviewer decisions (approve/reject findings, confirm contract terms) saved in the browser and exported.
- `verify/independent_check.py` — a separate Python recalculation (pdftotext + csv + Decimal). Its output `public/verify/expected.json` is the test oracle: `npm test` fails if the engine differs by one cent on any of ~655 values. Developer-only; nobody needs Python to use the app.

### Review inputs (the two things no system export contains)

`review_inputs/review_config.json` — review month, close cutoff, expected row counts and population (from START_HERE).
`review_inputs/approvals.csv` — Controller approvals, requests and cancellations, each citing its message. A credit note with no approval is flagged, not trusted; a request is never treated as an approval.

If a folder has no `review_config.json`, the app asks for the month and cutoff.

## Key judgments

- **Platform billing basis:** compare the invoices whose billing period covers October (option a in START_HERE). A day-based share is shown for reference only. October revenue is recalculated separately (days/365) and tied through a per-customer roll-forward — billing ≠ revenue.
- **Accruals follow the contract, not the bill.** Where October accruals were booked equal to a wrong invoice, the October entry corrects revenue; the November billing document then only clears 1150/1100.
- **Unverified usage is isolated.** Reconciled to batch controls, never assigned by elimination, kept out of totals, quantified as a range of outcomes by possible owner.
- **Incremental only.** Contract-asset reclass proposes only the change on top of the baseline reclass already in the GL; one customer per entry; platform and usage never netted.
- **Later service is a follow-up,** e.g. Meridian's November invoice at the old $4,000 rate, not reconciled here.

## Deploy

Static site (no server, no secrets). On Vercel: import the repo → framework Vite → build `npm run build` → output `dist`.
