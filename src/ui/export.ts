// Workpaper export (.xlsx) and NetSuite-style journal-entry CSV. Amounts exported as numbers (USD).
import * as XLSX from 'xlsx-js-style';
import type { Ctx } from '../App';
import type { ReviewResult } from '../engine';
import { ACCT_NAME } from '../engine/review';

const usd = (c: number) => Math.round(c) / 100;
const HEAD = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '5538D9' } }, alignment: { vertical: 'center', wrapText: true } };

function sheet(rows: (string | number | null)[][], widths: number[], moneyCols: number[] = []) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = widths.map((w) => ({ wch: w }));
  const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
  for (let c = range.s.c; c <= range.e.c; c++) {
    const h = ws[XLSX.utils.encode_cell({ r: 0, c })];
    if (h) h.s = HEAD;
    if (moneyCols.includes(c)) for (let r = 1; r <= range.e.r; r++) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (cell && typeof cell.v === 'number') cell.z = '#,##0.00;[Red]-#,##0.00'; }
  }
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  return ws;
}

export function exportWorkpaper(ctx: Ctx) {
  const { r, decisions } = ctx;
  const M = r.month.label;
  const wb = XLSX.utils.book_new();
  const t = r.totals;
  XLSX.utils.book_append_sheet(wb, sheet([
    ['Item', 'Value'],
    ['Review month', r.month.longLabel], ['Close cutoff', r.config.closeCutoff], ['Source', ctx.sourceLabel], ['Generated', new Date().toISOString()],
    ['Independent recalculation', ctx.independent ? (ctx.independent.mismatches.length ? `${ctx.independent.mismatches.length} differences` : `Agrees on ${ctx.independent.checked} values`) : 'n/a'],
    [`Underbilled (${M} service)`, usd(t.underbilledCents)], [`Overbilled (${M} service)`, usd(t.overbilledCents)],
    [`${M} usage revenue adjustment`, usd(t.usageRevenueAdjCents)], [`${M} platform revenue adjustment`, usd(t.platformRevenueAdjCents)],
    ['Contract asset reclass (incremental)', usd(t.contractAssetReclassCents)],
    ['Conditional exposure — unverified usage (not in totals), max', usd(t.conditionalMaxCents)],
    ['Later-service follow-ups (not in totals)', usd(t.laterServiceCents)],
  ], [52, 40]), 'Summary');

  XLSX.utils.book_append_sheet(wb, sheet([
    ['Customer', 'NetSuite ID', 'Contract', 'Billing', 'Platform should bill', 'Platform billed', 'Platform Δ', 'Runs', 'Allowance', 'Rate', 'Usage should bill (net)', 'Usage billed (net)', 'Usage Δ', 'Usage accrual booked', 'Usage rev adj', 'Platform rev should be', 'Platform rev booked', 'Platform rev adj', 'Contract asset reclass'],
    ...r.customers.map((c) => {
      const cmp = c.platform.comparisons.filter((x) => !x.expected.laterService);
      const pe = cmp.reduce((s, x) => s + x.expected.cents, 0) + c.platform.additionalCharges.reduce((s, x) => s + x.cents, 0);
      const pa = cmp.reduce((s, x) => s + (x.actual?.cents ?? 0), 0) + c.platform.additionalCharges.reduce((s, x) => s + x.billedCents, 0);
      return [c.name, c.nsId, c.contractId, c.order.billingFrequency.value, usd(pe), usd(pa), usd(pe - pa), c.usage.determinable ? c.usage.units : 'not determinable', c.usage.allowance.value, c.usage.rateMicros / 1e6, usd(c.usage.expectedNetCents), usd(c.usage.actualNetCents), usd(c.usage.billingDiffCents), usd(c.usage.accrualCents), usd(c.usage.accrualDiffCents), usd(c.revenue.expectedCents), usd(c.revenue.bookedCents), usd(c.revenue.adjCents), usd(c.contractAsset.reclassCents)];
    }),
  ], [30, 11, 12, 9, 14, 14, 12, 9, 10, 7, 14, 14, 12, 14, 12, 14, 14, 12, 12], [4, 5, 6, 10, 11, 12, 13, 14, 15, 16, 17, 18]), 'Reconciliation');

  XLSX.utils.book_append_sheet(wb, sheet([
    ['ID', 'Customer', 'Service period', 'Classification', 'Action type', 'Priority', 'Title', 'Billing impact', `${M} revenue impact`, 'Conditional max', 'Summary', 'Root cause', 'Books note', 'Actions', 'Evidence', 'Controller decision'],
    ...r.findings.map((f) => [f.id, f.customer?.name ?? 'Unverified workspace', f.servicePeriod, f.classification, f.kind, f.priority, f.title, usd(f.billingImpactCents), usd(f.revenueImpactCents), f.conditional ? usd(f.conditional.maxCents) : null, f.summary, f.rootCause, f.booksNote, f.actions.map((a) => `[${a.team}] ${a.action}`).join('\n'), f.evidence.map((e) => `${e.label}: ${e.source.file} ${e.source.ref}`).join('\n'), decisions[f.id] ? `${decisions[f.id].status} by ${decisions[f.id].by} ${decisions[f.id].at}${decisions[f.id].note ? ` — ${decisions[f.id].note}` : ''}` : 'pending']),
  ], [6, 26, 14, 12, 26, 8, 50, 12, 12, 12, 60, 50, 60, 60, 60, 30], [7, 8, 9]), 'Findings');

  XLSX.utils.book_append_sheet(wb, sheet([
    ['Entry', 'Finding', 'Customer', 'NetSuite ID', 'Posting period', 'Date', 'Account', 'Account name', 'Debit', 'Credit', 'Line memo', 'Entry memo', 'Calculation', 'Decision'],
    ...r.journalEntries.flatMap((j) => j.lines.map((l) => [j.id, j.findingId, j.customer.name, j.customer.nsId, j.postingPeriod, j.date, l.account, l.accountName, l.debitCents ? usd(l.debitCents) : null, l.creditCents ? usd(l.creditCents) : null, l.memo, j.memo, j.calc, decisions[j.findingId]?.status ?? 'pending'])),
  ], [14, 7, 28, 10, 10, 11, 8, 26, 12, 12, 34, 44, 70, 10], [8, 9]), 'Journal entries');

  XLSX.utils.book_append_sheet(wb, sheet([
    ['Doc', 'Finding', 'Type', 'Customer', 'Against', 'Service period', 'Amount', 'Issue', 'Description', 'Posting when issued'],
    ...r.billingDocs.map((d) => [d.id, d.findingId, d.type, d.customer.name, d.against, d.servicePeriod, usd(d.amountCents), d.issue, d.description, d.postingNote]),
  ], [7, 7, 18, 28, 26, 22, 12, 26, 50, 50], [6]), 'Billing documents');

  XLSX.utils.book_append_sheet(wb, sheet([
    ['Customer', 'Account', 'Account name', 'Opening', `${M} activity`, 'Booked close', 'Proposed adjustment', 'Proposed close'],
    ...r.customers.flatMap((c) => c.roll.map((a) => [c.name, a.account, ACCT_NAME[a.account], usd(a.opening), usd(a.activity.reduce((s, x) => s + x.cents, 0)), usd(a.bookedClose), usd(a.proposedAdj), usd(a.proposedClose)])),
  ], [30, 8, 26, 13, 13, 13, 13, 13], [3, 4, 5, 6, 7]), 'Roll-forward');

  XLSX.utils.book_append_sheet(wb, sheet([
    ['Control', 'Area', 'Name', 'Status', 'Detail', 'Items'],
    ...r.controls.map((c) => [c.id, c.area, c.name, c.status, c.detail, (c.items ?? []).join('\n')]),
  ], [8, 11, 50, 8, 80, 80]), 'Controls');

  XLSX.utils.book_append_sheet(wb, sheet([
    ['Document', 'Customer', 'Contract', 'Term', 'Value', 'Source file', 'Source line ref', 'Source text', 'Reviewer'],
    ...r.customers.flatMap((c) => {
      const o = c.order; const conf = decisions[`term:${o.documentId.value}`];
      const rows: (string | number | null)[][] = [
        ['Service start', o.serviceStart.value, o.serviceStart.source], ['Service end (exclusive)', o.serviceEndExclusive.value, o.serviceEndExclusive.source],
        ['Platform fee', `${usd(o.platformFeeCents.value)} / ${o.platformFeeUnit}`, o.platformFeeCents.source], ['First platform invoice', o.firstPlatformInvoice.value, o.firstPlatformInvoice.source],
        ['Included runs / month', o.includedRuns.value, o.includedRuns.source], ['Overage rate', o.overageRateMicros.value / 1e6, o.overageRateMicros.source],
      ].map(([k, v, s]) => [o.documentId.value, c.name, c.contractId, k as string, v as string | number, (s as { file: string }).file, (s as { ref: string }).ref, (s as { text?: string }).text ?? '', conf ? `${conf.by} ${conf.at}` : 'not reviewed']);
      for (const a of c.amendments) for (const ch of a.doc.changes) rows.push([a.doc.documentId.value, c.name, c.contractId, ch.term, `${ch.previous} → ${ch.amended}`, ch.source.file, ch.source.ref, ch.source.text ?? '', (() => { const d = decisions[`term:${a.doc.documentId.value}`]; return d ? `${d.by} ${d.at}` : 'not reviewed'; })()]);
      return rows;
    }),
  ], [15, 28, 11, 22, 26, 28, 9, 60, 30]), 'Contract terms');

  XLSX.utils.book_append_sheet(wb, sheet([
    ['ID', 'Customer', 'Period', 'Team', 'Title', 'Detail', 'Amount'],
    ...r.followUps.map((f) => [f.id, f.customer, f.period, f.team, f.title, f.detail, f.amountCents ? usd(f.amountCents) : null]),
    ...r.nextRun.map((n) => [n.id, n.customer, 'next run', 'Billing', n.expectation, n.status, null]),
  ], [7, 28, 12, 18, 50, 70, 12], [6]), 'Follow-ups');

  XLSX.utils.book_append_sheet(wb, sheet([
    ['Finding', 'Customer', 'Team', 'Task', 'Correction approved', 'Status', 'Done by', 'Done at'],
    ...r.findings.filter((f) => f.classification !== 'valid').flatMap((f) => f.actions.map((a, i) => {
      const d = decisions[`task:${f.id}:${i}`];
      return [f.id, f.customer?.name ?? 'Unverified workspace', a.team, a.action, decisions[f.id]?.status === 'approved' ? 'Yes' : 'No', d ? 'Done' : 'Open', d?.by ?? null, d?.at ?? null];
    })),
  ], [8, 28, 20, 80, 12, 8, 26, 24]), 'Tasks');

  XLSX.writeFile(wb, `Tieout_Billing_Review_${r.month.ym}.xlsx`);
}

export function downloadJECsv(r: ReviewResult) {
  const rows = [['External ID', 'Date', 'Posting Period', 'Account', 'Debit', 'Credit', 'Customer Internal ID', 'Memo', 'Line Memo']];
  for (const j of r.journalEntries) for (const l of j.lines) rows.push([j.id, j.date, j.postingPeriod, l.account, l.debitCents ? usd(l.debitCents).toFixed(2) : '', l.creditCents ? usd(l.creditCents).toFixed(2) : '', j.customer.nsId, j.memo, l.memo]);
  const csv = rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `Tieout_Proposed_JEs_${r.month.ym}.csv`;
  a.click();
}

/** Customers page: the full reconciliation (all customers, all columns) as its own .xlsx, with a totals row and a notes sheet. */
export function exportReconciliation(r: ReviewResult) {
  const M = r.month.label;
  const head = ['Customer', 'NetSuite ID', 'Stripe ID', 'Contract', 'Billing', 'Platform should bill', 'Platform billed', 'Platform Δ', 'Runs', 'Allowance', 'Overage rate', 'Usage should bill (net)', 'Usage billed (net)', 'Usage Δ', `${M} revenue should be`, `${M} revenue booked`, 'Revenue Δ', 'Status', 'Finding'];
  const rows = r.customers.map((c) => {
    const cmp = c.platform.comparisons.filter((x) => !x.expected.laterService);
    const pe = cmp.reduce((s, x) => s + x.expected.cents, 0) + c.platform.additionalCharges.reduce((s, x) => s + x.cents, 0);
    const pa = cmp.reduce((s, x) => s + (x.actual?.cents ?? 0), 0) + c.platform.additionalCharges.reduce((s, x) => s + x.billedCents, 0);
    const re = c.revenue.expectedCents + c.usage.expectedNetCents, rb = c.revenue.bookedCents + c.usage.accrualCents;
    const f = r.findings.find((x) => x.customer?.nsId === c.nsId && x.classification !== 'valid');
    const diff = pe !== pa || c.usage.billingDiffCents !== 0 || re !== rb;
    const status = !c.usage.determinable ? 'Usage not determinable' : diff ? 'Difference' : 'Ties out';
    return [c.name, c.nsId, c.stripeId, c.contractId, c.order.billingFrequency.value === 'annual' ? 'Annual prepaid' : 'Monthly', usd(pe), usd(pa), usd(pe - pa), c.usage.determinable ? c.usage.units : 'not determinable', c.usage.allowance.value, c.usage.rateMicros / 1e6, usd(c.usage.expectedNetCents), usd(c.usage.actualNetCents), usd(c.usage.billingDiffCents), usd(re), usd(rb), usd(re - rb), status, f ? `${f.id} ${f.label}` : ''] as (string | number)[];
  });
  const sum = (i: number) => Math.round(rows.reduce((s, x) => s + (x[i] as number), 0) * 100) / 100;
  const total = ['Total', '', '', '', '', sum(5), sum(6), sum(7), '', '', '', sum(11), sum(12), sum(13), sum(14), sum(15), sum(16), '', ''];
  const wb = XLSX.utils.book_new();
  const ws = sheet([head, ...rows, total], [30, 11, 18, 11, 14, 14, 14, 12, 9, 10, 9, 14, 14, 12, 14, 14, 12, 11, 34], [5, 6, 7, 11, 12, 13, 14, 15, 16]);
  const last = rows.length + 1;
  for (let c = 0; c < head.length; c++) { const cell = ws[XLSX.utils.encode_cell({ r: last, c })]; if (cell) cell.s = { font: { bold: true }, border: { top: { style: 'thin', color: { rgb: '999999' } } } }; }
  XLSX.utils.book_append_sheet(wb, ws, `${M} reconciliation`);
  XLSX.utils.book_append_sheet(wb, sheet([
    ['Note'],
    [`Review month: ${r.month.longLabel}. Close cutoff ${r.config.closeCutoff}.`],
    ['Δ = should − actual (positive = underbilled / revenue understated).'],
    [`Platform compares the invoices whose billing period covers ${M}, plus any additional ${M}-service charge an amendment requires.`],
    ['Usage = validated runs across verified product accounts − calendar-month allowance (prorated or day-weighted, rounded once half up) × contract rate, net of Controller-approved concessions.'],
    [`Revenue = platform (actual service days / 365, upgrade increments separate) + usage accrual; compared with NetSuite 4000/4010 for ${r.month.glPeriod}.`],
    ['Usage on unverified workspaces is excluded from every customer row.'],
  ], [140]), 'Notes');
  XLSX.writeFile(wb, `Tieout_Reconciliation_${r.month.ym}.xlsx`);
}
