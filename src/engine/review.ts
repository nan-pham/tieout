// Core October review: expected vs actual billing (platform + usage), revenue recalculation,
// balance roll-forward, and the inputs the findings/JE layer needs. Pure functions, no UI.
import type { Amendment, OrderForm } from './contracts';
import { type Approval, type Loaded, type Message, loadPackage } from './load';
import type { PackageInput, ReviewConfig, Row, SourceRef } from './types';
import {
  addDays, addMonths, centsDecimalToMicros, chargeCents, daysBetween, dayNum, dollarsToCents, isoFromDayNum,
  fmtDate, monthLabel, overlapDays, roundHalfUpDiv, ts,
} from './util';

export const ACCT = { AR: '1100', UNBILLED: '1150', CONTRACT_ASSET: '1160', DEFERRED: '2200', PLATFORM_REV: '4000', USAGE_REV: '4010' } as const;
export const ACCT_NAME: Record<string, string> = {
  '1100': 'Accounts receivable', '1150': 'Unbilled usage receivable', '1160': 'Platform contract asset',
  '2200': 'Deferred platform revenue', '4000': 'Platform revenue', '4010': 'Usage revenue',
};

export interface Month { ym: string; start: string; end: string; label: string; longLabel: string; glPeriod: string; nextGlPeriod: string; nextLabel: string; days: number }

export function monthOf(ym: string): Month {
  const start = `${ym}-01`;
  const end = addMonths(start, 1, 1);
  return { ym, start, end, label: monthLabel(ym, true).split(' ')[0], longLabel: monthLabel(ym, true), glPeriod: monthLabel(ym), nextGlPeriod: monthLabel(end.slice(0, 7)), nextLabel: monthLabel(end.slice(0, 7), true).split(' ')[0], days: daysBetween(start, end) };
}

// ------------------------------------------------------------------------------------------- types
export interface AllowanceSegment { from: string; toExcl: string; days: number; allowance: number; source: SourceRef }
export interface UsageCalc {
  /** false when no product account is verified to the customer for the month: usage is unknown, not zero */
  determinable: boolean;
  units: number;
  records: number;
  byAccount: { productAccountId: string; label: string; units: number; records: number }[];
  allowance: { segments: AllowanceSegment[]; daysInMonth: number; numerator: number; value: number; note: string };
  rateMicros: number;
  rateSource: SourceRef;
  billableUnits: number;
  expectedCents: number;
  approved: Approval[];
  approvedCents: number;
  expectedNetCents: number;
  invoiceLines: { lineId: string; invoiceId: string; number: string; created: string; status: string; quantity: number; unitMicros: number; amountCents: number; priceId: string }[];
  billedCents: number;
  billedUnits: number | null;
  billedRateMicros: number | null;
  credits: { id: string; number: string; status: string; created: string; voidedAt: string; amountCents: number; description: string; counted: boolean }[];
  creditedCents: number;
  actualNetCents: number;
  billingDiffCents: number; // + = underbilled
  accrualCents: number;
  accrualDiffCents: number; // + = Oct usage revenue too low
  accrualEntries: { id: string; created: string; cents: number }[];
  lateRecords: { record_id: string; service_date: string; units: number; ingested_at: string }[];
  duplicateRecordsExcluded: number;
}
export interface ExpectedPlatformInvoice { issueDate: string; periodStart: string; periodEnd: string; cents: number; basis: string; source: SourceRef; laterService: boolean }
export interface PlatformComparison {
  expected: ExpectedPlatformInvoice;
  actual: { lineId: string; invoiceId: string; number: string; cents: number; status: string; created: string } | null;
  diffCents: number;
}
export interface PlatformCalc {
  comparisons: PlatformComparison[];
  notYetDue: ExpectedPlatformInvoice[];
  unexpected: { lineId: string; number: string; cents: number; periodStart: string; periodEnd: string }[];
  additionalCharges: { label: string; serviceMonth: string; cents: number; billedCents: number; source: SourceRef }[];
  billingDiffCents: number; // review-month service, + = underbilled
  laterServiceDiffCents: number;
  octoberDaysShareCents: number; // reference only: day-based share of covering invoices
}
export interface RevenueComponent { label: string; annualCents: number; from: string; toExcl: string; days: number; cents: number; formula: string; source: SourceRef }
export interface RevenueCalc {
  components: RevenueComponent[];
  expectedCents: number;
  bookedCents: number;
  adjCents: number;
  plan: { planId: string; elementId: string; sourceDoc: string; planned: number; recognized: number; journal: string; updatedAt: string } | null;
  planNeedsUpdate: { reason: string; amendment: string } | null;
}
export interface RollAccount {
  account: string;
  opening: number;
  activity: { label: string; cents: number; refs: string[] }[];
  bookedClose: number;
  proposedAdj: number;
  proposedClose: number;
}
export interface CustomerReview {
  nsId: string; sfId: string; stripeId: string; name: string;
  contractId: string;
  order: OrderForm;
  amendments: { doc: Amendment; register: Row; loadedToBilling: boolean }[];
  productAccounts: { id: string; label: string }[];
  usage: UsageCalc;
  platform: PlatformCalc;
  revenue: RevenueCalc;
  contractAsset: { positionBeforeCents: number; positionAfterCents: number; required1160: number; booked1160: number; reclassCents: number };
  roll: RollAccount[];
  nextMonth1150: { releasedCents: number; creditsCents: number; residualCents: number; entries: { id: string; type: string; cents: number; created: string }[] };
  messages: Message[];
  approvals: Approval[];
}
export interface UsageValidation {
  rawRows: number;
  uniqueRecords: number;
  exactDuplicates: Row[];
  conflictingDuplicates: Row[];
  inactive: number;
  replaced: number;
  afterCutoff: Row[];
  dates: number;
  batchTie: { date: string; records: number; units: number; ctlRecords: number; ctlUnits: number; ok: boolean }[];
  unmappedAccounts: string[];
  /** usage on a mapped product account dated outside every mapping row's effective window (not attributed to anyone) */
  outsideMappingWindow: Row[];
  zeroUnitRecords: number;
  monthRecords: number;
  monthUnits: number;
}
export interface UnverifiedWorkspace {
  productAccountId: string;
  label: string;
  effectiveFrom: string;
  units: number;
  records: number;
  zeroDays: number;
  priorMonthUnits: number;
  priorMonthZeroDays: number;
  firstNonZeroDate: string | null;
  scenarios: { nsId: string; name: string; incrementalCents: number; rateMicros: number; allowanceHeadroom: number }[];
  minCents: number;
  maxCents: number;
  customersWithoutVerifiedAccount: string[];
  messages: Message[];
}

export interface ReviewCore {
  config: ReviewConfig;
  month: Month;
  cutoffMs: number;
  loaded: Loaded;
  customers: CustomerReview[];
  usageValidation: UsageValidation;
  unverified: UnverifiedWorkspace[];
  glByCustomer: Map<string, Row[]>;
}

// ------------------------------------------------------------------------------------------- core
export function runCore(pkg: PackageInput): ReviewCore {
  const config = pkg.config;
  const month = monthOf(config.reviewMonth);
  const prev = monthOf(addMonths(month.start, -1, 1).slice(0, 7));
  const cutoffMs = ts(config.closeCutoff);
  const L = loadPackage(pkg);
  const T = L.tables;

  // --- usage validation & dedup
  const raw = T['product_usage.csv'];
  const firstById = new Map<string, Row>();
  const exactDuplicates: Row[] = [];
  const conflictingDuplicates: Row[] = [];
  for (const r of raw) {
    const prior = firstById.get(r.record_id);
    if (!prior) firstById.set(r.record_id, r);
    else if (JSON.stringify(prior) === JSON.stringify(r)) exactDuplicates.push(r);
    else conflictingDuplicates.push(r);
  }
  let active = [...firstById.values()].filter((r) => r.record_status === 'active');
  const inactive = firstById.size - active.length;
  const replacedIds = new Set(active.map((r) => r.replaces_record_id).filter(Boolean));
  active = active.filter((r) => !replacedIds.has(r.record_id));
  const afterCutoff = active.filter((r) => ts(r.ingested_at) > cutoffMs);
  const usage = active.filter((r) => ts(r.ingested_at) <= cutoffMs);
  const perDay = new Map<string, { records: number; units: number }>();
  for (const r of usage) {
    const p = perDay.get(r.service_date) ?? { records: 0, units: 0 };
    p.records++; p.units += Number(r.units);
    perDay.set(r.service_date, p);
  }
  const batchTie = T['usage_batch_controls.csv'].map((b) => {
    const p = perDay.get(b.service_date) ?? { records: 0, units: 0 };
    const ctlRecords = Number(b.distinct_active_record_count), ctlUnits = Number(b.active_units_total);
    return { date: b.service_date, records: p.records, units: p.units, ctlRecords, ctlUnits, ok: p.records === ctlRecords && p.units === ctlUnits };
  });
  const mapping = T['product_account_mapping.csv'];
  const mapped = new Set(mapping.map((m) => m.product_account_id));
  const unmappedAccounts = [...new Set(usage.map((r) => r.product_account_id))].filter((p) => !mapped.has(p));
  const inMonth = (r: Row, m: Month) => r.service_date >= m.start && r.service_date < m.end;
  const monthUsage = usage.filter((r) => inMonth(r, month));
  // mapping rows are date intervals (effective_to exclusive, blank = open): attribute each record by its own service date
  const inWindow = (m: Row, day: string) => day >= m.effective_from && (!m.effective_to || day < m.effective_to);
  const outsideMappingWindow = monthUsage.filter((r) => mapped.has(r.product_account_id)
    && !mapping.some((m) => m.product_account_id === r.product_account_id && inWindow(m, r.service_date)));
  const usageValidation: UsageValidation = {
    rawRows: raw.length, uniqueRecords: firstById.size, exactDuplicates, conflictingDuplicates, inactive, replaced: replacedIds.size,
    afterCutoff, dates: perDay.size, batchTie, unmappedAccounts, outsideMappingWindow,
    zeroUnitRecords: usage.filter((r) => Number(r.units) === 0).length,
    monthRecords: monthUsage.length, monthUnits: monthUsage.reduce((s, r) => s + Number(r.units), 0),
  };

  // --- indexes
  const invoices = new Map(T['stripe_invoices.csv'].map((i) => [i.id, i]));
  const lines = T['stripe_invoice_lines.csv'].filter((l) => {
    const inv = invoices.get(l.invoice_id);
    return inv && ts(inv.finalized_at || inv.created) <= cutoffMs;
  });
  const creditNotes = new Map(T['stripe_credit_notes.csv'].map((c) => [c.id, c]));
  const creditLines = T['stripe_credit_note_lines.csv'];
  const gl = T['netsuite_gl_detail.csv'].filter((g) => ts(g['Created At']) <= cutoffMs);
  const glByCustomer = new Map<string, Row[]>();
  for (const g of gl) glByCustomer.set(g['Customer Internal ID'], [...(glByCustomer.get(g['Customer Internal ID']) ?? []), g]);
  const net = (g: Row) => dollarsToCents(g.Debit) - dollarsToCents(g.Credit);
  const opening = new Map(T['netsuite_opening_balances.csv'].map((o) => [`${o['Customer Internal ID']}|${o['Account Number']}`, dollarsToCents(o['Debit Balance']) - dollarsToCents(o['Credit Balance'])]));
  const plans = T['netsuite_revenue_plan_detail.csv'];
  const register = T['contract_register.csv'];
  const orderByContract = new Map(L.orders.map((o) => [o.contractId.value, o]));
  const mentions = (m: Message, words: string[]) => words.some((w) => w && (m.body + ' ' + m.subject).toLowerCase().includes(w.toLowerCase()));

  const customers: CustomerReview[] = [];
  for (const a of T['salesforce_accounts.csv']) {
    const nsId = a.NetSuiteCustomerInternalId__c, stripeId = a.StripeCustomerId__c;
    const regOrders = register.filter((r) => r.salesforce_account_id === a.AccountId && r.document_type === 'order_form');
    const order = regOrders.map((r) => orderByContract.get(r.contract_id)).find(Boolean);
    if (!order) continue; // surfaced by controls (customer without executed order form)
    const contractId = order.contractId.value;
    const amendments = register
      .filter((r) => r.contract_id === contractId && r.document_type === 'amendment')
      .map((r) => ({ doc: L.amendments.find((x) => x.documentId.value === r.document_id)!, register: r, loadedToBilling: !!r.billing_loaded_at }))
      .filter((x) => x.doc)
      .sort((x, y) => x.doc.effectiveFrom.value.localeCompare(y.doc.effectiveFrom.value));
    const pas = mapping.filter((m) => m.salesforce_account_id === a.AccountId && m.effective_from < month.end && (!m.effective_to || m.effective_to > month.start));
    const paIds = new Set(pas.map((p) => p.product_account_id));
    const custGl = glByCustomer.get(nsId) ?? [];
    const glSum = (acct: string, period = month.glPeriod, pred: (g: Row) => boolean = () => true) =>
      custGl.filter((g) => g['Account Number'] === acct && g['Posting Period'] === period && pred(g)).reduce((s, g) => s + net(g), 0);

    // ---------------- usage
    const recs = monthUsage.filter((r) => pas.some((m) => m.product_account_id === r.product_account_id && inWindow(m, r.service_date)));
    const determinable = pas.length > 0;
    const units = recs.reduce((s, r) => s + Number(r.units), 0);
    const segments: AllowanceSegment[] = [];
    {
      // walk each day of the month inside the service term; apply amendment from its effective date
      let segStart: string | null = null, segAllow = 0, segSrc: SourceRef = order.includedRuns.source;
      const close = (endIso: string) => { if (segStart) segments.push({ from: segStart, toExcl: endIso, days: daysBetween(segStart, endIso), allowance: segAllow, source: segSrc }); segStart = null; };
      for (let dn = dayNum(month.start); dn < dayNum(month.end); dn++) {
        const day = isoFromDayNum(dn);
        const inTerm = day >= order.serviceStart.value && day < order.serviceEndExclusive.value;
        let allow = order.includedRuns.value, src = order.includedRuns.source;
        for (const am of amendments) if (am.doc.includedRuns && day >= am.doc.effectiveFrom.value) { allow = am.doc.includedRuns.value.to; src = am.doc.includedRuns.source; }
        if (!inTerm) { close(day); continue; }
        if (segStart && allow !== segAllow) close(day);
        if (!segStart) { segStart = day; segAllow = allow; segSrc = src; }
      }
      close(month.end);
    }
    const numerator = segments.reduce((s, g) => s + g.allowance * g.days, 0);
    const allowanceValue = roundHalfUpDiv(numerator, month.days);
    const allowNote = segments.length > 1 ? 'Allowance changes mid-month: each allowance weighted by its calendar days, rounded once (half up)'
      : segments[0]?.days < month.days ? 'First partial month: allowance prorated by active calendar days, rounded once (half up)' : 'Full month: entire allowance';
    let rateMicros = order.overageRateMicros.value, rateSource = order.overageRateMicros.source;
    for (const am of amendments) if (am.doc.overageRateMicros && am.doc.effectiveFrom.value <= month.start) { rateMicros = am.doc.overageRateMicros.value.to; rateSource = am.doc.overageRateMicros.source; }
    const billableUnits = Math.max(0, units - allowanceValue);
    const expectedCents = chargeCents(billableUnits, rateMicros);
    const approvals = L.approvals.filter((x) => x.netsuite_customer_id === nsId);
    const approved = approvals.filter((x) => x.status === 'approved' && x.component === 'usage' && x.service_month === month.ym);
    const approvedCents = approved.reduce((s, x) => s + dollarsToCents(x.amount_usd), 0);
    const ulines = lines.filter((l) => invoices.get(l.invoice_id)!.customer_id === stripeId && l.product_id === 'prod_workflow_run' && l.period_start.slice(0, 10) >= month.start && l.period_start.slice(0, 10) < month.end);
    const invoiceLines = ulines.map((l) => {
      const inv = invoices.get(l.invoice_id)!;
      return { lineId: l.id, invoiceId: inv.id, number: inv.number, created: inv.created, status: inv.status, quantity: Number(l.quantity), unitMicros: centsDecimalToMicros(l.unit_amount_decimal), amountCents: Number(l.amount) - Number(l.discount_amount || 0), priceId: l.price_id };
    });
    const billedCents = invoiceLines.reduce((s, l) => s + l.amountCents, 0);
    const credits = creditLines.filter((c) => ulines.some((l) => l.id === c.invoice_line_item_id)).map((c) => {
      const n = creditNotes.get(c.credit_note_id)!;
      const counted = n.status === 'issued' && ts(n.created) <= cutoffMs;
      return { id: n.id, number: n.number, status: n.status, created: n.created, voidedAt: n.voided_at, amountCents: Number(c.amount), description: c.description, counted };
    });
    const creditedCents = credits.filter((c) => c.counted).reduce((s, c) => s + c.amountCents, 0);
    const expectedNetCents = expectedCents - approvedCents;
    const actualNetCents = billedCents - creditedCents;
    const accrualRows = custGl.filter((g) => g['Account Number'] === ACCT.USAGE_REV && g['Posting Period'] === month.glPeriod);
    const accrualCents = -accrualRows.reduce((s, g) => s + net(g), 0);
    const firstInvoiceMs = invoiceLines.length ? Math.min(...invoiceLines.map((l) => ts(invoices.get(l.invoiceId)!.finalized_at))) : null;
    const lateRecords = firstInvoiceMs == null ? [] : recs.filter((r) => ts(r.ingested_at) > firstInvoiceMs)
      .map((r) => ({ record_id: r.record_id, service_date: r.service_date, units: Number(r.units), ingested_at: r.ingested_at }));
    const usageCalc: UsageCalc = {
      determinable, units, records: recs.length,
      byAccount: [...new Map(pas.map((p) => [p.product_account_id, p])).values()].map((p) => ({ productAccountId: p.product_account_id, label: p.account_label, units: recs.filter((r) => r.product_account_id === p.product_account_id).reduce((s, r) => s + Number(r.units), 0), records: recs.filter((r) => r.product_account_id === p.product_account_id).length })),
      allowance: { segments, daysInMonth: month.days, numerator, value: allowanceValue, note: allowNote },
      rateMicros, rateSource, billableUnits, expectedCents, approved, approvedCents, expectedNetCents,
      invoiceLines, billedCents,
      billedUnits: invoiceLines.length ? invoiceLines.reduce((s, l) => s + l.quantity, 0) : null,
      billedRateMicros: invoiceLines.length ? invoiceLines[0].unitMicros : null,
      credits, creditedCents, actualNetCents,
      // no verified product account: the difference is unknown, so no correction is supported (raised as an Investigate finding)
      billingDiffCents: determinable ? expectedNetCents - actualNetCents : 0,
      accrualCents, accrualDiffCents: determinable ? expectedNetCents - accrualCents : 0,
      accrualEntries: accrualRows.map((g) => ({ id: g['Internal ID'], created: g['Created At'], cents: -net(g) })),
      lateRecords,
      duplicateRecordsExcluded: exactDuplicates.filter((r) => paIds.has(r.product_account_id) && inMonth(r, month)).length,
    };

    // ---------------- platform billing (invoices whose billing period covers the month)
    const annualAt = (day: string) => {
      let v = order.annualPlatformCents;
      for (const am of amendments) if (am.doc.annualPlatformCents && day >= am.doc.effectiveFrom.value) v = am.doc.annualPlatformCents.value.to;
      return v;
    };
    const schedule: ExpectedPlatformInvoice[] = [];
    if (order.billingFrequency.value === 'annual') {
      schedule.push({ issueDate: order.firstPlatformInvoice.value, periodStart: order.serviceStart.value, periodEnd: order.serviceEndExclusive.value, cents: order.platformFeeCents.value, basis: 'Annual fee invoiced in full in advance', source: order.platformFeeCents.source, laterService: order.serviceStart.value >= month.end });
    } else {
      for (let k = order.firstPlatformInvoice.value, i = 0; k < order.serviceEndExclusive.value && i < 24; i++) {
        const next = addMonths(order.firstPlatformInvoice.value, i + 1, order.billingAnchorDay);
        let cents = order.platformFeeCents.value, basis = 'Monthly fee in advance', source = order.platformFeeCents.source;
        for (const am of amendments) if (am.doc.monthlyInvoice && k >= am.doc.monthlyInvoice.value.fromDate) { cents = am.doc.monthlyInvoice.value.toCents; basis = `Amended monthly invoice from ${am.doc.monthlyInvoice.value.fromDate}`; source = am.doc.monthlyInvoice.source; }
        if (next > month.start) schedule.push({ issueDate: k, periodStart: k, periodEnd: next, cents, basis, source, laterService: k >= month.end });
        k = next;
        if (k >= addMonths(month.end, 1, 1)) break;
      }
    }
    const platLines = lines.filter((l) => invoices.get(l.invoice_id)!.customer_id === stripeId && l.product_id === 'prod_platform');
    const used = new Set<string>();
    const comparisons: PlatformComparison[] = [];
    const notYetDue: ExpectedPlatformInvoice[] = [];
    for (const e of schedule) {
      const issueMs = ts(`${e.issueDate}T23:59:59-07:00`);
      if (issueMs > cutoffMs) { notYetDue.push(e); continue; }
      const l = platLines.find((x) => !used.has(x.id) && x.period_start.slice(0, 10) === e.periodStart && x.period_end.slice(0, 10) === e.periodEnd);
      if (l) used.add(l.id);
      const inv = l ? invoices.get(l.invoice_id)! : null;
      const actual = l && inv ? { lineId: l.id, invoiceId: inv.id, number: inv.number, cents: Number(l.amount) - Number(l.discount_amount || 0), status: inv.status, created: inv.created } : null;
      comparisons.push({ expected: e, actual, diffCents: e.cents - (actual?.cents ?? 0) });
    }
    const unexpected = platLines.filter((l) => !used.has(l.id) && overlapDays(l.period_start.slice(0, 10), l.period_end.slice(0, 10), month.start, addMonths(month.end, 1, 1)) > 0)
      .map((l) => ({ lineId: l.id, number: invoices.get(l.invoice_id)!.number, cents: Number(l.amount) - Number(l.discount_amount || 0), periodStart: l.period_start.slice(0, 10), periodEnd: l.period_end.slice(0, 10) }));
    const additionalCharges = amendments.filter((am) => am.doc.catchUp && am.doc.catchUp.value.serviceMonth === month.ym).map((am) => {
      const c = am.doc.catchUp!;
      const billed = unexpected.filter((u) => u.periodStart >= month.start && u.periodEnd <= month.end).reduce((s, u) => s + u.cents, 0);
      return { label: c.value.label, serviceMonth: c.value.serviceMonth, cents: c.value.cents, billedCents: billed, source: c.source };
    });
    const platformCalc: PlatformCalc = {
      comparisons, notYetDue, unexpected, additionalCharges,
      billingDiffCents: comparisons.filter((c) => !c.expected.laterService).reduce((s, c) => s + c.diffCents, 0) + additionalCharges.reduce((s, c) => s + c.cents - c.billedCents, 0),
      laterServiceDiffCents: comparisons.filter((c) => c.expected.laterService).reduce((s, c) => s + c.diffCents, 0),
      octoberDaysShareCents: comparisons.filter((c) => !c.expected.laterService && c.actual).reduce((s, c) => s + roundHalfUpDiv(c.actual!.cents * overlapDays(c.expected.periodStart, c.expected.periodEnd, month.start, month.end), daysBetween(c.expected.periodStart, c.expected.periodEnd)), 0),
    };

    // ---------------- platform revenue: actual service days / 365, base + increments kept separate
    const termDays = overlapDays(order.serviceStart.value, order.serviceEndExclusive.value, month.start, month.end);
    const termFrom = order.serviceStart.value > month.start ? order.serviceStart.value : month.start;
    const components: RevenueComponent[] = [];
    if (termDays > 0) {
      components.push({ label: 'Base subscription', annualCents: order.annualPlatformCents, from: termFrom, toExcl: addDays(termFrom, termDays), days: termDays, cents: roundHalfUpDiv(order.annualPlatformCents * termDays, 365), formula: `${order.annualPlatformCents / 100} × ${termDays} / 365`, source: order.platformFeeCents.source });
    }
    for (const am of amendments) {
      const ap = am.doc.annualPlatformCents;
      if (!ap) continue;
      const delta = ap.value.to - ap.value.from;
      const from = am.doc.effectiveFrom.value > month.start ? am.doc.effectiveFrom.value : month.start;
      const days = overlapDays(from, order.serviceEndExclusive.value, month.start, month.end);
      if (days > 0) components.push({ label: `Upgrade increment (${am.doc.documentId.value})`, annualCents: delta, from, toExcl: addDays(from, days), days, cents: roundHalfUpDiv(delta * days, 365), formula: `${delta / 100} × ${days} / 365`, source: ap.source });
    }
    const revExpected = components.reduce((s, c) => s + c.cents, 0);
    const revBooked = -glSum(ACCT.PLATFORM_REV);
    const planRow = plans.find((p) => p['Customer Internal ID'] === nsId && p['Posting Period'] === month.glPeriod);
    const planAmend = amendments.find((am) => am.doc.annualPlatformCents && (!planRow || ts(planRow['Plan Updated At']) < ts(am.register.signed_at)));
    const revenueCalc: RevenueCalc = {
      components, expectedCents: revExpected, bookedCents: revBooked, adjCents: revExpected - revBooked,
      plan: planRow ? { planId: planRow['Revenue Plan ID'], elementId: planRow['Revenue Element ID'], sourceDoc: planRow['Source Document ID'], planned: dollarsToCents(planRow['Planned Amount']), recognized: dollarsToCents(planRow['Recognized Amount']), journal: planRow['Journal Internal ID'], updatedAt: planRow['Plan Updated At'] } : null,
      planNeedsUpdate: planAmend ? { reason: `Plan last updated ${planRow?.['Plan Updated At'] ? fmtDate(planRow['Plan Updated At']) : 'never'}, before ${planAmend.doc.documentId.value} was signed; add the upgrade increment as a separate element and keep the original base schedule`, amendment: planAmend.doc.documentId.value } : null,
    };

    // ---------------- contract asset (customer level: net 2200 + 1160 after corrections)
    const ob = (acct: string) => opening.get(`${nsId}|${acct}`) ?? 0;
    const position = ob(ACCT.DEFERRED) + ob(ACCT.CONTRACT_ASSET) + glSum(ACCT.DEFERRED) + glSum(ACCT.CONTRACT_ASSET);
    const positionAfter = position + revenueCalc.adjCents;
    const booked1160 = ob(ACCT.CONTRACT_ASSET) + glSum(ACCT.CONTRACT_ASSET);
    const required1160 = Math.max(0, positionAfter);
    const reclass = required1160 - booked1160;

    // ---------------- roll-forward
    const roll: RollAccount[] = [ACCT.AR, ACCT.UNBILLED, ACCT.CONTRACT_ASSET, ACCT.DEFERRED].map((acct) => {
      const rows = custGl.filter((g) => g['Account Number'] === acct && g['Posting Period'] === month.glPeriod);
      const groups = new Map<string, { cents: number; refs: string[] }>();
      for (const g of rows) {
        const label = g['Transaction Type'] === 'Journal' ? g.Memo : `${g['Transaction Type']}: ${g.Memo}`;
        const x = groups.get(label) ?? { cents: 0, refs: [] };
        x.cents += net(g); x.refs.push(g['Document Number'] || g['Internal ID']);
        groups.set(label, x);
      }
      const activity = [...groups.entries()].map(([label, v]) => ({ label, ...v }));
      const bookedClose = ob(acct) + activity.reduce((s, x) => s + x.cents, 0);
      let adj = 0;
      if (acct === ACCT.UNBILLED) adj = usageCalc.accrualDiffCents;
      if (acct === ACCT.DEFERRED) adj = revenueCalc.adjCents - reclass;
      if (acct === ACCT.CONTRACT_ASSET) adj = reclass;
      return { account: acct, opening: ob(acct), activity, bookedClose, proposedAdj: adj, proposedClose: bookedClose + adj };
    });

    // ---------------- next period: release of unbilled usage by the next usage invoice (evidence only)
    const nextRows = custGl.filter((g) => g['Account Number'] === ACCT.UNBILLED && g['Posting Period'] === month.nextGlPeriod);
    const released = nextRows.filter((g) => g['Transaction Type'] === 'Invoice').reduce((s, g) => s + net(g), 0);
    const credited1150 = nextRows.filter((g) => g['Transaction Type'] === 'Credit Memo').reduce((s, g) => s + net(g), 0);
    const close1150 = roll.find((r) => r.account === ACCT.UNBILLED)!.proposedClose;

    customers.push({
      nsId, sfId: a.AccountId, stripeId, name: a.AccountName, contractId, order, amendments,
      productAccounts: [...new Map(pas.map((p) => [p.product_account_id, { id: p.product_account_id, label: p.account_label }])).values()],
      usage: usageCalc, platform: platformCalc, revenue: revenueCalc,
      contractAsset: { positionBeforeCents: position, positionAfterCents: positionAfter, required1160, booked1160, reclassCents: reclass },
      roll,
      nextMonth1150: { releasedCents: -released, creditsCents: credited1150, residualCents: close1150 + released + credited1150, entries: nextRows.map((g) => ({ id: g['Document Number'], type: g['Transaction Type'], cents: net(g), created: g['Created At'] })) },
      messages: L.messages.filter((m) => mentions(m, [a.AccountName.replace(/,? Inc\.?$/, ''), ...paIds])),
      approvals,
    });
  }

  // --- unverified workspaces: isolate, never assign; quantify conditional exposure per possible owner
  const unverified: UnverifiedWorkspace[] = mapping.filter((m) => !m.salesforce_account_id).map((m) => {
    const recs = monthUsage.filter((r) => r.product_account_id === m.product_account_id && inWindow(m, r.service_date));
    const prevRecs = usage.filter((r) => r.product_account_id === m.product_account_id && inMonth(r, prev) && inWindow(m, r.service_date));
    const units = recs.reduce((s, r) => s + Number(r.units), 0);
    const scenarios = customers.map((c) => {
      const newBillable = Math.max(0, c.usage.units + units - c.usage.allowance.value);
      return { nsId: c.nsId, name: c.name, incrementalCents: chargeCents(newBillable, c.usage.rateMicros) - c.usage.expectedCents, rateMicros: c.usage.rateMicros, allowanceHeadroom: Math.max(0, c.usage.allowance.value - c.usage.units) };
    }).sort((x, y) => x.incrementalCents - y.incrementalCents);
    const sorted = [...recs].sort((x, y) => x.service_date.localeCompare(y.service_date));
    return {
      productAccountId: m.product_account_id, label: m.account_label, effectiveFrom: m.effective_from, units, records: recs.length,
      zeroDays: recs.filter((r) => Number(r.units) === 0).length,
      priorMonthUnits: prevRecs.reduce((s, r) => s + Number(r.units), 0), priorMonthZeroDays: prevRecs.filter((r) => Number(r.units) === 0).length,
      firstNonZeroDate: [...prevRecs, ...sorted].find((r) => Number(r.units) > 0)?.service_date ?? null,
      scenarios, minCents: Math.min(...scenarios.map((s) => s.incrementalCents)), maxCents: Math.max(...scenarios.map((s) => s.incrementalCents)),
      customersWithoutVerifiedAccount: customers.filter((c) => c.productAccounts.length === 0).map((c) => c.name),
      messages: L.messages.filter((x) => mentions(x, [m.product_account_id, 'unverified workspace'])),
    };
  });

  return { config, month, cutoffMs, loaded: L, customers, usageValidation, unverified, glByCustomer };
}
