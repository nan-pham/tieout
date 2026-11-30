# Tieout — billing review for RelayCloud's October 2026 close

Built for Numeric's **Finance Engineer Cup II: Billing Battle** (Round 1). RelayCloud and all its records are fictional challenge data.

A reusable month-end workflow that checks **contracts and validated usage against billing and the ledger**, explains every difference with evidence, proposes the October journal entries, and reruns on next month's files.

**Live app:** https://tieout-app.vercel.app/ · Opens straight onto the October 2026 results computed from the supplied package.

## Run it

Requires Node.js 22.12 or later (`node -v`).

```bash
npm install
npm run dev        # http://localhost:5173 — loads the supplied October package automatically
npm test           # engine vs. independent recalculation, to the cent
```

To review another month: **Run a review → Choose folder…** (or drag the folder in). Everything runs in the browser; files are never uploaded. A folder without `review_inputs/` also runs: the month and cutoff are pre-filled from `usage_batch_controls.csv` for you to confirm, and any credit note is held as unapproved until approvals are recorded.

To start the demo over: **Run a review → Reset demo** (click twice). It reloads the supplied October package and clears the approvals, task check-offs and contract-term confirmations saved in this browser; data and calculations are unchanged.

## What Priya gets

| Question | Where |
|---|---|
| 1. What should we have billed for October service, and how does it compare? | **Customers** — every customer, platform and usage separate, plus October revenue as a separate check |
| 2. Which differences need a billing correction, an October adjustment, or more investigation? | **Overview** (work grouped by action, approve-all) · **Findings** (needs action / approved / explained, each with one suggested action, facts, evidence) · **Close & Entries** (under/overbilling, proposed JEs, billing documents, plan updates; the NetSuite JE file contains approved entries only, and the workpaper lists every entry with its status, approver and time) |
| Can I trust the data? | **Data & Controls** — exceptions linked to the finding that resolves them; **Data Sources** shows every NetSuite, Stripe, Salesforce, usage and contract file with row counts and tie-outs. Replace any file and the review reruns (today these are exports; in production each becomes a scheduled API pull running the same checks) |
| 3. How do we catch this next month? | **Next month** — the checks that run every month, carry-forward items to confirm in the next billing run, preventive process changes |

### October 2026 results (supplied package)

| | |
|---|---|
| Underbilled, October service | **$6,835.53** — Juniper Signal Works $3,135.22 (wrong price), Yarrow Ridge $3,074.28 (no usage invoice), Meridian $526.03 (upgrade catch-up), Beacon Marsh $100.00 (late usage) |
| Overbilled, October service | **$3,096.80** — Cedar Harbor Labs (allowance amendment not loaded) |
| October revenue change | **+$3,638.73** — usage +$3,112.70, platform +$526.03; contract-asset reclass +$526.03; 5 proposed entries |
| Billing fix with no October revenue change | Beacon Marsh — accrual already right; the supplemental invoice only moves 1150 → 1100 |
| Not in totals | 49,762 runs on an unverified workspace — conditional $0.00–$19,904.80, held for Product Operations; no owner implied |
| Needs information | Willow Passage — no verified product account, so October usage is not determinable (not zero); reported separately and not matched to the unverified workspace |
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
- `verify/independent_check.py` — a separate Python recalculation (pdftotext + csv + Decimal) for any review month; it reads the month and cutoff from the package's `review_inputs/review_config.json` (or `--month` / `--cutoff`). Its October output `public/verify/expected.json` is the test oracle: `npm test` fails if the engine differs by one cent on any of ~655 values, and a second fixture checks September the same way. Developer-only; nobody needs Python to use the app.

### Review inputs (the two things no system export contains)

`review_inputs/review_config.json` — review month, close cutoff, expected row counts and population (from START_HERE).
`review_inputs/approvals.csv` — Controller approvals, requests and cancellations, each citing its message. A credit note with no approval is flagged, not trusted; a request is never treated as an approval.

If a folder has no `review_config.json`, the app asks for the month and cutoff.

## Next month (e.g. November 2026)

The workflow is the same; only the inputs change. November's close cutoff is business day 8: `2026-12-10T18:00:00-07:00`.

1. **Export the November package** in the same layout, as of the cutoff:
   - `product_usage.csv` and `usage_batch_controls.csv` covering November service (October too, for prior-month context).
   - Stripe invoices, lines and credit notes through the cutoff, including the December 1 usage invoices for November service.
   - NetSuite opening balances at October 31 (after October's approved entries are posted), GL detail for the November period plus December activity through the cutoff, and revenue plans.
   - All executed order forms and amendments, with an updated `contract_register.csv`; `product_account_mapping.csv` with any ownership Product Operations has verified; November's messages.
2. **Add `review_inputs/`**: `review_config.json` with `"reviewMonth": "2026-11"`, the cutoff, and November's source row counts (or remove the counts and that check is skipped); `approvals.csv` with any Controller approvals for November service, one row each, citing its message.
3. **Run a review → Choose folder…**, then review, approve and export. Approvals are stored per month.
4. **Check the Contracts controls first.** CON-3 fails if an amendment in force changes a term the review does not apply automatically (anything other than included runs, overage rate, annual platform rate, monthly platform invoice or a catch-up charge), or changes the overage rate mid-month. Apply those by hand before relying on that customer's findings.
5. **Optional — independent check for November:** `python3 verify/independent_check.py <november_folder> > public/verify/expected-2026-11.json`. The app loads `expected-<YYYY-MM>.json` for the month it reviews and shows "ties out" only when every value agrees.

October's own carry-forward items (the five billing documents) are confirmed by rerunning the **October** package with a newer Stripe export (Data & Controls → replace a file): the Next Month checks turn "Found" when the documents appear. October's results do not change, because that review only counts documents issued by its own cutoff; the row-count check will flag the larger Stripe file, which is expected.

## Key judgments

- **Platform billing basis:** compare the invoices whose billing period covers October (option a in START_HERE). A day-based share is shown for reference only. October revenue is recalculated separately (days/365) and tied through a per-customer roll-forward — billing ≠ revenue.
- **Accruals follow the contract, not the bill.** Where October accruals were booked equal to a wrong invoice, the October entry corrects revenue; the November billing document then only clears 1150/1100.
- **Unverified usage is isolated.** Reconciled to batch controls, never assigned by elimination, kept out of totals, quantified as one unattributed range ($0 if internal; lowest to highest across all contracts if customer-owned). A customer with no verified product account is a separate item: its usage is "not determinable", never zero, and the two are not matched to each other (MSG-2026-131).
- **Mapping and invoice periods are date-based.** Usage is attributed by each record's service date against the mapping row's effective window; a first partial-month usage invoice (period starting mid-month) is matched to its service month.
- **Revenue increases on underbilling assume the correction is approved.** If the Controller waives a supplemental charge, it is a price concession (ASC 606-10-32-7) and the revenue increase is not posted.
- **Contract asset vs. receivable.** Per company policy, any customer net debit in 2200 (including Meridian's unbilled catch-up) is presented in 1160. Under ASC 606-10-45-4 the catch-up is an unconditional right to invoice and could be shown as an unbilled receivable; amounts and revenue are unchanged.
- **Incremental only.** Contract-asset reclass proposes only the change on top of the baseline reclass already in the GL; one customer per entry; platform and usage never netted.
- **Later service is a follow-up,** e.g. Meridian's November invoice at the old $4,000 rate, not reconciled here.

## Deploy

Static site (no server, no secrets). On Vercel: import the repo → framework Vite → build `npm run build` → output `dist`.
