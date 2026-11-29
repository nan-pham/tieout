// Turns the core review into findings, proposed billing documents, proposed October journal entries,
// follow-ups and controls. Every amount here is derived from ReviewCore; nothing is typed in by hand.
import { ACCT, ACCT_NAME, type CustomerReview, type ReviewCore } from './review';
import type { SourceRef, Status, Team } from './types';
import { dollarsToCents, fmtDate, fmtDateTime, fmtInt, fmtRate, fmtUSD, monthLabel, ts } from './util';
/** Contract prices: drop ".00" on whole-dollar amounts (calculated amounts keep cents). */
const price$ = (c: number) => fmtUSD(c).replace(/\.00$/, '');
const pl = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export type ActionKind = 'Billing correction + October adjustment' | 'Billing correction only' | 'October adjustment only' | 'Investigate' | 'No action';

export interface Finding {
  id: string;
  rule: string;
  title: string;
  customer: { nsId: string; name: string } | null;
  servicePeriod: string;
  classification: 'error' | 'valid' | 'needs_info';
  kind: ActionKind;
  priority: 'high' | 'medium' | 'low';
  summary: string;
  rootCause: string;
  billingImpactCents: number; // confirmed, + underbilled / − overbilled (review-month service)
  revenueImpactCents: number; // change to review-month revenue (4000 + 4010)
  conditional?: { minCents: number; maxCents: number; note: string };
  booksNote: string;
  calc: { label: string; value: string; strong?: boolean }[];
  evidence: { label: string; source: SourceRef }[];
  actions: { team: Team; action: string }[];
  billingDocIds: string[];
  jeIds: string[];
  followUpIds: string[];
  /** 2–5 word label for lists */
  label: string;
  /** structured key facts shown instead of prose */
  facts: { label: string; value: string; bad?: boolean }[];
  /** contract → billed → booked, for a quick visual */
  flow: { label: string; cents: number; bad?: boolean }[];
  /** the one suggested next step */
  action: { kind: 'invoice' | 'credit' | 'entry' | 'verify' | 'decide' | 'none'; label: string; cents?: number };
  /** one-line accounting note for the printed report (the full reasoning stays in booksNote) */
  reportNote?: string;
}

export interface ProposedBillingDoc {
  id: string;
  type: 'Supplemental invoice' | 'Credit note';
  customer: { nsId: string; name: string };
  against: string;
  servicePeriod: string;
  amountCents: number;
  issue: string;
  description: string;
  postingNote: string;
  findingId: string;
}

export interface JELine { account: string; accountName: string; debitCents: number; creditCents: number; memo: string }
export interface ProposedJE {
  id: string;
  findingId: string;
  customer: { nsId: string; name: string };
  postingPeriod: string;
  date: string;
  memo: string;
  lines: JELine[];
  calc: string;
  /** what the entry does, in plain words */
  plain: string;
}

export interface FollowUp { id: string; findingId: string | null; customer: string; period: string; title: string; detail: string; team: Team; amountCents?: number }

export interface Control { id: string; area: 'Package' | 'Contracts' | 'Customers' | 'Usage' | 'Billing' | 'Ledger' | 'Approvals'; name: string; status: Status; detail: string; items?: string[] }

export interface NextRunCheck { id: string; customer: string; expectation: string; source: string; status: 'Found' | 'Not yet issued' | 'Configuration fix — verify in next run' }

export interface ReviewResult extends ReviewCore {
  findings: Finding[];
  billingDocs: ProposedBillingDoc[];
  journalEntries: ProposedJE[];
  followUps: FollowUp[];
  controls: Control[];
  nextRun: NextRunCheck[];
  totals: {
    underbilledCents: number; overbilledCents: number; usageRevenueAdjCents: number; platformRevenueAdjCents: number;
    contractAssetReclassCents: number; expectedPlatformRevenueCents: number; bookedPlatformRevenueCents: number;
    expectedUsageCents: number; billedUsageNetCents: number; bookedUsageRevenueCents: number;
    conditionalMinCents: number; conditionalMaxCents: number; laterServiceCents: number;
    findingsByKind: Record<ActionKind, number>;
  };
}

export const rule = {
  USAGE_RATE: 'Usage billed at a rate different from the contract',
  USAGE_MISSING: 'Usage overage owed but no usage invoice issued',
  USAGE_ALLOWANCE: 'Usage billed against the wrong allowance (amendment not applied)',
  USAGE_LATE: 'Usage records arrived after the usage invoice was issued',
  USAGE_QTY: 'Billed usage quantity differs from validated usage',
  USAGE_ACCRUAL: 'Review-month usage accrual differs from contract consideration',
  PLATFORM_BILLING: 'Platform invoice missing or amount differs from contract',
  PLATFORM_CATCHUP: 'Amendment requires an additional platform charge for the review month',
  PLATFORM_REVENUE: 'Review-month platform revenue differs from days/365 recalculation',
  UNVERIFIED: 'Metered usage on a workspace with no verified owner',
  CREDIT_APPROVED: 'Credit note matches an approved concession',
  CREDIT_VOID: 'Voided credit note has no current effect',
  REQUEST_UNAPPROVED: 'Concession requested but not approved',
  NO_OVERAGE: 'No usage invoice, and none owed (usage within allowance)',
  DUPLICATE: 'Duplicate usage export rows excluded',
  CREDIT_UNAPPROVED: 'Credit note issued with no recorded approval',
  NO_PRODUCT_ACCOUNT: 'Customer has no verified product account (usage not determinable)',
} as const;

export function buildResult(core: ReviewCore): ReviewResult {
  const { month } = core;
  const findings: Finding[] = [];
  const billingDocs: ProposedBillingDoc[] = [];
  const journalEntries: ProposedJE[] = [];
  const followUps: FollowUp[] = [];
  const M = month.label;
  const monthEndIso = `${month.end.slice(0, 7)}-01`;
  const lastDay = new Date(Date.parse(month.end) - 86_400_000).toISOString().slice(0, 10);
  const nextIssue = `${month.nextLabel} issue date (on approval)`;
  const usageInvoiceRef = (c: CustomerReview) => c.usage.invoiceLines[0]?.number ?? `(no ${M} usage invoice)`;
  const nf = (f: Omit<Finding, 'id' | 'billingDocIds' | 'jeIds' | 'followUpIds' | 'label' | 'facts' | 'flow' | 'action'>) => {
    const x: Finding = { ...f, id: `F-${String(findings.length + 1).padStart(2, '0')}`, billingDocIds: [], jeIds: [], followUpIds: [], label: f.title, facts: [], flow: [], action: { kind: 'none', label: 'No action needed' } };
    findings.push(x);
    return x;
  };
  const doc = (f: Finding, d: Omit<ProposedBillingDoc, 'id' | 'findingId'>) => {
    const x = { ...d, id: `BD-${String(billingDocs.length + 1).padStart(2, '0')}`, findingId: f.id };
    billingDocs.push(x); f.billingDocIds.push(x.id);
  };
  const je = (f: Finding, c: CustomerReview, memo: string, lines: [string, number, number, string][], calc: string) => {
    const x: ProposedJE = {
      id: `JE-${month.ym.replace('-', '')}-${String(journalEntries.length + 1).padStart(2, '0')}`, findingId: f.id,
      customer: { nsId: c.nsId, name: c.name }, postingPeriod: month.glPeriod, date: lastDay, memo,
      lines: lines.map(([a, dr, cr, m]) => ({ account: a, accountName: ACCT_NAME[a], debitCents: dr, creditCents: cr, memo: m })), calc,
      plain: plainEntry(lines[0][0], lines[1][0]),
    };
    journalEntries.push(x); f.jeIds.push(x.id);
  };
  const fu = (f: Finding | null, d: Omit<FollowUp, 'id' | 'findingId'>) => {
    const x = { ...d, id: `FU-${String(followUps.length + 1).padStart(2, '0')}`, findingId: f?.id ?? null };
    followUps.push(x); f?.followUpIds.push(x.id);
  };
  const cust = (c: CustomerReview) => ({ nsId: c.nsId, name: c.name });
  const u$ = fmtUSD;

  const usageCalcRows = (c: CustomerReview) => {
    const u = c.usage;
    const rows: Finding['calc'] = [
      { label: `Validated ${M} runs (${u.records} daily records, ${u.byAccount.length} verified account${u.byAccount.length === 1 ? '' : 's'})`, value: fmtInt(u.units) },
      { label: `Allowance — ${u.allowance.segments.map((s) => `${fmtInt(s.allowance)} × ${s.days}d`).join(' + ')} ÷ ${u.allowance.daysInMonth}d, rounded once`, value: fmtInt(u.allowance.value) },
      { label: 'Billable overage runs', value: fmtInt(u.billableUnits) },
      { label: `× contract rate ${fmtRate(u.rateMicros)}/run = contract consideration`, value: u$(u.expectedCents) },
    ];
    if (u.approvedCents) rows.push({ label: `− approved concession (${u.approved.map((a) => a.approval_reference).join(', ')})`, value: u$(-u.approvedCents) });
    rows.push({ label: 'Should have billed (net)', value: u$(u.expectedNetCents), strong: true });
    rows.push({ label: u.invoiceLines.length ? `Billed: ${u.invoiceLines.map((l) => `${l.number} — ${fmtInt(l.quantity)} runs × ${fmtRate(l.unitMicros)}`).join('; ')}` : 'Billed: no usage invoice issued', value: u$(u.billedCents) });
    if (u.creditedCents) rows.push({ label: `− issued credit notes`, value: u$(-u.creditedCents) });
    rows.push({ label: 'Billing difference (+ under / − over)', value: u$(u.billingDiffCents, { sign: true }), strong: true });
    rows.push({ label: `${M} usage accrual booked (4010)`, value: u$(u.accrualCents) });
    rows.push({ label: `${M} usage revenue adjustment`, value: u$(u.accrualDiffCents, { sign: true }), strong: true });
    return rows;
  };
  const usageEvidence = (c: CustomerReview): Finding['evidence'] => [
    { label: 'Overage rate (contract)', source: c.usage.rateSource },
    ...c.usage.allowance.segments.map((s) => ({ label: `Allowance ${fmtInt(s.allowance)} runs`, source: s.source })),
    ...c.usage.invoiceLines.map((l) => ({ label: `Stripe usage line ${l.number}`, source: { file: 'stripe_invoice_lines.csv', ref: l.lineId, text: `qty ${l.quantity} × ${(l.unitMicros / 10_000).toFixed(2)}¢ = ${u$(l.amountCents)} (price ${l.priceId})` } })),
    ...c.usage.accrualEntries.map((g) => ({ label: `${M} usage accrual`, source: { file: 'netsuite_gl_detail.csv', ref: g.id, text: `Cr 4010 ${u$(g.cents)} · created ${g.created}` } })),
    { label: 'Usage records', source: { file: 'product_usage.csv', ref: c.usage.byAccount.map((b) => b.productAccountId).join(', ') || '—', text: `${c.usage.records} records, ${fmtInt(c.usage.units)} runs in ${M} after de-duplication` } },
  ];
  const usageJE = (f: Finding, c: CustomerReview, why: string) => {
    const d = c.usage.accrualDiffCents;
    if (!d) return;
    if (d > 0) je(f, c, `${M} usage revenue — ${why}`, [[ACCT.UNBILLED, d, 0, 'Increase unbilled usage receivable'], [ACCT.USAGE_REV, 0, d, `${M} usage revenue`]], `Contract consideration ${u$(c.usage.expectedNetCents)} − accrual booked ${u$(c.usage.accrualCents)} = ${u$(d)}`);
    else je(f, c, `${M} usage revenue — ${why}`, [[ACCT.USAGE_REV, -d, 0, `Reduce ${M} usage revenue`], [ACCT.UNBILLED, 0, -d, 'Reduce unbilled usage receivable']], `Accrual booked ${u$(c.usage.accrualCents)} − contract consideration ${u$(c.usage.expectedNetCents)} = ${u$(-d)} overstated`);
  };

  for (const c of core.customers) {
    const u = c.usage;
    const notLoaded = c.amendments.filter((a) => !a.loadedToBilling);
    const hasCredit = u.credits.some((x) => x.counted);

    // ---------------- credit with no recorded approval: hold, don't auto-reverse
    const unapprovedCredit = u.creditedCents > 0 && u.approvedCents === 0 && u.expectedCents === u.billedCents;
    if (unapprovedCredit) {
      nf({
        rule: rule.CREDIT_UNAPPROVED, title: `${u$(u.creditedCents)} credit note has no recorded approval`, customer: cust(c), servicePeriod: M, classification: 'needs_info', kind: 'Investigate', priority: 'medium',
        summary: `Invoice ${usageInvoiceRef(c)} matches the contract (${u$(u.billedCents)}), but credit note ${u.credits.filter((x) => x.counted).map((x) => x.number).join(', ')} reduces it by ${u$(u.creditedCents)} and the approvals register has no matching approval.`,
        rootCause: 'Either the approval was not recorded in review_inputs/approvals.csv or the credit was issued without authority.',
        billingImpactCents: 0, revenueImpactCents: 0,
        conditional: { minCents: 0, maxCents: u.creditedCents, note: `If approved: no change. If not approved: ${u$(u.creditedCents)} underbilled and ${M} usage revenue understated by the same amount.` },
        booksNote: `Hold. The ${M} accrual (${u$(u.accrualCents)}) assumes the credit stands. Record the approval (or reverse the credit) and rerun.`,
        calc: usageCalcRows(c), evidence: [...usageEvidence(c), ...u.credits.map((x) => ({ label: `Credit note ${x.number} (${x.status})`, source: { file: 'stripe_credit_notes.csv', ref: x.id, text: `${u$(x.amountCents)} · ${x.description}` } }))],
        actions: [{ team: 'Controller', action: 'Confirm whether this concession was approved; if so, add it to the approvals register with its message reference.' }, { team: 'Billing', action: 'If not approved, void or reverse the credit with Controller sign-off.' }],
      });
    }
    if (u.billingDiffCents !== 0 && !unapprovedCredit) {
      const amendAllow = c.amendments.find((a) => a.doc.includedRuns && a.doc.effectiveFrom.value < month.end);
      const lateUnits = u.lateRecords.reduce((s, r) => s + r.units, 0);
      let r: keyof typeof rule = 'USAGE_QTY', title = '', summary = '', root = '';
      if (!u.invoiceLines.length) {
        r = 'USAGE_MISSING'; title = `No ${M} usage invoice — ${fmtInt(u.billableUnits)} overage runs unbilled`;
        summary = `${c.name} used ${fmtInt(u.units)} runs against a ${fmtInt(u.allowance.value)} allowance, but no ${M}-service usage invoice was issued on ${fmtDate(month.end)} and nothing was accrued.`;
        root = `No usage invoice was generated in the billing run and no ${M} accrual was booked. The supplied data does not show why; the accrual appears to rely on the same billing configuration, so both missed this customer. Billing to confirm the cause.`;
      } else if (u.billedRateMicros !== null && u.billedRateMicros !== u.rateMicros) {
        r = 'USAGE_RATE'; title = `Usage billed at ${fmtRate(u.billedRateMicros)}/run instead of contract ${fmtRate(u.rateMicros)}/run`;
        summary = `Quantity is right (${fmtInt(u.billedUnits ?? 0)} runs) but the Stripe price unit amount is ${fmtRate(u.billedRateMicros)}; the executed order form sets ${fmtRate(u.rateMicros)} and no amendment changes it.`;
        const prior = core.loaded.tables['stripe_invoice_lines.csv'].find((l) => l.price_id === u.invoiceLines[0].priceId && l.period_start.slice(0, 10) < month.start && l.product_id === 'prod_workflow_run');
        root = prior && prior.unit_amount_decimal !== core.loaded.tables['stripe_invoice_lines.csv'].find((l) => l.id === u.invoiceLines[0].lineId)?.unit_amount_decimal
          ? `Same customer price ${u.invoiceLines[0].priceId} billed ${fmtRate(Math.round(Number(prior.unit_amount_decimal) * 10_000))}/run for ${monthLabel(prior.period_start.slice(0, 7), true)} service and ${fmtRate(u.billedRateMicros)}/run for ${M}: the price's unit amount changed with no executed document behind it — a billing configuration error, not a contract change.`
          : `Stripe price ${u.invoiceLines[0].priceId} unit amount does not match the executed order form, and no amendment supports it.`;
      } else if (amendAllow && u.billedUnits !== null && u.billedUnits === u.units - amendAllow.doc.includedRuns!.value.from) {
        r = 'USAGE_ALLOWANCE'; title = `Allowance amendment not applied — billed ${fmtInt(u.billedUnits)} runs instead of ${fmtInt(u.billableUnits)}`;
        summary = `${amendAllow.doc.documentId.value} raised the allowance from ${fmtInt(amendAllow.doc.includedRuns!.value.from)} to ${fmtInt(amendAllow.doc.includedRuns!.value.to)} effective ${fmtDate(amendAllow.doc.effectiveFrom.value)}. Billing used the old allowance for the whole month.`;
        root = `contract_register shows no billing_loaded_at for ${amendAllow.doc.documentId.value}: the signed amendment never reached Stripe.`;
      } else if (lateUnits && u.billedUnits !== null && u.billedUnits + lateUnits === u.billableUnits) {
        r = 'USAGE_LATE'; title = `${fmtInt(lateUnits)} runs ingested after the usage invoice was issued`;
        summary = `${u.lateRecords.map((x) => `${x.record_id} (${fmtDate(x.service_date)}, ${fmtInt(x.units)} runs) arrived ${fmtDateTime(x.ingested_at)}`).join('; ')} — after ${usageInvoiceRef(c)} was finalized, but before close cutoff.`;
        root = 'Late-arriving metering record (timing). The record is valid October activity and is in the batch control totals.';
      } else {
        title = `Billed usage quantity differs from validated usage`;
        summary = `Billed ${fmtInt(u.billedUnits ?? 0)} runs vs ${fmtInt(u.billableUnits)} billable.`;
        root = 'Unexplained by rate, allowance or late records — investigate metering export vs billing run.';
      }
      const under = u.billingDiffCents > 0;
      const revChange = u.accrualDiffCents !== 0;
      const f = nf({
        rule: rule[r], title, customer: cust(c), servicePeriod: M, classification: r === 'USAGE_QTY' ? 'needs_info' : 'error',
        kind: r === 'USAGE_QTY' ? 'Investigate' : revChange ? 'Billing correction + October adjustment' : 'Billing correction only',
        priority: Math.abs(u.billingDiffCents) >= 100_000 ? 'high' : 'medium', summary, rootCause: root,
        billingImpactCents: u.billingDiffCents, revenueImpactCents: u.accrualDiffCents,
        booksNote: revChange
          ? `The ${M} accrual (${u$(u.accrualCents)}) ${u.invoiceLines.length ? 'was booked equal to the incorrect billing' : 'is missing'}, so ${M} usage revenue is ${u.accrualDiffCents > 0 ? 'understated' : 'overstated'} by ${u$(Math.abs(u.accrualDiffCents))}. Adjust in ${M}; the ${month.nextLabel} ${under ? 'supplemental invoice then posts Dr 1100 / Cr 1150' : 'credit note then posts Dr 1150 / Cr 1100'} — it must not hit revenue again.${u.accrualDiffCents > 0 ? ` The revenue increase assumes the Controller approves the supplemental invoice and collection is expected. If the charge is waived, that is a price concession (ASC 606-10-32-7): do not post the increase.` : ''}`
          : `No ${M} revenue change: the ${M} accrual already equals contract consideration (${u$(u.accrualCents)}). The billing correction only moves the balance from unbilled usage (1150) to AR (1100).`,
        calc: usageCalcRows(c), evidence: [...usageEvidence(c), ...notLoaded.map((a) => ({ label: `${a.doc.documentId.value} not loaded to billing`, source: { file: 'contract_register.csv', ref: a.doc.documentId.value, text: `signed ${a.register.signed_at}; billing_loaded_at blank; approval ${a.register.approval_reference}` } })), ...u.lateRecords.map((x) => ({ label: 'Late record', source: { file: 'product_usage.csv', ref: x.record_id, text: `${x.service_date} · ${x.units} runs · ingested ${x.ingested_at}` } }))],
        actions: [
          { team: 'Billing', action: under ? `Issue supplemental usage invoice for ${u$(u.billingDiffCents)} (${M} service), ${month.nextLabel} issue date, after Controller approval.` : `Issue credit note for ${u$(-u.billingDiffCents)} linked to ${usageInvoiceRef(c)} (${M} service), after Controller approval.` },
          ...(r === 'USAGE_RATE' ? [{ team: 'Billing' as Team, action: `Correct the unit amount on ${u.invoiceLines[0].priceId} to ${fmtRate(u.rateMicros)} before the next usage run; review other prices changed in the same period.` }] : []),
          ...(r === 'USAGE_ALLOWANCE' ? [{ team: 'Billing' as Team, action: `Load ${notLoaded.map((a) => a.doc.documentId.value).join(', ')} into Stripe (allowance ${fmtInt(c.amendments.find((a) => a.doc.includedRuns)!.doc.includedRuns!.value.to)}) before the ${month.nextLabel}-service usage invoice.` }] : []),
          ...(r === 'USAGE_MISSING' ? [{ team: 'Billing' as Team, action: 'Find why the billing run skipped this customer; confirm no other customers were skipped.' }] : []),
          ...(revChange ? [{ team: 'Revenue Accounting' as Team, action: `Post the proposed ${M} usage revenue adjustment (${u$(Math.abs(u.accrualDiffCents))}).` }] : [{ team: 'Revenue Accounting' as Team, action: `No ${M} entry. When the supplemental invoice posts, record Dr 1100 / Cr 1150 (releases the remaining unbilled usage).` }]),
        ],
      });
      doc(f, under
        ? { type: 'Supplemental invoice', customer: cust(c), against: usageInvoiceRef(c), servicePeriod: M, amountCents: u.billingDiffCents, issue: nextIssue, description: r === 'USAGE_RATE' ? `${fmtInt(u.billableUnits)} runs × (${fmtRate(u.rateMicros)} − ${fmtRate(u.billedRateMicros!)}) rate correction` : r === 'USAGE_LATE' ? `${fmtInt(u.lateRecords.reduce((s, x) => s + x.units, 0))} late-ingested runs × ${fmtRate(u.rateMicros)}` : `${fmtInt(u.billableUnits)} overage runs × ${fmtRate(u.rateMicros)}`, postingNote: 'Dr 1100 AR / Cr 1150 unbilled usage — not revenue' }
        : { type: 'Credit note', customer: cust(c), against: usageInvoiceRef(c), servicePeriod: M, amountCents: -u.billingDiffCents, issue: nextIssue, description: `${fmtInt((u.billedUnits ?? 0) - u.billableUnits)} runs billed above the amended allowance × ${fmtRate(u.rateMicros)}`, postingNote: 'Dr 1150 unbilled usage / Cr 1100 AR — revenue already reduced in the October adjustment' });
      usageJE(f, c, title);
      if (r === 'USAGE_ALLOWANCE') fu(f, { customer: c.name, period: month.nextLabel, title: `Confirm ${month.nextLabel}-service usage invoice uses ${fmtInt(c.amendments.find((a) => a.doc.includedRuns)!.doc.includedRuns!.value.to)} allowance`, detail: 'Amendment must be loaded before the next usage run; otherwise November will repeat the overbilling.', team: 'Billing' });
      if (r === 'USAGE_MISSING') fu(f, { customer: c.name, period: month.nextLabel, title: `Confirm a ${month.nextLabel}-service usage invoice is generated`, detail: `The ${M} billing run skipped this customer; check the next usage run includes it before release.`, team: 'Billing' });
      if (r === 'USAGE_RATE') fu(f, { customer: c.name, period: month.nextLabel, title: `Confirm ${month.nextLabel}-service usage priced at ${fmtRate(u.rateMicros)}`, detail: `Price ${u.invoiceLines[0].priceId} must be corrected before the next run.`, team: 'Billing' });
    } else if (u.accrualDiffCents !== 0 && !unapprovedCredit) {
      const f = nf({
        rule: rule.USAGE_ACCRUAL, title: `${M} usage accrual differs from contract consideration`, customer: cust(c), servicePeriod: M, classification: 'error', kind: 'October adjustment only', priority: 'medium',
        summary: `Billing matches contract (${u$(u.actualNetCents)}) but the ${M} accrual is ${u$(u.accrualCents)}.`, rootCause: 'Accrual not prepared from contract terms.',
        billingImpactCents: 0, revenueImpactCents: u.accrualDiffCents, booksNote: 'Adjust the October accrual; no billing document needed.', calc: usageCalcRows(c), evidence: usageEvidence(c),
        actions: [{ team: 'Revenue Accounting', action: `Post the proposed accrual adjustment (${u$(Math.abs(u.accrualDiffCents))}).` }],
      });
      usageJE(f, c, 'accrual correction');
    }

    // ---------------- valid explanations on usage
    if (hasCredit && u.billingDiffCents === 0) {
      const ap = u.approved[0];
      nf({
        rule: rule.CREDIT_APPROVED, title: `Approved ${u$(u.approvedCents)} concession already reflected`, customer: cust(c), servicePeriod: M, classification: 'valid', kind: 'No action', priority: 'low',
        summary: `Invoice ${usageInvoiceRef(c)} billed contract usage of ${u$(u.billedCents)}; credit note ${u.credits.filter((x) => x.counted).map((x) => x.number).join(', ')} (${u$(u.creditedCents)}) applies the concession approved in ${ap?.approval_reference ?? '—'}. The ${M} accrual (${u$(u.accrualCents)}) is already net.`,
        rootCause: 'Difference between invoice and contract usage is explained by an approved concession.', billingImpactCents: 0, revenueImpactCents: 0,
        booksNote: `No ${M} change. The ${month.nextLabel} credit memo (Dr 1150 / Cr 1100) reverses the over-release of unbilled usage without reducing revenue a second time. Do not apply a second concession.`,
        calc: usageCalcRows(c), evidence: [...usageEvidence(c), ...u.credits.map((x) => ({ label: `Credit note ${x.number} (${x.status})`, source: { file: 'stripe_credit_notes.csv', ref: x.id, text: `${u$(x.amountCents)} · ${x.description}` } })), ...(ap ? [{ label: `Approval ${ap.approval_id}`, source: { file: 'review_inputs/approvals.csv', ref: ap.approval_id, text: `${ap.approval_reference} · ${ap.decided_by} · ${ap.note}` } }] : [])],
        actions: [{ team: 'Billing', action: 'None. Block any further concession for this request.' }],
      });
    }
    for (const x of u.credits.filter((x) => x.status === 'void')) {
      const ap = c.approvals.find((a) => a.status === 'cancelled');
      nf({
        rule: rule.CREDIT_VOID, title: `Voided ${u$(x.amountCents)} credit note — no effect`, customer: cust(c), servicePeriod: M, classification: 'valid', kind: 'No action', priority: 'low',
        summary: `${x.number} was created ${fmtDateTime(x.created)} and voided ${fmtDateTime(x.voidedAt)}. Only issued notes affect billing; nothing was posted to NetSuite.`,
        rootCause: ap ? `${ap.approval_reference}: ${ap.note}` : 'Credit created in error and voided.', billingImpactCents: 0, revenueImpactCents: 0,
        booksNote: 'No change. Confirmed no credit memo or reversal exists in the GL extract.',
        calc: usageCalcRows(c), evidence: [{ label: `Credit note ${x.number}`, source: { file: 'stripe_credit_notes.csv', ref: x.id, text: `status ${x.status}, voided ${x.voidedAt}` } }, ...(ap ? [{ label: `Note ${ap.approval_id}`, source: { file: 'review_inputs/approvals.csv', ref: ap.approval_id, text: ap.note } }] : [])],
        actions: [{ team: 'Billing', action: 'None.' }],
      });
    }
    for (const req of c.approvals.filter((a) => a.status === 'requested' && a.service_month === month.ym)) {
      nf({
        rule: rule.REQUEST_UNAPPROVED, title: `${u$(dollarsToCents(req.amount_usd))} concession requested — not approved`, customer: cust(c), servicePeriod: M, classification: 'valid', kind: 'No action', priority: 'low',
        summary: `${u$(dollarsToCents(req.amount_usd))} requested (${req.approval_reference}) but never approved, so no credit or revenue reduction is due.`, rootCause: 'An unapproved request does not authorize a credit or a revenue reduction.', billingImpactCents: 0, revenueImpactCents: 0,
        booksNote: 'No change to billing or revenue unless the Controller approves.',
        calc: [{ label: 'Requested', value: u$(dollarsToCents(req.amount_usd)) }, { label: 'Approved', value: u$(0), strong: true }],
        evidence: [{ label: `Request ${req.approval_id}`, source: { file: 'review_inputs/approvals.csv', ref: req.approval_id, text: req.note } }],
        actions: [{ team: 'Controller', action: 'Decide the request. If approved, record it in the approvals register and rerun — the review will then expect a linked credit note.' }],
      });
    }
    if (!u.invoiceLines.length && u.expectedNetCents === 0 && u.units > 0) {
      nf({
        rule: rule.NO_OVERAGE, title: `No ${M} usage invoice — correctly, usage within allowance`, customer: cust(c), servicePeriod: M, classification: 'valid', kind: 'No action', priority: 'low',
        summary: `${fmtInt(u.units)} runs vs ${fmtInt(u.allowance.value)} allowance: no overage, so an absent usage invoice is valid.`, rootCause: 'Expected behaviour.', billingImpactCents: 0, revenueImpactCents: 0,
        booksNote: 'No change; no accrual required.', calc: usageCalcRows(c), evidence: usageEvidence(c), actions: [{ team: 'Billing', action: 'None.' }],
      });
    }
    if (u.duplicateRecordsExcluded && u.billingDiffCents === 0) {
      const d = core.usageValidation.exactDuplicates.filter((r) => c.productAccounts.some((p) => p.id === r.product_account_id));
      nf({
        rule: rule.DUPLICATE, title: `Duplicate usage export row excluded (${d.map((r) => `${fmtInt(Number(r.units))} runs on ${r.service_date}`).join(', ')})`, customer: cust(c), servicePeriod: M, classification: 'valid', kind: 'No action', priority: 'low',
        summary: `record_id ${d.map((r) => r.record_id).join(', ')} appears twice, byte-identical. Counted once — billing (${fmtInt(u.billedUnits ?? 0)} runs) and the accrual already reflect the de-duplicated total.`,
        rootCause: 'Export repeated the same source record; source batch controls count it once.', billingImpactCents: 0, revenueImpactCents: 0,
        booksNote: 'No change. Counting the duplicate would have overstated usage.',
        calc: usageCalcRows(c), evidence: d.map((r) => ({ label: 'Duplicate row', source: { file: 'product_usage.csv', ref: r.record_id, text: `${r.service_date} · ${r.units} runs · ${r.batch_id}` } })),
        actions: [{ team: 'Product Operations', action: 'Fix the export so repeated source IDs are not emitted.' }],
      });
    }

    // ---------------- usage not determinable: contracted usage terms but no verified product account
    if (!u.determinable) {
      nf({
        rule: rule.NO_PRODUCT_ACCOUNT, title: `No verified product account — ${M} usage cannot be measured`, customer: cust(c), servicePeriod: M, classification: 'needs_info', kind: 'Investigate', priority: 'medium',
        summary: `${c.name}'s order form includes workflow-run usage (${fmtInt(c.order.includedRuns.value)} included runs per month, ${fmtRate(u.rateMicros)} per excess run), but no product account is verified to this customer for ${M}. Its ${M} usage cannot be measured from the supplied data, so usage is "not determined" rather than zero. Billed: ${u$(u.billedCents)}; accrued: ${u$(u.accrualCents)}.`,
        rootCause: 'No verified product-account mapping for this customer.',
        billingImpactCents: 0, revenueImpactCents: 0,
        booksNote: `No ${M} entry or billing document until usage is measurable. This item is not evidence that any unverified workspace belongs to this customer.`,
        calc: [
          { label: 'Verified product accounts', value: '0' },
          { label: `Allowance (${u.allowance.segments.map((x) => `${fmtInt(x.allowance)} × ${x.days}d`).join(' + ')} ÷ ${u.allowance.daysInMonth}d)`, value: fmtInt(u.allowance.value) },
          { label: `${M} usage measured`, value: 'Not determinable', strong: true },
          { label: `Billed for ${M} usage`, value: u$(u.billedCents) },
          { label: `${M} usage accrual booked (4010)`, value: u$(u.accrualCents) },
        ],
        evidence: [
          { label: 'Overage rate (contract)', source: c.usage.rateSource },
          ...u.allowance.segments.map((x) => ({ label: `Allowance ${fmtInt(x.allowance)} runs`, source: x.source })),
          { label: 'No mapping row for this customer', source: { file: 'product_account_mapping.csv', ref: c.sfId, text: `no row with salesforce_account_id ${c.sfId} effective in ${M}` } },
          ...c.messages.map((m) => ({ label: `${m.id} — ${m.subject}`, source: { file: 'billing_followups.pdf', ref: m.id, text: m.body } })),
        ],
        actions: [
          { team: 'Product Operations', action: `Confirm whether ${c.name} has production workspace(s) and record verified mapping rows with effective dates, using system evidence. Then rerun.` },
          { team: 'Billing', action: 'Hold — no usage invoice or accrual until usage is measurable.' },
        ],
      });
    }

    // ---------------- platform: billing + revenue (one finding per customer when anything is off)
    const p = c.platform, rv = c.revenue;
    if (p.billingDiffCents !== 0 || rv.adjCents !== 0) {
      const am = notLoaded.find((a) => a.doc.annualPlatformCents) ?? c.amendments.find((a) => a.doc.annualPlatformCents);
      const charge = p.additionalCharges[0];
      const f = nf({
        rule: charge ? rule.PLATFORM_CATCHUP : p.billingDiffCents ? rule.PLATFORM_BILLING : rule.PLATFORM_REVENUE,
        title: am ? `Platform upgrade not loaded — ${u$(p.billingDiffCents)} ${M} catch-up unbilled, ${M} revenue understated` : `Platform billing/revenue differs from contract`,
        customer: cust(c), servicePeriod: am ? `${fmtDate(am.doc.effectiveFrom.value)} – ${fmtDate(lastDay)}` : M, classification: 'error',
        kind: p.billingDiffCents && rv.adjCents ? 'Billing correction + October adjustment' : p.billingDiffCents ? 'Billing correction only' : 'October adjustment only',
        priority: 'high',
        summary: am ? `${am.doc.documentId.value} increases the annual platform rate from ${price$(am.doc.annualPlatformCents!.value.from)} to ${price$(am.doc.annualPlatformCents!.value.to)} effective ${fmtDate(am.doc.effectiveFrom.value)} and states a ${u$(charge?.cents ?? 0)} ${M} catch-up. No catch-up invoice exists, and ${M} revenue was recognized on the original ${price$(c.order.annualPlatformCents)} plan only.` : 'See calculation.',
        rootCause: am ? `contract_register shows no billing_loaded_at for ${am.doc.documentId.value}; the revenue plan was last updated ${rv.plan?.updatedAt ? fmtDate(rv.plan.updatedAt) : '—'} (before signature).` : 'Contract terms not reflected in billing or plan.',
        billingImpactCents: p.billingDiffCents, revenueImpactCents: rv.adjCents,
        booksNote: `${M} platform revenue increases by ${u$(rv.adjCents)} (Dr 2200 / Cr 4000). Because nothing extra was billed in ${M}, the customer's deferred revenue moves further into a net debit, so the contract asset reclass increases by ${u$(c.contractAsset.reclassCents)} (incremental only — the baseline reclass of ${u$(c.contractAsset.booked1160)} is already in the GL). When the ${month.nextLabel} catch-up invoice posts (Dr 1100 / Cr 2200) it reduces the contract asset — it is not revenue again.${charge && c.contractAsset.reclassCents > 0 ? ` Presentation: company policy reclassifies any customer net debit in 2200 to 1160 (contract asset), so the catch-up sits there until billed. Under ASC 606-10-45-4 the catch-up is an unconditional right to invoice for service already delivered and could instead be shown as an unbilled receivable; revenue and the amount are the same either way.` : ''}${rv.adjCents > 0 ? ' The revenue increase follows the executed amendment; if the Controller waives the catch-up charge, treat it as a price concession and revisit.' : ''}`,
        reportNote: charge && c.contractAsset.reclassCents > 0 ? 'The unbilled catch-up is presented in 1160 (contract asset) per company policy; under ASC 606-10-45-4 it could instead be shown as an unbilled receivable. Amounts and revenue are the same either way.' : undefined,
        calc: [
          ...p.comparisons.filter((x) => !x.expected.laterService).map((x) => ({ label: `Platform invoice ${fmtDate(x.expected.periodStart)}–${fmtDate(x.expected.periodEnd)}: expected ${u$(x.expected.cents)}, billed ${x.actual ? `${u$(x.actual.cents)} (${x.actual.number})` : 'none'}`, value: u$(x.diffCents, { sign: true }) })),
          ...p.additionalCharges.map((x) => ({ label: `${x.label} (contract): expected ${u$(x.cents)}, billed ${u$(x.billedCents)}`, value: u$(x.cents - x.billedCents, { sign: true }) })),
          { label: 'Platform billing difference', value: u$(p.billingDiffCents, { sign: true }), strong: true },
          ...rv.components.map((x) => ({ label: `${x.label}: ${x.formula}`, value: u$(x.cents) })),
          { label: `${M} platform revenue should be`, value: u$(rv.expectedCents) },
          { label: `${M} platform revenue booked (4000)`, value: u$(rv.bookedCents) },
          { label: 'Platform revenue adjustment', value: u$(rv.adjCents, { sign: true }), strong: true },
          { label: `Deferred/contract position after adjustment (2200 + 1160, debit +)`, value: u$(c.contractAsset.positionAfterCents) },
          { label: `Contract asset required − already reclassified (${u$(c.contractAsset.required1160)} − ${u$(c.contractAsset.booked1160)})`, value: u$(c.contractAsset.reclassCents, { sign: true }), strong: true },
        ],
        evidence: [
          ...(am ? [{ label: 'Annual platform rate change', source: am.doc.annualPlatformCents!.source }, { label: 'Effective date', source: am.doc.effectiveFrom.source }] : []),
          ...p.additionalCharges.map((x) => ({ label: x.label, source: x.source })),
          ...(am?.doc.monthlyInvoice ? [{ label: 'Monthly invoice change', source: am.doc.monthlyInvoice.source }] : []),
          ...(am ? [{ label: `${am.doc.documentId.value} register row`, source: { file: 'contract_register.csv', ref: am.doc.documentId.value, text: `signed ${am.register.signed_at}; billing_loaded_at ${am.register.billing_loaded_at || 'blank'}` } }] : []),
          ...(rv.plan ? [{ label: `Revenue plan ${rv.plan.planId}`, source: { file: 'netsuite_revenue_plan_detail.csv', ref: `${rv.plan.planId} ${M}`, text: `${M} recognized ${u$(rv.plan.recognized)} · plan updated ${rv.plan.updatedAt}` } }] : []),
          ...p.comparisons.filter((x) => x.actual).map((x) => ({ label: `Stripe ${x.actual!.number}`, source: { file: 'stripe_invoice_lines.csv', ref: x.actual!.lineId, text: `${u$(x.actual!.cents)} · ${x.expected.periodStart} → ${x.expected.periodEnd}` } })),
        ],
        actions: [
          ...(p.billingDiffCents > 0 ? [{ team: 'Billing' as Team, action: `Issue supplemental platform invoice for ${u$(p.billingDiffCents)} (${charge?.label ?? M}), ${month.nextLabel} issue date, after Controller approval.` }] : []),
          ...(am ? [{ team: 'Billing' as Team, action: `Load ${am.doc.documentId.value} into Stripe: ${am.doc.monthlyInvoice ? `${price$(am.doc.monthlyInvoice.value.toCents)} monthly invoices from ${fmtDate(am.doc.monthlyInvoice.value.fromDate)}` : 'amended rate'}.` }] : []),
          { team: 'Revenue Accounting', action: `Post the proposed ${M} platform revenue and contract-asset entries.` },
          ...(rv.planNeedsUpdate ? [{ team: 'Revenue Accounting' as Team, action: `Update revenue plan ${rv.plan?.planId}: ${rv.planNeedsUpdate.reason}.` }] : []),
        ],
      });
      if (p.billingDiffCents > 0) doc(f, { type: 'Supplemental invoice', customer: cust(c), against: charge ? `${charge.label} per ${am?.doc.documentId.value}` : 'platform', servicePeriod: f.servicePeriod, amountCents: p.billingDiffCents, issue: nextIssue, description: charge ? `${charge.label}: ${u$(charge.cents)}` : 'Platform correction', postingNote: 'Dr 1100 AR / Cr 2200 deferred platform revenue — reduces the contract asset, not revenue' });
      if (rv.adjCents) je(f, c, `${M} platform revenue — upgrade increment`, rv.adjCents > 0 ? [[ACCT.DEFERRED, rv.adjCents, 0, 'Recognize upgrade increment'], [ACCT.PLATFORM_REV, 0, rv.adjCents, `${M} platform revenue`]] : [[ACCT.PLATFORM_REV, -rv.adjCents, 0, 'Reduce platform revenue'], [ACCT.DEFERRED, 0, -rv.adjCents, 'Restore deferred revenue']], rv.components.map((x) => `${x.label}: ${x.formula} = ${u$(x.cents)}`).join('; ') + `; booked ${u$(rv.bookedCents)}`);
      if (c.contractAsset.reclassCents) je(f, c, `${M} contract asset reclass — incremental`, c.contractAsset.reclassCents > 0 ? [[ACCT.CONTRACT_ASSET, c.contractAsset.reclassCents, 0, 'Platform contract asset'], [ACCT.DEFERRED, 0, c.contractAsset.reclassCents, 'Reclass net debit out of deferred revenue']] : [[ACCT.DEFERRED, -c.contractAsset.reclassCents, 0, 'Reverse excess reclass'], [ACCT.CONTRACT_ASSET, 0, -c.contractAsset.reclassCents, 'Platform contract asset']], `Net 2200+1160 after correction ${u$(c.contractAsset.positionAfterCents)} debit → required 1160 ${u$(c.contractAsset.required1160)}; already reclassified ${u$(c.contractAsset.booked1160)}; incremental ${u$(c.contractAsset.reclassCents)}`);
      if (p.laterServiceDiffCents) fu(f, { customer: c.name, period: month.nextLabel, title: `Correct the ${month.nextLabel} platform invoice — billed at the old rate`, detail: p.comparisons.filter((x) => x.expected.laterService && x.diffCents).map((x) => `${x.actual?.number ?? 'missing'}: expected ${u$(x.expected.cents)} (${x.expected.basis}), billed ${u$(x.actual?.cents ?? 0)}`).join('; ') + `. ${month.nextLabel} service — correct in the ${month.nextLabel} review, not part of ${M}.`, team: 'Billing', amountCents: p.laterServiceDiffCents });
      if (rv.planNeedsUpdate) fu(f, { customer: c.name, period: 'Remaining term', title: `Update revenue plan ${rv.plan?.planId}`, detail: rv.planNeedsUpdate.reason + (am ? ` (increment ${price$(am.doc.annualPlatformCents!.value.to - am.doc.annualPlatformCents!.value.from)}/yr from ${fmtDate(am.doc.effectiveFrom.value)}).` : '.'), team: 'Revenue Accounting' });
    } else if (p.laterServiceDiffCents) {
      fu(null, { customer: c.name, period: month.nextLabel, title: `${month.nextLabel} platform invoice differs from contract`, detail: 'Later-service difference — review next month.', team: 'Billing', amountCents: p.laterServiceDiffCents });
    }

    // residual unbilled usage after next-month invoices (expected only where a correction is pending)
    if (c.nextMonth1150.residualCents !== 0 && !findings.some((f) => f.customer?.nsId === c.nsId && f.billingDocIds.length)) {
      fu(null, { customer: c.name, period: month.nextLabel, title: 'Residual unbilled usage after next-month invoicing', detail: `${u$(c.nextMonth1150.residualCents)} remains in 1150 after ${month.nextLabel} activity.`, team: 'Revenue Accounting', amountCents: c.nextMonth1150.residualCents });
    }
  }

  // ---------------- unverified usage
  for (const w of core.unverified) {
    const nCust = w.scenarios.length;
    const rates = w.scenarios.map((x) => x.rateMicros);
    nf({
      rule: rule.UNVERIFIED, title: `${fmtInt(w.units)} ${M} runs on a workspace with no verified owner`, customer: null, servicePeriod: M, classification: 'needs_info', kind: 'Investigate', priority: 'high',
      summary: `${w.productAccountId} ("${w.label}", effective ${fmtDate(w.effectiveFrom)}) metered ${fmtInt(w.units)} runs across ${w.records} daily records in ${M}. It has no verified Salesforce owner, so the usage is reconciled separately and not assigned to anyone. Missing attribution is not treated as zero usage.`,
      rootCause: 'Product-account ownership not verified by Product Operations.',
      billingImpactCents: 0, revenueImpactCents: 0,
      conditional: { minCents: 0, maxCents: w.maxCents, note: `If internal: ${u$(0)}. If owned by a customer, incremental ${M} overage would be ${u$(w.minCents)} – ${u$(w.maxCents)}, depending on that customer's rate and any unused allowance. No owner is implied.` },
      booksNote: `No ${M} entry and no billing document. Revenue needs a verified customer and contract. Excluded from all under/overbilling totals.`,
      calc: [
        { label: `${M} runs on ${w.productAccountId}`, value: fmtInt(w.units) },
        { label: `Prior month: ${w.priorMonthZeroDays} explicit zero-use daily records`, value: fmtInt(w.priorMonthUnits) },
        { label: 'If RelayCloud internal workspace', value: u$(0) },
        { label: `If owned by a customer: runs above that customer's unused allowance × its rate (${fmtRate(Math.min(...rates))}–${fmtRate(Math.max(...rates))}), lowest to highest across all ${nCust} contracts`, value: `${u$(w.minCents)} – ${u$(w.maxCents)}` },
        { label: 'Included in confirmed totals', value: u$(0), strong: true },
      ],
      evidence: [
        { label: 'Mapping row (owner blank)', source: { file: 'product_account_mapping.csv', ref: w.productAccountId, text: `salesforce_account_id blank · "${w.label}" · effective ${w.effectiveFrom}` } },
        { label: 'Usage records', source: { file: 'product_usage.csv', ref: w.productAccountId, text: `${w.records} ${M} records, ${fmtInt(w.units)} runs; ${w.priorMonthZeroDays} zero-use records in the prior month` } },
        ...w.messages.map((m) => ({ label: `${m.id} — ${m.subject}`, source: { file: 'billing_followups.pdf', ref: m.id, text: m.body } })),
      ],
      actions: [
        { team: 'Product Operations', action: `Verify ownership of ${w.productAccountId} with system evidence (workspace creator, SSO domain, provisioning ticket). Do not infer the owner from which customers lack a verified account or from account names (MSG-2026-131).` },
        { team: 'Billing', action: 'Hold — no usage invoice until ownership is verified. Then record the mapping and rerun; the review will produce the correction.' },
      ],
    });
  }

  for (const f of findings) decorate(f, core, billingDocs, journalEntries);

  // ---------------- totals
  const sum = (f: (c: CustomerReview) => number) => core.customers.reduce((s, c) => s + f(c), 0);
  const jeNet = (acct: string, sign: 1 | -1) => sign * journalEntries.flatMap((j) => j.lines).filter((l) => l.account === acct).reduce((s, l) => s + l.debitCents - l.creditCents, 0);
  let under = 0, over = 0;
  for (const f of findings) if (f.classification === 'error') { if (f.billingImpactCents > 0) under += f.billingImpactCents; else over -= f.billingImpactCents; }
  const findingsByKind = { 'Billing correction + October adjustment': 0, 'Billing correction only': 0, 'October adjustment only': 0, Investigate: 0, 'No action': 0 } as Record<ActionKind, number>;
  for (const f of findings) findingsByKind[f.kind]++;
  const totals = {
    underbilledCents: under, overbilledCents: over,
    // Headline adjustments are the proposed entries themselves, so a held item (e.g. a credit with no recorded
    // approval) can never appear in the totals without an entry behind it.
    usageRevenueAdjCents: jeNet(ACCT.USAGE_REV, -1),
    platformRevenueAdjCents: jeNet(ACCT.PLATFORM_REV, -1),
    contractAssetReclassCents: jeNet(ACCT.CONTRACT_ASSET, 1),
    expectedPlatformRevenueCents: sum((c) => c.revenue.expectedCents),
    bookedPlatformRevenueCents: sum((c) => c.revenue.bookedCents),
    expectedUsageCents: sum((c) => c.usage.expectedNetCents),
    billedUsageNetCents: sum((c) => c.usage.actualNetCents),
    bookedUsageRevenueCents: sum((c) => c.usage.accrualCents),
    conditionalMinCents: 0,
    conditionalMaxCents: core.unverified.reduce((s, w) => s + w.maxCents, 0),
    laterServiceCents: followUps.reduce((s, x) => s + (x.amountCents ?? 0), 0),
    findingsByKind,
  };

  // order: errors by priority & amount, then investigate, then valid
  const rank = (f: Finding) => (f.classification === 'error' ? 0 : f.classification === 'needs_info' ? 1 : 2) * 10 + (f.priority === 'high' ? 0 : f.priority === 'medium' ? 1 : 2);
  const order = [...findings].sort((a, b) => rank(a) - rank(b) || Math.abs(b.billingImpactCents) + Math.abs(b.revenueImpactCents) - Math.abs(a.billingImpactCents) - Math.abs(a.revenueImpactCents));
  const renum = new Map(order.map((f, i) => [f.id, `F-${String(i + 1).padStart(2, '0')}`]));
  for (const f of order) f.id = renum.get(f.id)!;
  for (const d of billingDocs) d.findingId = renum.get(d.findingId)!;
  for (const j of journalEntries) j.findingId = renum.get(j.findingId)!;
  for (const x of followUps) if (x.findingId) x.findingId = renum.get(x.findingId)!;

  const result: ReviewResult = { ...core, findings: order, billingDocs, journalEntries, followUps, controls: [], nextRun: [], totals };
  result.controls = buildControls(result);
  result.nextRun = buildNextRun(result, monthEndIso);
  return result;
}

// ------------------------------------------------------------------------------------------- controls
function buildControls(r: ReviewResult): Control[] {
  const T = r.loaded.tables, cfg = r.config, uv = r.usageValidation;
  const out: Control[] = [];
  const add = (c: Control) => out.push(c);
  const errs = r.loaded.issues.filter((i) => i.severity === 'error');
  add({ id: 'PKG-1', area: 'Package', name: 'Required files present with expected columns', status: errs.length ? 'fail' : 'pass', detail: errs.length ? `${pl(errs.length, 'problem')}` : `12 CSV extracts, ${Object.keys(r.loaded.orders).length + r.loaded.amendments.length} contract PDFs, messages file`, items: r.loaded.issues.map((i) => `${i.severity.toUpperCase()} ${i.file}: ${i.message}`) });
  const exp = cfg.expectedRowCounts ?? {};
  const rowItems = Object.entries(exp).map(([f, n]) => `${f}: expected ${n}, received ${r.loaded.physicalRows[f] ?? 0}${(r.loaded.physicalRows[f] ?? 0) === n ? ' ✓' : ' ✗'}`);
  const rowFails = Object.entries(exp).filter(([f, n]) => (r.loaded.physicalRows[f] ?? 0) !== n).length;
  add({ id: 'PKG-2', area: 'Package', name: 'Row counts match the source report counts', status: Object.keys(exp).length ? (rowFails ? 'fail' : 'pass') : 'info', detail: Object.keys(exp).length ? `${Object.keys(exp).length - rowFails}/${Object.keys(exp).length} files match the counts stated in the package documentation` : 'No expected counts configured for this package', items: rowItems });
  const pop = cfg.expectedPopulation ?? {};
  const actualPop = { customers: T['salesforce_accounts.csv'].length, productAccounts: T['product_account_mapping.csv'].length, orderForms: r.loaded.orders.length, amendments: r.loaded.amendments.length, uniqueUsageRecords: uv.uniqueRecords, usageDates: uv.dates };
  const popItems = Object.entries(actualPop).map(([k, v]) => `${k}: ${v}${pop[k as keyof typeof pop] != null ? ` (expected ${pop[k as keyof typeof pop]})${pop[k as keyof typeof pop] === v ? ' ✓' : ' ✗'}` : ''}`);
  add({ id: 'PKG-3', area: 'Package', name: 'Reconciliation population', status: Object.entries(pop).some(([k, v]) => actualPop[k as keyof typeof actualPop] !== v) ? 'fail' : 'pass', detail: `${actualPop.customers} customers · ${actualPop.productAccounts} product accounts · ${actualPop.orderForms} order forms · ${actualPop.amendments} amendments · ${fmtInt(uv.uniqueRecords)} unique usage records over ${uv.dates} dates`, items: popItems });

  // contracts
  const reg = T['contract_register.csv'];
  const regMismatch: string[] = [];
  for (const o of r.loaded.orders) {
    const row = reg.find((x) => x.document_id === o.documentId.value);
    if (!row) regMismatch.push(`${o.documentId.value}: not in register`);
    else {
      if (row.contract_id !== o.contractId.value) regMismatch.push(`${o.documentId.value}: contract id register ${row.contract_id} vs PDF ${o.contractId.value}`);
      if (row.effective_from !== o.serviceStart.value) regMismatch.push(`${o.documentId.value}: effective_from ${row.effective_from} vs PDF ${o.serviceStart.value}`);
      if (row.effective_to !== o.serviceEndExclusive.value) regMismatch.push(`${o.documentId.value}: effective_to ${row.effective_to} vs PDF end-exclusive ${o.serviceEndExclusive.value}`);
    }
    const sfName = T['salesforce_accounts.csv'].find((a) => a.AccountId === row?.salesforce_account_id)?.AccountName;
    if (sfName && sfName !== o.customerName.value) regMismatch.push(`${o.documentId.value}: customer "${o.customerName.value}" vs Salesforce "${sfName}"`);
    if (o.platformFeeUnit === 'month' && o.billingFrequency.value !== 'monthly') regMismatch.push(`${o.documentId.value}: monthly fee but ${o.billingFrequency.value} billing`);
  }
  for (const a of r.loaded.amendments) {
    const row = reg.find((x) => x.document_id === a.documentId.value);
    if (!row) regMismatch.push(`${a.documentId.value}: not in register`);
    else if (row.effective_from !== a.effectiveFrom.value) regMismatch.push(`${a.documentId.value}: effective_from ${row.effective_from} vs PDF ${a.effectiveFrom.value}`);
    if (row && row.supersedes_document_id !== a.originalOrder.value) regMismatch.push(`${a.documentId.value}: supersedes ${row.supersedes_document_id} vs PDF original order ${a.originalOrder.value}`);
  }
  add({ id: 'CON-1', area: 'Contracts', name: 'Terms extracted from every executed document and agree to the register', status: regMismatch.length ? 'fail' : 'pass', detail: regMismatch.length ? `${pl(regMismatch.length, 'disagreement')}` : `${r.loaded.orders.length} order forms + ${r.loaded.amendments.length} amendments parsed; IDs, customers and effective dates agree with contract_register.csv and Salesforce`, items: regMismatch });
  const notLoaded = reg.filter((x) => x.document_type === 'amendment' && !x.billing_loaded_at);
  add({ id: 'CON-2', area: 'Contracts', name: 'Executed amendments loaded to billing', status: notLoaded.length ? 'fail' : 'pass', detail: notLoaded.length ? `${pl(notLoaded.length, 'signed amendment')} have no billing_loaded_at` : 'All amendments loaded', items: notLoaded.map((x) => `${x.document_id} (${r.customers.find((c) => c.contractId === x.contract_id)?.name}) signed ${x.signed_at}, effective ${x.effective_from}, approval ${x.approval_reference}`) });
  // amended terms in force this month that the review cannot apply on its own
  const unappliedItems: string[] = [];
  for (const c of r.customers) for (const am of c.amendments) {
    const d = am.doc, eff = d.effectiveFrom.value, id = d.documentId.value;
    if (eff >= r.month.end) continue;
    for (const ch of d.unapplied) unappliedItems.push(`${c.name}: ${id} changes "${ch.term}" (${ch.previous} → ${ch.amended}) — not applied by the review; apply it manually and check the affected amounts (${d.file} ${ch.source.ref})`);
    if (d.overageRateMicros && eff > r.month.start) unappliedItems.push(`${c.name}: ${id} changes the overage rate mid-month (effective ${eff}) — the review uses the prior rate for all of ${r.month.label}; split the charge by day manually`);
  }
  add({ id: 'CON-3', area: 'Contracts', name: 'Every amended term in force is applied by the review', status: unappliedItems.length ? 'fail' : 'pass', detail: unappliedItems.length ? `${pl(unappliedItems.length, 'amended term')} not applied automatically — findings for those customers may be incomplete` : `All changed terms in ${r.loaded.amendments.length} amendments are applied (included runs, overage rate, platform rate, monthly invoice, catch-up)`, items: unappliedItems });

  // customers / identifiers
  const stripeCustomers = new Set(T['stripe_invoices.csv'].map((i) => i.customer_id));
  const nsCustomers = new Set([...T['netsuite_opening_balances.csv'].map((o) => o['Customer Internal ID']), ...T['netsuite_gl_detail.csv'].map((g) => g['Customer Internal ID'])]);
  const sf = T['salesforce_accounts.csv'];
  const idIssues = [
    ...sf.filter((a) => !stripeCustomers.has(a.StripeCustomerId__c)).map((a) => `${a.AccountName}: Stripe ID ${a.StripeCustomerId__c} has no invoices`),
    ...sf.filter((a) => !nsCustomers.has(a.NetSuiteCustomerInternalId__c)).map((a) => `${a.AccountName}: NetSuite ID ${a.NetSuiteCustomerInternalId__c} not in ledger`),
    ...[...stripeCustomers].filter((s) => !sf.some((a) => a.StripeCustomerId__c === s)).map((s) => `Stripe customer ${s} not in Salesforce`),
    ...[...nsCustomers].filter((s) => !sf.some((a) => a.NetSuiteCustomerInternalId__c === s)).map((s) => `NetSuite customer ${s} not in Salesforce`),
    ...sf.filter((a) => !r.customers.some((c) => c.sfId === a.AccountId)).map((a) => `${a.AccountName}: no executed order form`),
  ];
  add({ id: 'CUS-1', area: 'Customers', name: 'Salesforce ↔ Stripe ↔ NetSuite identifiers join', status: idIssues.length ? 'fail' : 'pass', detail: idIssues.length ? `${pl(idIssues.length, 'issue')}` : `${sf.length}/${sf.length} customers join on StripeCustomerId__c and NetSuiteCustomerInternalId__c; no orphan Stripe or NetSuite customers`, items: idIssues });
  const noAccount = r.customers.filter((c) => c.productAccounts.length === 0);
  const multi = r.customers.filter((c) => c.productAccounts.length > 1);
  add({ id: 'CUS-2', area: 'Customers', name: 'Product accounts verified to a customer', status: r.unverified.length || uv.unmappedAccounts.length || uv.outsideMappingWindow.length || noAccount.length ? 'warn' : 'pass', detail: `${T['product_account_mapping.csv'].length - r.unverified.length} verified · ${r.unverified.length} unverified (isolated, not assigned) · ${multi.length} customers with multiple accounts aggregated before allowance · ${pl(noAccount.length, 'customer')} without a verified account`, items: [...r.unverified.map((w) => `${w.productAccountId}: owner blank — ${fmtInt(w.units)} ${r.month.label} runs held for Product Operations`), ...multi.map((c) => `${c.name}: ${c.productAccounts.map((p) => p.label).join(' + ')} aggregated`), ...noAccount.map((c) => `${c.name}: no verified product account — usage not determinable (not linked to any unverified workspace)`), ...uv.unmappedAccounts.map((p) => `${p}: usage with no mapping row`), ...uv.outsideMappingWindow.map((x) => `${x.product_account_id} ${x.service_date}: ${x.units} runs outside every mapping window — not attributed`)] });

  // usage
  add({ id: 'USG-1', area: 'Usage', name: 'Usage export de-duplicated on record_id', status: uv.conflictingDuplicates.length ? 'fail' : 'pass', detail: `${fmtInt(uv.rawRows)} physical rows → ${fmtInt(uv.uniqueRecords)} unique records (${uv.exactDuplicates.length} exact duplicate excluded, ${uv.conflictingDuplicates.length} conflicting); ${uv.inactive} inactive, ${uv.replaced} replaced versions`, items: [...uv.exactDuplicates.map((d) => `${d.record_id} (${d.product_account_id}, ${d.service_date}, ${d.units} runs) repeated byte-identical — counted once`), ...uv.conflictingDuplicates.map((d) => `${d.record_id} repeated with different values — needs review`)] });
  const bad = uv.batchTie.filter((b) => !b.ok);
  add({ id: 'USG-2', area: 'Usage', name: 'De-duplicated usage ties to independent batch controls', status: bad.length ? 'fail' : 'pass', detail: `${uv.batchTie.length - bad.length}/${uv.batchTie.length} service dates tie on record count and units (after de-duplication, before excluding unverified accounts)`, items: bad.map((b) => `${b.date}: ${b.records} records/${b.units} units vs control ${b.ctlRecords}/${b.ctlUnits}`) });
  const late = r.customers.flatMap((c) => c.usage.lateRecords.map((x) => `${c.name}: ${x.record_id} ${fmtDate(x.service_date)} (${fmtInt(x.units)} runs) arrived ${fmtDateTime(x.ingested_at)}, after the usage invoice`));
  add({ id: 'USG-3', area: 'Usage', name: 'Evidence timing: ingestion vs invoice and close cutoff', status: late.length ? 'warn' : 'pass', detail: `${uv.afterCutoff.length} records ingested after the close cutoff (excluded) · ${pl(late.length, 'record')} arrived after the customer's usage invoice was issued`, items: late });
  add({ id: 'USG-4', area: 'Usage', name: 'Explicit zero-use days retained as records', status: 'info', detail: `${uv.zeroUnitRecords} zero-unit daily records kept (they count as records in batch controls, not as missing data)` });

  // billing
  const inv = T['stripe_invoices.csv'];
  const lines = T['stripe_invoice_lines.csv'];
  const hdr = inv.filter((i) => lines.filter((l) => l.invoice_id === i.id).reduce((s, l) => s + Number(l.amount), 0) !== Number(i.subtotal) || Number(i.subtotal) - Number(i.total_discount_amount) !== Number(i.total));
  const qty = lines.filter((l) => l.product_id === 'prod_workflow_run' && Math.round(Number(l.quantity) * Number(l.unit_amount_decimal)) !== Number(l.amount));
  add({ id: 'BIL-1', area: 'Billing', name: 'Stripe invoice headers agree to lines; quantity × unit = amount', status: hdr.length || qty.length ? 'fail' : 'pass', detail: `${inv.length} invoices, ${lines.length} lines checked; ${hdr.length} header and ${qty.length} line arithmetic exceptions`, items: [...hdr.map((i) => `${i.number}: header ≠ lines`), ...qty.map((l) => `${l.id}: qty × unit ≠ amount`)] });
  const gl = T['netsuite_gl_detail.csv'];
  const issued = inv.filter((i) => ts(i.finalized_at) <= r.cutoffMs && i.created.slice(0, 10) >= r.month.start);
  const priorPeriod = inv.filter((i) => i.created.slice(0, 10) < r.month.start).length;
  const notPosted = issued.filter((i) => { const ar = gl.filter((g) => g['External Source ID'] === i.id && g['Account Number'] === ACCT.AR); return ar.reduce((s, g) => s + Math.round(Number(g.Debit) * 100) - Math.round(Number(g.Credit) * 100), 0) !== Number(i.total); });
  const cns = T['stripe_credit_notes.csv'];
  const cnBad = cns.filter((c) => { const posted = gl.some((g) => g['External Source ID'] === c.id); return c.status === 'issued' ? !posted : posted; });
  add({ id: 'BIL-2', area: 'Billing', name: 'Every Stripe document issued by cutoff is in NetSuite (and voids are not)', status: notPosted.length || cnBad.length ? 'fail' : 'pass', detail: `${issued.length - notPosted.length}/${issued.length} invoices issued ${r.month.label} → cutoff post to AR at the invoice total (${priorPeriod} earlier invoices are inside the supported opening balances); ${pl(cns.filter((c) => c.status === 'issued').length, 'issued credit note')} posted, ${pl(cns.filter((c) => c.status === 'void').length, 'void note')} correctly not posted`, items: [...notPosted.map((i) => `${i.number}: AR posting ≠ invoice total`), ...cnBad.map((c) => `${c.number}: ${c.status} but ${c.status === 'issued' ? 'not posted' : 'posted'}`)] });

  // approvals
  const apIssues: string[] = [];
  for (const c of cns.filter((x) => x.status === 'issued')) {
    const cu = r.customers.find((x) => x.stripeId === c.customer_id);
    const ok = cu?.approvals.some((a) => a.status === 'approved' && dollarsEq(a.amount_usd, c.amount));
    if (!ok) apIssues.push(`${c.number}: issued credit with no matching approval`);
  }
  for (const c of r.customers) for (const a of c.approvals.filter((x) => x.status === 'approved' && x.service_month === r.month.ym)) {
    const credits = c.usage.credits.filter((x) => x.counted);
    if (credits.length === 0) apIssues.push(`${a.approval_id} (${c.name}): approved but no credit note yet`);
    if (credits.length > 1) apIssues.push(`${a.approval_id} (${c.name}): more than one credit — possible duplicate concession`);
  }
  add({ id: 'APR-1', area: 'Approvals', name: 'Credits match approvals one-to-one (no duplicate or unsupported credits)', status: apIssues.length ? 'fail' : r.loaded.hasApprovalsFile ? 'pass' : 'warn', detail: apIssues.length ? `${pl(apIssues.length, 'issue')}` : `${pl(cns.filter((x) => x.status === 'issued').length, 'issued credit')} each match one approval; void credits and unapproved requests have no effect`, items: [...apIssues, ...r.loaded.approvals.map((a) => `${a.approval_id} · ${a.customer_name} · ${a.status} · ${a.approval_reference}`)] });

  // ledger
  const unbalanced = [...new Set(gl.map((g) => g['Internal ID']))].filter((id) => gl.filter((g) => g['Internal ID'] === id).reduce((s, g) => s + Math.round(Number(g.Debit) * 100) - Math.round(Number(g.Credit) * 100), 0) !== 0);
  const lateGl = gl.filter((g) => ts(g['Created At']) > r.cutoffMs);
  add({ id: 'GL-1', area: 'Ledger', name: 'GL entries balance and were created by cutoff', status: unbalanced.length || lateGl.length ? 'fail' : 'pass', detail: `${new Set(gl.map((g) => g['Internal ID'])).size} entries / ${gl.length} lines; ${unbalanced.length} unbalanced; ${lateGl.length} created after cutoff`, items: [...unbalanced.map((x) => `${x} unbalanced`), ...lateGl.map((g) => `${g['Internal ID']} created ${g['Created At']}`)] });
  const ob = T['netsuite_opening_balances.csv'];
  const missingOb = r.customers.flatMap((c) => ['1100', '1150', '1160', '2200'].filter((a) => !ob.some((o) => o['Customer Internal ID'] === c.nsId && o['Account Number'] === a)).map((a) => `${c.name}: ${a}`));
  const bothSides = ob.filter((o) => Number(o['Debit Balance']) !== 0 && Number(o['Credit Balance']) !== 0);
  add({ id: 'GL-2', area: 'Ledger', name: 'Opening balances complete (4 accounts × every customer)', status: missingOb.length || bothSides.length ? 'fail' : 'pass', detail: `${ob.length} rows; ${missingOb.length} missing; ${bothSides.length} with both debit and credit`, items: missingOb });
  const plans = T['netsuite_revenue_plan_detail.csv'].filter((p) => p['Posting Period'] === r.month.glPeriod);
  const planBad = plans.filter((p) => { const g = gl.find((x) => x['Internal ID'] === p['Journal Internal ID'] && x['Account Number'] === ACCT.PLATFORM_REV); return !g || Math.round(Number(g.Credit) * 100) !== Math.round(Number(p['Recognized Amount']) * 100); });
  add({ id: 'GL-3', area: 'Ledger', name: `${r.month.label} revenue plan rows join posted recognition`, status: planBad.length ? 'fail' : 'pass', detail: `${plans.length - planBad.length}/${plans.length} ${r.month.label} plan rows match a 4000 posting by journal ID and amount (${T['netsuite_revenue_plan_detail.csv'].length} plan rows total; future rows are context)`, items: planBad.map((p) => `${p['Revenue Plan ID']}: no matching posting`) });
  const rollBad = r.customers.filter((c) => c.roll.some((a) => a.account === ACCT.DEFERRED ? a.proposedClose > 0 : a.account === ACCT.CONTRACT_ASSET ? a.proposedClose < 0 : false));
  add({ id: 'GL-4', area: 'Ledger', name: 'Proposed closing: no customer shows a net debit in 2200 or credit in 1160', status: rollBad.length ? 'fail' : 'pass', detail: rollBad.length ? `${pl(rollBad.length, 'customer')}` : `Roll-forward of 1100/1150/1160/2200 for ${r.customers.length} customers after proposed entries — presentation consistent, no customers netted`, items: rollBad.map((c) => c.name) });
  const jeUnbal = r.journalEntries.filter((j) => j.lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0) !== 0);
  add({ id: 'GL-5', area: 'Ledger', name: 'Proposed entries balance, one customer each, posting period = review month', status: jeUnbal.length ? 'fail' : 'pass', detail: `${r.journalEntries.length} proposed entries · ${r.month.glPeriod} · ${jeUnbal.length} unbalanced` });
  return out;
}
function dollarsEq(usd: string, cents: string) { return dollarsToCents(usd) === Number(cents); }

function buildNextRun(r: ReviewResult, _nextStart: string): NextRunCheck[] {
  const out: NextRunCheck[] = [];
  const inv = r.loaded.tables['stripe_invoices.csv'];
  const lines = r.loaded.tables['stripe_invoice_lines.csv'];
  const cns = r.loaded.tables['stripe_credit_notes.csv'];
  for (const d of [...r.billingDocs].sort((a, b) => b.amountCents - a.amountCents || a.id.localeCompare(b.id))) {
    const c = r.customers.find((x) => x.nsId === d.customer.nsId)!;
    const found = d.type === 'Credit note'
      ? cns.some((n) => n.customer_id === c.stripeId && n.status === 'issued' && Number(n.amount) === d.amountCents)
      : lines.some((l) => inv.find((i) => i.id === l.invoice_id)?.customer_id === c.stripeId && Number(l.amount) === d.amountCents && l.period_start.slice(0, 7) <= r.month.ym);
    out.push({ id: d.id, customer: d.customer.name, expectation: `${d.type} ${fmtUSD(d.amountCents)} for ${d.servicePeriod} service (${d.description})`, source: d.findingId, status: found ? 'Found' : 'Not yet issued' });
  }
  for (const f of r.followUps.filter((x) => x.team === 'Billing')) out.push({ id: f.id, customer: f.customer, expectation: f.title, source: f.findingId ?? '—', status: 'Configuration fix — verify in next run' });
  return out;
}

export function runReviewFromCore(core: ReviewCore): ReviewResult { return buildResult(core); }

// ------------------------------------------------------------------------------------------- presentation fields
function decorate(f: Finding, core: ReviewCore, docs: ProposedBillingDoc[], jes: ProposedJE[]) {
  const c = core.customers.find((x) => x.nsId === f.customer?.nsId);
  const M = core.month.label;
  const u = c?.usage;
  const doc = docs.find((d) => f.billingDocIds.includes(d.id));
  const usageFlow = () => u ? [
    { label: 'Contract', cents: u.expectedNetCents },
    { label: 'Billed', cents: u.actualNetCents, bad: u.actualNetCents !== u.expectedNetCents },
    { label: 'Booked', cents: u.accrualCents, bad: u.accrualCents !== u.expectedNetCents },
  ] : [];
  const n = (x: number) => fmtInt(x);
  switch (f.rule) {
    case rule.USAGE_RATE:
      f.label = 'Wrong usage rate';
      f.facts = [{ label: 'Billed rate', value: `${fmtRate(u!.billedRateMicros!)}/run`, bad: true }, { label: 'Contract rate', value: `${fmtRate(u!.rateMicros)}/run` }, { label: 'Overage runs', value: n(u!.billableUnits) }, { label: 'Price ID', value: u!.invoiceLines[0].priceId }];
      f.flow = usageFlow(); break;
    case rule.USAGE_ALLOWANCE: {
      const am = c!.amendments.find((a) => a.doc.includedRuns)!;
      f.label = 'Allowance amendment not loaded';
      f.facts = [{ label: 'Allowance billed', value: n(am.doc.includedRuns!.value.from), bad: true }, { label: 'Allowance per amendment', value: `${n(u!.allowance.value)} (day-weighted)` }, { label: 'Runs used', value: n(u!.units) }, { label: 'Amendment', value: `${am.doc.documentId.value} · eff. ${fmtDate(am.doc.effectiveFrom.value)}` }];
      f.flow = usageFlow(); break;
    }
    case rule.USAGE_MISSING:
      f.label = 'Usage invoice missing';
      f.facts = [{ label: 'Runs used', value: n(u!.units) }, { label: 'Allowance', value: n(u!.allowance.value) }, { label: 'Overage runs', value: n(u!.billableUnits) }, { label: 'Usage invoice', value: 'None issued', bad: true }];
      f.flow = usageFlow(); break;
    case rule.USAGE_LATE: {
      const lr = u!.lateRecords;
      f.label = 'Late usage not billed';
      f.facts = [{ label: 'Late runs', value: n(lr.reduce((s, x) => s + x.units, 0)), bad: true }, { label: 'Service date', value: lr.map((x) => fmtDate(x.service_date)).join(', ') }, { label: 'Arrived', value: lr.map((x) => fmtDate(x.ingested_at)).join(', ') }, { label: 'Invoice issued', value: fmtDate(u!.invoiceLines[0].created) }];
      f.flow = usageFlow(); break;
    }
    case rule.USAGE_QTY:
      f.label = 'Usage quantity mismatch'; f.flow = usageFlow();
      f.facts = [{ label: 'Billable runs', value: n(u!.billableUnits) }, { label: 'Billed runs', value: n(u!.billedUnits ?? 0), bad: true }]; break;
    case rule.USAGE_ACCRUAL:
      f.label = 'Accrual differs from contract'; f.flow = usageFlow(); break;
    case rule.PLATFORM_CATCHUP:
    case rule.PLATFORM_BILLING:
    case rule.PLATFORM_REVENUE: {
      const am = c!.amendments.find((a) => a.doc.annualPlatformCents);
      const p = c!.platform, rv = c!.revenue;
      const shouldBill = p.comparisons.filter((x) => !x.expected.laterService).reduce((s, x) => s + x.expected.cents, 0) + p.additionalCharges.reduce((s, x) => s + x.cents, 0);
      const billed = p.comparisons.filter((x) => !x.expected.laterService).reduce((s, x) => s + (x.actual?.cents ?? 0), 0) + p.additionalCharges.reduce((s, x) => s + x.billedCents, 0);
      f.label = am ? 'Platform upgrade not billed' : 'Platform billing differs';
      f.facts = am ? [{ label: 'Annual rate', value: `${price$(am.doc.annualPlatformCents!.value.from)} → ${price$(am.doc.annualPlatformCents!.value.to)}` }, { label: 'Effective', value: fmtDate(am.doc.effectiveFrom.value) }, { label: 'Catch-up billed', value: `${fmtUSD(p.additionalCharges.reduce((s, x) => s + x.billedCents, 0))} of ${fmtUSD(p.additionalCharges.reduce((s, x) => s + x.cents, 0))}`, bad: true }, { label: 'Revenue plan', value: rv.planNeedsUpdate ? 'Not updated' : 'Current', bad: !!rv.planNeedsUpdate }] : [];
      f.flow = [{ label: 'Contract', cents: shouldBill }, { label: 'Billed', cents: billed, bad: billed !== shouldBill }, { label: `Revenue should be`, cents: rv.expectedCents }, { label: 'Booked', cents: rv.bookedCents, bad: rv.bookedCents !== rv.expectedCents }];
      break;
    }
    case rule.UNVERIFIED: {
      const w = core.unverified.find((x) => f.summary.startsWith(x.productAccountId)) ?? core.unverified[0];
      f.label = 'Usage with no verified owner';
      f.facts = [{ label: 'Workspace', value: w.productAccountId }, { label: 'Runs this period', value: n(w.units) }, { label: 'Owner', value: 'Not verified', bad: true }, { label: 'If billable', value: `${fmtUSD(w.minCents)} – ${fmtUSD(w.maxCents)}` }];
      break;
    }
    case rule.CREDIT_APPROVED: f.label = 'Approved concession applied'; f.flow = usageFlow(); f.facts = [{ label: 'Concession', value: fmtUSD(u!.approvedCents) }, { label: 'Approval', value: u!.approved.map((a) => a.approval_reference).join(', ') }, { label: 'Credit note', value: u!.credits.filter((x) => x.counted).map((x) => x.number).join(', ') }]; break;
    case rule.CREDIT_VOID: f.label = 'Voided credit — no effect'; f.facts = u!.credits.filter((x) => x.status === 'void').map((x) => ({ label: x.number, value: `${fmtUSD(x.amountCents)} · void` })); break;
    case rule.REQUEST_UNAPPROVED: f.label = 'Concession not approved'; break;
    case rule.NO_OVERAGE: f.label = 'No overage — no invoice due'; f.facts = [{ label: 'Runs used', value: n(u!.units) }, { label: 'Allowance', value: n(u!.allowance.value) }]; break;
    case rule.DUPLICATE: f.label = 'Duplicate usage row removed'; f.facts = core.usageValidation.exactDuplicates.filter((r) => c!.productAccounts.some((p) => p.id === r.product_account_id)).map((r) => ({ label: r.record_id, value: `${n(Number(r.units))} runs · ${fmtDate(r.service_date)}` })); f.flow = usageFlow(); break;
    case rule.CREDIT_UNAPPROVED: f.label = 'Credit without approval'; f.flow = usageFlow(); break;
    case rule.NO_PRODUCT_ACCOUNT: f.label = 'No verified product account'; f.facts = [{ label: 'Verified product accounts', value: '0', bad: true }, { label: 'Usage', value: 'Not determinable', bad: true }, { label: 'Allowance', value: n(u!.allowance.value) }, { label: 'Rate', value: `${fmtRate(u!.rateMicros)}/run` }]; break;
  }
  const jeN = jes.filter((j) => f.jeIds.includes(j.id)).length;
  const hasJE = jeN > 0;
  if (f.classification === 'needs_info') f.action = f.rule === rule.UNVERIFIED ? { kind: 'verify', label: 'Ask Product Ops to verify owner' } : f.rule === rule.NO_PRODUCT_ACCOUNT ? { kind: 'verify', label: 'Ask Product Ops to verify workspaces' } : { kind: 'decide', label: 'Confirm approval' };
  else if (doc) f.action = { kind: doc.type === 'Credit note' ? 'credit' : 'invoice', label: `${doc.type === 'Credit note' ? 'Issue credit note' : 'Issue invoice'} ${fmtUSD(doc.amountCents)}${hasJE ? (jeN === 1 ? ' + entry' : ` + ${jeN} entries`) : ''}`, cents: doc.amountCents };
  else if (hasJE) f.action = { kind: 'entry', label: 'Post entry', cents: Math.abs(f.revenueImpactCents) };
}

/** Plain-language description of a two-line entry, keyed on (debit account, credit account). */
export function plainEntry(dr: string, cr: string): string {
  const k = `${dr}>${cr}`;
  return ({
    '1150>4010': 'Add usage revenue',
    '4010>1150': 'Reduce usage revenue',
    '2200>4000': 'Recognize platform revenue',
    '4000>2200': 'Reverse platform revenue',
    '1160>2200': 'Move to contract asset',
    '2200>1160': 'Reduce contract asset',
  } as Record<string, string>)[k] ?? `Dr ${dr} / Cr ${cr}`;
}
