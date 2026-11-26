import { buildResult, type ReviewResult } from './findings';
import { runCore } from './review';
import type { PackageInput } from './types';

export function runReview(pkg: PackageInput): ReviewResult {
  return buildResult(runCore(pkg));
}

export interface IndependentExpected {
  period: string;
  usage_controls: { raw_rows: number; unique_records: number; duplicates_excluded: number; batch_mismatches: number };
  customers: Record<string, {
    name: string;
    usage: Record<string, number>;
    platform: { invoices: { period_start: string; period_end: string; expected_cents: number; actual_cents: number }[]; additional_charges_cents: number; billing_diff_cents: number; revenue_expected_cents: number; revenue_booked_cents: number; revenue_adj_cents: number; contract_asset_reclass_cents: number };
  }>;
  unverified: Record<string, { units: number; scenario_min_cents: number; scenario_max_cents: number }>;
  totals: Record<string, number>;
  journal_entries: { customer: string; lines: { account: string; debit_cents: number; credit_cents: number }[] }[];
}

export interface Comparison { checked: number; mismatches: string[] }

/** Compares the engine to the independent (Python) recalculation, value by value. */
export function compareToIndependent(r: ReviewResult, e: IndependentExpected): Comparison {
  const mism: string[] = [];
  let checked = 0;
  const eq = (label: string, a: number, b: number) => { checked++; if (a !== b) mism.push(`${label}: engine ${a} vs independent ${b}`); };
  if (e.period !== r.month.ym) return { checked: 0, mismatches: [`independent check is for ${e.period}, review is ${r.month.ym}`] };
  eq('usage raw rows', r.usageValidation.rawRows, e.usage_controls.raw_rows);
  eq('usage unique records', r.usageValidation.uniqueRecords, e.usage_controls.unique_records);
  eq('usage duplicates', r.usageValidation.exactDuplicates.length, e.usage_controls.duplicates_excluded);
  eq('batch mismatches', r.usageValidation.batchTie.filter((b) => !b.ok).length, e.usage_controls.batch_mismatches);
  for (const [ns, x] of Object.entries(e.customers)) {
    const c = r.customers.find((y) => y.nsId === ns);
    if (!c) { mism.push(`${x.name}: missing from engine`); continue; }
    const u = c.usage;
    const map: [string, number][] = [['units', u.units], ['allowance', u.allowance.value], ['billable_units', u.billableUnits], ['expected_cents', u.expectedCents], ['approved_adjustment_cents', u.approvedCents], ['expected_net_cents', u.expectedNetCents], ['billed_cents', u.billedCents], ['credited_cents', u.creditedCents], ['actual_net_cents', u.actualNetCents], ['accrual_booked_cents', u.accrualCents], ['billing_diff_cents', u.billingDiffCents], ['revenue_adj_cents', u.accrualDiffCents]];
    for (const [k, v] of map) eq(`${x.name} usage.${k}`, v, x.usage[k]);
    const p = c.platform;
    const reviewInv = p.comparisons.filter((q) => !q.expected.laterService);
    eq(`${x.name} platform invoice count`, reviewInv.length, x.platform.invoices.length);
    for (const ei of x.platform.invoices) {
      const q = reviewInv.find((y) => y.expected.periodStart === ei.period_start && y.expected.periodEnd === ei.period_end);
      if (!q) { mism.push(`${x.name}: expected invoice ${ei.period_start} not found in engine`); continue; }
      eq(`${x.name} invoice ${ei.period_start} expected`, q.expected.cents, ei.expected_cents);
      eq(`${x.name} invoice ${ei.period_start} actual`, q.actual?.cents ?? 0, ei.actual_cents);
    }
    eq(`${x.name} platform.additional`, p.additionalCharges.reduce((s, a) => s + a.cents, 0), x.platform.additional_charges_cents);
    eq(`${x.name} platform.billing_diff`, p.billingDiffCents, x.platform.billing_diff_cents);
    eq(`${x.name} revenue.expected`, c.revenue.expectedCents, x.platform.revenue_expected_cents);
    eq(`${x.name} revenue.booked`, c.revenue.bookedCents, x.platform.revenue_booked_cents);
    eq(`${x.name} revenue.adj`, c.revenue.adjCents, x.platform.revenue_adj_cents);
    eq(`${x.name} contract asset reclass`, c.contractAsset.reclassCents, x.platform.contract_asset_reclass_cents);
  }
  for (const [pa, w] of Object.entries(e.unverified)) {
    const x = r.unverified.find((y) => y.productAccountId === pa);
    if (!x) { mism.push(`${pa}: missing`); continue; }
    eq(`${pa} units`, x.units, w.units); eq(`${pa} min`, x.minCents, w.scenario_min_cents); eq(`${pa} max`, x.maxCents, w.scenario_max_cents);
  }
  const t = r.totals;
  eq('total underbilled', t.underbilledCents, e.totals.underbilled_cents);
  eq('total overbilled', t.overbilledCents, e.totals.overbilled_cents);
  eq('total usage revenue adj', t.usageRevenueAdjCents, e.totals.usage_revenue_adj_cents);
  eq('total platform revenue adj', t.platformRevenueAdjCents, e.totals.platform_revenue_adj_cents);
  eq('total contract asset reclass', t.contractAssetReclassCents, e.totals.contract_asset_reclass_cents);
  // journal entries: compare net movement by customer + account
  const net = (lines: { account: string; d: number; c: number }[]) => { const m = new Map<string, number>(); for (const l of lines) m.set(l.account, (m.get(l.account) ?? 0) + l.d - l.c); return m; };
  const custs = new Set([...e.journal_entries.map((j) => j.customer), ...r.journalEntries.map((j) => j.customer.nsId)]);
  for (const ns of custs) {
    const a = net(r.journalEntries.filter((j) => j.customer.nsId === ns).flatMap((j) => j.lines.map((l) => ({ account: l.account, d: l.debitCents, c: l.creditCents }))));
    const b = net(e.journal_entries.filter((j) => j.customer === ns).flatMap((j) => j.lines.map((l) => ({ account: l.account, d: l.debit_cents, c: l.credit_cents }))));
    for (const acct of new Set([...a.keys(), ...b.keys()])) eq(`JE ${ns} ${acct}`, a.get(acct) ?? 0, b.get(acct) ?? 0);
  }
  return { checked, mismatches: mism };
}

export type { ReviewResult } from './findings';
