// Workpaper export (.xlsx) and NetSuite-style journal-entry CSV. Amounts exported as numbers (USD).
// Workpaper conventions: frozen header row (and key columns), filters, accounting number formats with
// negatives in parentheses, real Excel dates, wrapped text, live SUM/SUMIF totals and a debits = credits
// check, status fills, and print setup (landscape, one page wide, header row repeated, page footer).
import type * as XLSXT from 'xlsx-js-style';
// The spreadsheet library is only needed for exports, so it loads in its own chunk right after startup
// instead of inside the main bundle. Exports run synchronously once it has arrived (always, in practice).
let XLSX: typeof XLSXT | undefined;
const loadXlsx = () => import('xlsx-js-style').then((m) => { const x = m as unknown as typeof XLSXT & { default?: typeof XLSXT }; XLSX = x.utils ? x : x.default; });
loadXlsx().catch(() => { /* e.g. a network blip: retried when an export is clicked */ });
const xl = () => XLSX as typeof XLSXT;
/** Loads the library if it is not there yet, then exports; if it cannot load, says so instead of failing silently. */
function withXlsx(run: () => void): void {
  const fail = () => window.alert('The spreadsheet export could not load. Check your connection, reload the page and try again.');
  loadXlsx().then(() => (XLSX ? run() : fail()), fail);
}
import type { Ctx } from '../App';
import type { ReviewResult } from '../engine';
import { ACCT_NAME } from '../engine/review';
import { fmtDate, fmtDateTime } from '../engine/util';
import type { Decision, Decisions } from './decisions';

const usd = (c: number) => Math.round(c) / 100;
/** Controller status of a correction (and so of its entries and documents). */
export const approvalStatus = (d?: Decision) => d?.status === 'approved' ? 'Approved' : d?.status === 'rejected' ? 'Rejected' : 'Pending approval';
const when = (iso?: string) => iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;

// ------------------------------------------------------------------------------------------- cell model
type Fmt = 'money' | 'int' | 'rate' | 'date' | 'datetime' | 'wrap' | 'status';
/** A plain value, or a typed cell: number/date with a format, a formula (with its computed value), or an in-workbook link. */
type Cell = string | number | null | { v: string | number; z?: string; f?: string; link?: string };
const FMT: Record<Fmt, string | undefined> = {
  money: '#,##0.00_);(#,##0.00);"-"_)',
  int: '#,##0',
  rate: '"$"0.00##',
  date: 'mmm d, yyyy',
  datetime: 'mmm d, yyyy h:mm AM/PM',
  wrap: undefined,
  status: undefined,
};
const C = { brand: '5538D9', line: 'D9D7D0', ink3: '73726C' };
const HEAD = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: C.brand } }, alignment: { vertical: 'center', wrapText: true }, border: { bottom: { style: 'thin', color: { rgb: C.brand } } } };
/** Status fills match the app: green done, red stopped, amber waiting. Matched on the start of the text. */
const STATUS: [string, string, string][] = [
  ['Approved', 'E7F4EC', '16794A'], ['Pass', 'E7F4EC', '16794A'], ['Done', 'E7F4EC', '16794A'], ['Found', 'E7F4EC', '16794A'], ['Ties out', 'E7F4EC', '16794A'],
  ['Rejected', 'FDEEEC', 'C0362C'], ['Exception', 'FDEEEC', 'C0362C'],
  ['Pending approval', 'FCF4E2', '9A6200'], ['Review', 'FCF4E2', '9A6200'], ['Not yet issued', 'FCF4E2', '9A6200'], ['Difference', 'FCF4E2', '9A6200'], ['Usage not determinable', 'FCF4E2', '9A6200'], ['Configuration fix', 'FCF4E2', '9A6200'],
];
const xlSerial = (y: number, mo: number, d: number, h = 0, mi = 0) => (Date.UTC(y, mo - 1, d, h, mi) - Date.UTC(1899, 11, 30)) / 864e5;
/** "2026-10-31" → a real Excel date. Anything else passes through unchanged. */
function xlDate(s?: string | null): Cell {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? { v: xlSerial(+m[1], +m[2], +m[3]), z: FMT.date } : s;
}
/** ISO timestamp → a real Excel date-time in the reviewer's local time. */
function xlWhen(iso?: string | null): Cell {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(+d) ? iso : { v: xlSerial(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()), z: FMT.datetime };
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

// ------------------------------------------------------------------------------------------- sheet builder
interface Extra { cells: Cell[]; kind: 'total' | 'sub' | 'check' }
interface SheetOpts {
  fmt?: Record<number, Fmt>;
  /** Columns kept in view when scrolling right (the header row is always frozen). */
  freezeCols?: number;
  /** Rows under the table — totals and checks, usually formulas. `first`/`last` are the 1-based data rows; `L` gives a column letter. */
  after?: (a: { first: number; last: number; L: (c: number) => string; rng: (c: number) => string }) => Extra[];
  portrait?: boolean;
  /** No table header styling, filter, freeze or repeated title row (the Summary and Notes sheets). */
  plain?: boolean;
}
interface Meta { freezeRows: number; freezeCols: number; portrait: boolean; printTitles: boolean }
const META = new WeakMap<XLSXT.WorkSheet, Meta>();
const enc = (r: number, c: number) => xl().utils.encode_cell({ r, c });

function sheet(rows: Cell[][], widths: number[], moneyCols: number[] = [], o: SheetOpts = {}) {
  const n = rows.length; // header + data rows
  const L = (c: number) => xl().utils.encode_col(c);
  const extra = o.after ? o.after({ first: 2, last: n, L, rng: (c) => `${L(c)}2:${L(c)}${n}` }) : [];
  const all: Cell[][] = [...rows, ...extra.map((e) => e.cells)];
  const ncol = Math.max(widths.length, ...all.map((r) => r.length));
  const ws = xl().utils.aoa_to_sheet(all.map((r) => r.map((c) => (c !== null && typeof c === 'object' ? null : c))));
  all.forEach((r, ri) => r.forEach((c, ci) => {
    if (c === null || typeof c !== 'object') return;
    ws[enc(ri, ci)] = { t: typeof c.v === 'number' ? 'n' : 's', v: c.v, ...(c.f ? { f: c.f } : {}), ...(c.z ? { z: c.z } : {}), ...(c.link ? { l: { Target: c.link } } : {}) };
  }));
  ws['!ref'] = xl().utils.encode_range({ s: { r: 0, c: 0 }, e: { r: all.length - 1, c: ncol - 1 } });
  ws['!cols'] = widths.map((w) => ({ wch: w }));
  const fmtOf = (c: number): Fmt | undefined => (moneyCols.includes(c) ? 'money' : o.fmt?.[c]);

  // header
  if (!o.plain) for (let c = 0; c < ncol; c++) { const h = ws[enc(0, c)]; if (h) h.s = HEAD; }
  // body: top-aligned, formatted, wrapped, status fills; row heights sized to wrapped text
  const rowsH: { hpt: number }[] = [];
  const lines = (text: string, w: number) => text.split('\n').reduce((s, part) => s + Math.max(1, Math.ceil(part.length / Math.max(4, w * 1.1))), 0);
  for (let r = o.plain ? 0 : 1; r < n; r++) {
    let tall = 1;
    for (let c = 0; c < ncol; c++) {
      const cell = ws[enc(r, c)];
      if (!cell) continue;
      const f = fmtOf(c);
      const wrap = f === 'wrap' || (typeof cell.v === 'string' && cell.v.length > (widths[c] ?? 10) * 1.1 && f !== 'status');
      if (typeof cell.v === 'number' && f && FMT[f] && !cell.z) cell.z = FMT[f];
      const st = f === 'status' && typeof cell.v === 'string' ? STATUS.find(([k]) => (cell.v as string).startsWith(k)) : undefined;
      cell.s = { ...(cell.s ?? {}), alignment: { vertical: 'top', ...(wrap ? { wrapText: true } : {}) }, ...(st ? { fill: { fgColor: { rgb: st[1] } }, font: { color: { rgb: st[2] }, bold: true } } : {}) };
      if (cell.l) cell.s = { ...cell.s, font: { color: { rgb: C.brand }, underline: true } };
      if (wrap && typeof cell.v === 'string') tall = Math.max(tall, lines(cell.v, widths[c] ?? 10));
    }
    if (tall > 1) rowsH[r] = { hpt: Math.min(409, 15 * tall) };
  }
  if (!o.plain) {
    const headLines = Math.max(1, ...Array.from({ length: ncol }, (_, c) => { const h = ws[enc(0, c)]; return h ? lines(String(h.v), widths[c] ?? 10) : 1; }));
    rowsH[0] = { hpt: Math.max(20, 15 * headLines + 4) };
  }
  // totals and checks: bold, rule above; a total also gets the accountant's double underline
  extra.forEach((e, i) => {
    const r = n + i;
    for (let c = 0; c < ncol; c++) {
      const cell = ws[enc(r, c)];
      if (!cell) continue; // empty cells stay empty so the label can run across them
      const num = typeof cell.v === 'number';
      if (num && !cell.z) cell.z = FMT[fmtOf(c) ?? 'money'] ?? FMT.money;
      cell.s = {
        font: { bold: e.kind !== 'check', italic: e.kind === 'check', color: { rgb: e.kind === 'check' ? C.ink3 : '000000' } },
        alignment: { vertical: 'top' },
        // accountant's convention: single rule above, double rule below a total — on the amounts only
        border: !num ? {} : e.kind === 'total' ? { top: { style: 'thin', color: { rgb: '000000' } }, bottom: { style: 'double', color: { rgb: '000000' } } } : e.kind === 'sub' ? { top: { style: 'thin', color: { rgb: C.line } } } : {},
      };
    }
  });
  ws['!rows'] = rowsH;
  if (!o.plain) ws['!autofilter'] = { ref: xl().utils.encode_range({ s: { r: 0, c: 0 }, e: { r: n - 1, c: ncol - 1 } }) };
  ws['!margins'] = { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 };
  META.set(ws, { freezeRows: o.plain ? 0 : 1, freezeCols: o.freezeCols ?? 0, portrait: !!o.portrait, printTitles: !o.plain });
  return ws;
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Write the workbook, then add what the writer cannot: frozen panes, fit-to-width page setup, footer and print titles. */
function writeBook(wb: XLSXT.WorkBook, filename: string, footer: string) {
  const raw = xl().write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  interface ZipEntry { content: Uint8Array | number[]; size: number }
  const zip = xl().CFB.read(new Uint8Array(raw), { type: 'array' }) as { FullPaths: string[]; FileIndex: ZipEntry[] };
  const entry = (p: string) => { const i = zip.FullPaths.findIndex((x) => x.endsWith(p)); return i < 0 ? null : zip.FileIndex[i]; };
  const read = (e: ZipEntry) => new TextDecoder().decode(new Uint8Array(e.content));
  const write = (e: ZipEntry, s: string) => { const b = new TextEncoder().encode(s); e.content = b; e.size = b.length; };
  const names: string[] = [];
  wb.SheetNames.forEach((name, i) => {
    const m = META.get(wb.Sheets[name]);
    const e = entry(`xl/worksheets/sheet${i + 1}.xml`);
    if (!m || !e) return;
    let x = read(e);
    x = /<sheetPr[\s>/]/.test(x)
      ? x.replace(/<sheetPr([^>]*)\/>/, '<sheetPr$1><pageSetUpPr fitToPage="1"/></sheetPr>').replace(/<sheetPr([^>/]*)>(?!<pageSetUpPr)/, '<sheetPr$1><pageSetUpPr fitToPage="1"/>')
      : x.replace(/(<worksheet[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    if (m.freezeRows || m.freezeCols) {
      const tl = enc(m.freezeRows, m.freezeCols);
      const pane = m.freezeCols ? (m.freezeRows ? 'bottomRight' : 'topRight') : 'bottomLeft';
      const at = `${m.freezeCols ? ` xSplit="${m.freezeCols}"` : ''}${m.freezeRows ? ` ySplit="${m.freezeRows}"` : ''} topLeftCell="${tl}" activePane="${pane}" state="frozen"`;
      x = x.replace(/<sheetView([^>]*)\/>/, `<sheetView$1><pane${at}/><selection pane="${pane}" activeCell="${tl}" sqref="${tl}"/></sheetView>`);
    }
    x = x.replace(/(<pageMargins[^>]*\/>)/, `$1<pageSetup orientation="${m.portrait ? 'portrait' : 'landscape'}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>${xmlEsc(`&L&A&C${footer}&RPage &P of &N`)}</oddFooter></headerFooter>`);
    write(e, x);
    if (m.printTitles) names.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${xmlEsc(name.replace(/'/g, "''"))}'!$1:$1</definedName>`);
  });
  const w = entry('xl/workbook.xml');
  if (w && names.length) {
    const x = read(w);
    write(w, x.includes('</definedNames>') ? x.replace('</definedNames>', `${names.join('')}</definedNames>`) : x.replace('</sheets>', `</sheets><definedNames>${names.join('')}</definedNames>`));
  }
  const out = xl().CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }) as Uint8Array;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([new Uint8Array(out)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = filename;
  a.click();
}

// ------------------------------------------------------------------------------------------- workpaper
export function exportWorkpaper(ctx: Ctx): void {
  if (!XLSX) { withXlsx(() => exportWorkpaper(ctx)); return; }
  const { r, decisions } = ctx;
  const M = r.month.label;
  const wb = xl().utils.book_new();
  const t = r.totals;
  const need = r.findings.filter((f) => f.billingDocIds.length || f.jeIds.length);
  const count = (s: string) => need.filter((f) => approvalStatus(decisions[f.id]) === s).length;
  const decided = need.map((f) => decisions[f.id]).filter((d): d is Decision => !!d && (d.status === 'approved' || d.status === 'rejected'));
  const lastDecision = decided.sort((a, b) => b.at.localeCompare(a.at))[0];
  const cleared = r.journalEntries.filter((j) => decisions[j.findingId]?.status === 'approved').length;
  const lastDay = new Date(Date.parse(r.month.end) - 86_400_000).toISOString().slice(0, 10);

  const TABS: [string, string][] = [
    ['Reconciliation', 'Every customer: platform, usage and revenue, should vs. actual, with totals'],
    ['Findings', 'Each finding with its impact, root cause, evidence and Controller decision'],
    ['Journal entries', `Proposed ${M} entries with approval status; debits = credits check`],
    ['Billing documents', `Supplemental invoices and credit notes to issue in ${r.month.nextLabel}, with status`],
    ['Roll-forward', `Opening → ${M} activity → proposed close, by customer and account`],
    ['Controls', 'Data and control checks run before any finding is trusted'],
    ['Contract terms', 'Every contract term used, with its source document and line'],
    ['Follow-ups', 'Items for next month and the next billing run'],
    ['Tasks', 'Team actions and who completed them'],
  ];
  const summary: Cell[][] = [
    [`RelayCloud — ${r.month.longLabel} Billing Review`],
    ['Workpaper prepared by Tieout. Amounts in USD; negatives in parentheses; Δ = should − actual.'],
    [],
    ['Purpose', `Recompute what should have been billed for ${M} service from the executed contracts and validated usage, compare it with Stripe billing and NetSuite revenue, and propose corrections for Controller approval.`],
    ['Period', `${r.month.longLabel} (${fmtDate(r.month.start).replace(/, \d{4}$/, '')} – ${fmtDate(lastDay)}) · GL period ${r.month.glPeriod}`],
    ['Close cutoff', `${fmtDateTime(r.config.closeCutoff)} MT`],
    ['Source', ctx.sourceLabel],
    ['Prepared by', `Tieout (automated) · generated ${when(new Date().toISOString())}`],
    ['Reviewed by', lastDecision ? `${lastDecision.by} · last decision ${when(lastDecision.at)}${count('Pending approval') ? ` · ${count('Pending approval')} still pending` : ''}` : `Pending — ${need.length} corrections awaiting Controller approval`],
    ['Independent recalculation', ctx.independent ? (ctx.independent.mismatches.length ? `${ctx.independent.mismatches.length} differences` : `Agrees on ${ctx.independent.checked} values ($0.00 difference)`) : 'Not run'],
    [],
    ['Results', 'Amount'],
    [`Underbilled (${M} service)`, usd(t.underbilledCents)],
    [`Overbilled (${M} service)`, usd(t.overbilledCents)],
    [`${M} usage revenue adjustment`, usd(t.usageRevenueAdjCents)],
    [`${M} platform revenue adjustment`, usd(t.platformRevenueAdjCents)],
    ['Contract asset reclass (incremental)', usd(t.contractAssetReclassCents)],
    ['Unverified usage, max (not in totals)', usd(t.conditionalMaxCents)],
    ['Later-service follow-ups (not in totals)', usd(t.laterServiceCents)],
    [],
    ['Approvals', ''],
    ['Controller decisions', `${count('Approved')} approved · ${count('Rejected')} rejected · ${count('Pending approval')} pending, of ${need.length} corrections`],
    ['Entries cleared to post', `${cleared} of ${r.journalEntries.length} — only these go in the NetSuite import file`],
    [],
    ['Tab', 'What it shows'],
    ...TABS.map(([tab, what]) => [{ v: tab, link: `#'${tab}'!A1` }, what] as Cell[]),
  ];
  // three columns: label | amount | (text values span B:C), so amounts sit next to their labels
  const sws = sheet(summary, [42, 16, 82], [], { plain: true, portrait: true });
  const merges: XLSXT.Range[] = [];
  const hpt: { hpt: number }[] = [{ hpt: 24 }, { hpt: 16 }];
  summary.forEach((row, ri) => {
    const head = ['Results', 'Approvals', 'Tab'].includes(row[0] as string);
    if (head) for (let c = 0; c < 3; c++) { const cell = sws[enc(ri, c)] ?? (sws[enc(ri, c)] = { t: 's', v: '' }); cell.s = HEAD; }
    else if (ri >= 3 && ri <= 9) { const k = sws[enc(ri, 0)]; if (k) k.s = { font: { bold: true }, alignment: { vertical: 'top' } }; }
    if (ri >= 3 && typeof row[1] === 'string' && row[0] !== 'Results') {
      merges.push({ s: { r: ri, c: 1 }, e: { r: ri, c: 2 } });
      const v = sws[enc(ri, 1)]; if (v && !head) v.s = { alignment: { vertical: 'top', wrapText: true } };
      if (ri > 1) hpt[ri] = { hpt: 15 * Math.max(1, Math.ceil(row[1].length / 105)) };
    }
    if (typeof row[1] === 'number') { const v = sws[enc(ri, 1)]; v.z = FMT.money; v.s = { alignment: { vertical: 'top' } }; }
  });
  sws['!merges'] = merges;
  sws['!rows'] = hpt;
  sws[enc(0, 0)].s = { font: { bold: true, sz: 15 } };
  sws[enc(1, 0)].s = { font: { italic: true, color: { rgb: C.ink3 } } };
  xl().utils.book_append_sheet(wb, sws, 'Summary');

  const recon = r.customers.map((c) => {
    const cmp = c.platform.comparisons.filter((x) => !x.expected.laterService);
    const pe = cmp.reduce((s, x) => s + x.expected.cents, 0) + c.platform.additionalCharges.reduce((s, x) => s + x.cents, 0);
    const pa = cmp.reduce((s, x) => s + (x.actual?.cents ?? 0), 0) + c.platform.additionalCharges.reduce((s, x) => s + x.billedCents, 0);
    return [c.name, c.nsId, c.contractId, c.order.billingFrequency.value === 'annual' ? 'Annual prepaid' : 'Monthly', usd(pe), usd(pa), usd(pe - pa), c.usage.determinable ? c.usage.units : 'Not determinable', c.usage.allowance.value, c.usage.rateMicros / 1e6, usd(c.usage.expectedNetCents), usd(c.usage.actualNetCents), usd(c.usage.billingDiffCents), usd(c.usage.accrualCents), usd(c.usage.accrualDiffCents), usd(c.revenue.expectedCents), usd(c.revenue.bookedCents), usd(c.revenue.adjCents), usd(c.contractAsset.reclassCents)] as Cell[];
  });
  const reconMoney = [4, 5, 6, 10, 11, 12, 13, 14, 15, 16, 17, 18];
  xl().utils.book_append_sheet(wb, sheet([
    ['Customer', 'NetSuite ID', 'Contract', 'Billing', 'Platform should bill', 'Platform billed', 'Platform Δ', 'Runs', 'Allowance', 'Rate', 'Usage should bill (net)', 'Usage billed (net)', 'Usage Δ', 'Usage accrual booked', 'Usage rev adj', 'Platform rev should be', 'Platform rev booked', 'Platform rev adj', 'Contract asset reclass'],
    ...recon,
  ], [30, 11, 12, 13, 14, 14, 12, 16, 10, 8, 14, 14, 12, 14, 12, 14, 14, 12, 12], reconMoney, {
    fmt: { 7: 'int', 8: 'int', 9: 'rate' }, freezeCols: 1,
    after: ({ rng }) => [{ kind: 'total', cells: Array.from({ length: 19 }, (_, c) => c === 0 ? 'Total' : reconMoney.includes(c) ? { v: Math.round(recon.reduce((s, row) => s + (row[c] as number), 0) * 100) / 100, f: `SUM(${rng(c)})` } : null) }],
  }), 'Reconciliation');

  xl().utils.book_append_sheet(wb, sheet([
    ['ID', 'Customer', 'Service period', 'Classification', 'Action type', 'Priority', 'Title', 'Billing impact', `${M} revenue impact`, 'Conditional max', 'Summary', 'Root cause', 'Books note', 'Actions', 'Evidence', 'Controller decision'],
    ...r.findings.map((f) => [f.id, f.customer?.name ?? 'Unverified workspace', f.servicePeriod, f.classification === 'valid' ? 'Valid — no action' : f.classification === 'needs_info' ? 'Needs information' : cap(f.classification), f.kind, cap(f.priority), f.title, usd(f.billingImpactCents), usd(f.revenueImpactCents), f.conditional ? usd(f.conditional.maxCents) : null, f.summary, f.rootCause, f.booksNote, f.actions.map((a) => `[${a.team}] ${a.action}`).join('\n'), f.evidence.map((e) => `${e.label}: ${e.source.file} ${e.source.ref}`).join('\n'), (f.billingDocIds.length || f.jeIds.length) ? `${approvalStatus(decisions[f.id])}${decisions[f.id] ? ` by ${decisions[f.id].by}, ${when(decisions[f.id].at)}` : ''}${decisions[f.id]?.note ? ` — ${decisions[f.id].note}` : ''}` : f.classification === 'valid' ? 'Not required (no action)' : 'Not required (waiting on information)'] as Cell[]),
  ], [7, 26, 16, 16, 24, 9, 40, 13, 13, 13, 60, 50, 50, 60, 60, 30], [7, 8, 9], {
    fmt: { 6: 'wrap', 10: 'wrap', 11: 'wrap', 12: 'wrap', 13: 'wrap', 14: 'wrap', 15: 'status' }, freezeCols: 2,
  }), 'Findings');

  const jeRows = r.journalEntries.flatMap((j) => j.lines.map((l) => [j.id, j.findingId, j.customer.name, j.customer.nsId, j.postingPeriod, xlDate(j.date), l.account, l.accountName, l.debitCents ? usd(l.debitCents) : null, l.creditCents ? usd(l.creditCents) : null, l.memo, j.memo, j.calc, approvalStatus(decisions[j.findingId]), decisions[j.findingId]?.by ?? null, xlWhen(decisions[j.findingId]?.at), decisions[j.findingId]?.note ?? null] as Cell[]));
  const sumCol = (c: number, onlyApproved = false) => Math.round(jeRows.filter((x) => !onlyApproved || x[13] === 'Approved').reduce((s, x) => s + ((x[c] as number | null) ?? 0), 0) * 100) / 100;
  xl().utils.book_append_sheet(wb, sheet([
    ['Entry', 'Finding', 'Customer', 'NetSuite ID', 'Posting period', 'Date', 'Account', 'Account name', 'Debit', 'Credit', 'Line memo', 'Entry memo', 'Calculation', 'Status', 'Decided by', 'Decided at', 'Controller note'],
    ...jeRows,
  ], [14, 8, 26, 11, 10, 13, 9, 26, 13, 13, 34, 40, 60, 17, 24, 20, 30], [8, 9], {
    fmt: { 5: 'date', 10: 'wrap', 11: 'wrap', 12: 'wrap', 13: 'status', 15: 'datetime', 16: 'wrap' }, freezeCols: 3,
    after: ({ rng, L, last }) => {
      const t = last + 1; // total row (1-based)
      const row = (label: string, d: Cell, c: Cell, kind: Extra['kind']): Extra => ({ kind, cells: [label, null, null, null, null, null, null, null, d, c] });
      return [
        row('Total', { v: sumCol(8), f: `SUM(${rng(8)})` }, { v: sumCol(9), f: `SUM(${rng(9)})` }, 'total'),
        row('Check: debits − credits (must be 0.00)', { v: Math.round((sumCol(8) - sumCol(9)) * 100) / 100, f: `${L(8)}${t}-${L(9)}${t}` }, null, 'check'),
        row('Approved to post', { v: sumCol(8, true), f: `SUMIF(${rng(13)},"Approved",${rng(8)})` }, { v: sumCol(9, true), f: `SUMIF(${rng(13)},"Approved",${rng(9)})` }, 'sub'),
      ];
    },
  }), 'Journal entries');

  const docs = r.billingDocs.map((d) => [d.id, d.findingId, d.type, d.customer.name, d.against, d.servicePeriod, usd(d.amountCents), d.issue, d.description, d.postingNote, approvalStatus(decisions[d.findingId])] as Cell[]);
  const docSum = (type: string) => Math.round(docs.filter((x) => x[2] === type).reduce((s, x) => s + (x[6] as number), 0) * 100) / 100;
  xl().utils.book_append_sheet(wb, sheet([
    ['Doc', 'Finding', 'Type', 'Customer', 'Against', 'Service period', 'Amount', 'Issue', 'Description', 'Posting when issued', 'Status'],
    ...docs,
  ], [8, 8, 20, 26, 26, 22, 13, 24, 44, 44, 17], [6], {
    fmt: { 4: 'wrap', 8: 'wrap', 9: 'wrap', 10: 'status' },
    after: ({ rng }) => ['Supplemental invoice', 'Credit note'].map((type, i) => ({ kind: i ? 'total' : 'sub', cells: [`Total ${type.toLowerCase()}s`, null, null, null, null, null, { v: docSum(type), f: `SUMIF(${rng(2)},"${type}",${rng(6)})` }] })),
  }), 'Billing documents');

  xl().utils.book_append_sheet(wb, sheet([
    ['Customer', 'Account', 'Account name', 'Opening', `${M} activity`, 'Booked close', 'Proposed adjustment', 'Proposed close'],
    ...r.customers.flatMap((c) => c.roll.map((a) => [c.name, a.account, ACCT_NAME[a.account], usd(a.opening), usd(a.activity.reduce((s, x) => s + x.cents, 0)), usd(a.bookedClose), usd(a.proposedAdj), usd(a.proposedClose)] as Cell[])),
  ], [30, 9, 28, 14, 14, 14, 14, 14], [3, 4, 5, 6, 7], { freezeCols: 1, portrait: true }), 'Roll-forward');

  const ctlLabel: Record<string, string> = { pass: 'Pass', warn: 'Review', fail: 'Exception', info: 'Info' };
  xl().utils.book_append_sheet(wb, sheet([
    ['Control', 'Area', 'Name', 'Status', 'Detail', 'Items'],
    ...r.controls.map((c) => [c.id, c.area, c.name, ctlLabel[c.status] ?? c.status, c.detail, (c.items ?? []).join('\n')] as Cell[]),
  ], [9, 12, 44, 12, 70, 70], [], { fmt: { 2: 'wrap', 3: 'status', 4: 'wrap', 5: 'wrap' }, freezeCols: 1 }), 'Controls');

  const reviewed = (key: string) => { const d = decisions[key]; return d ? `${d.by}, ${when(d.at)}` : 'Not reviewed'; };
  xl().utils.book_append_sheet(wb, sheet([
    ['Document', 'Customer', 'Contract', 'Term', 'Value', 'Source file', 'Source line ref', 'Source text', 'Reviewer'],
    ...r.customers.flatMap((c) => {
      const o = c.order;
      const rows: Cell[][] = ([
        ['Service start', xlDate(o.serviceStart.value), o.serviceStart.source], ['Service end (exclusive)', xlDate(o.serviceEndExclusive.value), o.serviceEndExclusive.source],
        ['Platform fee', `$${usd(o.platformFeeCents.value).toLocaleString('en-US', { minimumFractionDigits: 2 })} / ${o.platformFeeUnit}`, o.platformFeeCents.source], ['First platform invoice', xlDate(o.firstPlatformInvoice.value), o.firstPlatformInvoice.source],
        ['Included runs / month', { v: o.includedRuns.value, z: FMT.int }, o.includedRuns.source], ['Overage rate', { v: o.overageRateMicros.value / 1e6, z: FMT.rate }, o.overageRateMicros.source],
      ] as [string, Cell, { file: string; ref: string; text?: string }][]).map(([k, v, s]) => [o.documentId.value, c.name, c.contractId, k, v, s.file, s.ref, s.text ?? '', reviewed(`term:${o.documentId.value}`)]);
      for (const a of c.amendments) for (const ch of a.doc.changes) rows.push([a.doc.documentId.value, c.name, c.contractId, ch.term, `${ch.previous} → ${ch.amended}`, ch.source.file, ch.source.ref, ch.source.text ?? '', reviewed(`term:${a.doc.documentId.value}`)]);
      return rows;
    }),
  ], [16, 26, 12, 22, 22, 26, 12, 60, 32], [], { fmt: { 7: 'wrap' }, freezeCols: 2 }), 'Contract terms');

  xl().utils.book_append_sheet(wb, sheet([
    ['ID', 'Customer', 'Period', 'Team', 'Title', 'Detail', 'Amount'],
    ...r.followUps.map((f) => [f.id, f.customer, f.period, f.team, f.title, f.detail, f.amountCents ? usd(f.amountCents) : null] as Cell[]),
    ...r.nextRun.map((x) => [x.id, x.customer, 'Next run', 'Billing', x.expectation, x.status, null] as Cell[]),
  ], [8, 26, 14, 18, 50, 70, 13], [6], { fmt: { 4: 'wrap', 5: 'wrap' }, freezeCols: 2 }), 'Follow-ups');

  xl().utils.book_append_sheet(wb, sheet([
    ['Finding', 'Customer', 'Team', 'Task', 'Correction status', 'Task status', 'Done by', 'Done at'],
    ...r.findings.filter((f) => f.classification !== 'valid').flatMap((f) => f.actions.map((a, i) => {
      const d = decisions[`task:${f.id}:${i}`];
      return [f.id, f.customer?.name ?? 'Unverified workspace', a.team, a.action, (f.billingDocIds.length || f.jeIds.length) ? approvalStatus(decisions[f.id]) : 'Not required', d ? 'Done' : 'Open', d?.by ?? null, xlWhen(d?.at)] as Cell[];
    })),
  ], [9, 26, 20, 70, 17, 11, 24, 20], [], { fmt: { 3: 'wrap', 4: 'status', 5: 'status', 7: 'datetime' }, freezeCols: 2 }), 'Tasks');

  writeBook(wb, `Tieout_Billing_Review_${r.month.ym}.xlsx`, `RelayCloud · ${r.month.longLabel} billing review`);
}

/** NetSuite import file: approved entries only — pending and rejected entries are never in a file that can be posted.
 *  The approval is written into the entry memo so it travels into NetSuite. Returns the number of entries exported. */
export function downloadJECsv(r: ReviewResult, decisions: Decisions): number {
  const ok = r.journalEntries.filter((j) => decisions[j.findingId]?.status === 'approved');
  if (!ok.length) return 0;
  const rows = [['External ID', 'Date', 'Posting Period', 'Account', 'Debit', 'Credit', 'Customer Internal ID', 'Memo', 'Line Memo']];
  for (const j of ok) {
    const d = decisions[j.findingId];
    const memo = `${j.memo} | Approved by ${d.by}, ${when(d.at)}`;
    for (const l of j.lines) rows.push([j.id, j.date, j.postingPeriod, l.account, l.debitCents ? usd(l.debitCents).toFixed(2) : '', l.creditCents ? usd(l.creditCents).toFixed(2) : '', j.customer.nsId, memo, l.memo]);
  }
  const csv = rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `Tieout_Approved_JEs_${r.month.ym}.csv`;
  a.click();
  return ok.length;
}

/** Customers page: the full reconciliation (all customers, all columns) as its own .xlsx, with a totals row and a notes sheet. */
export function exportReconciliation(r: ReviewResult): void {
  if (!XLSX) { withXlsx(() => exportReconciliation(r)); return; }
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
    return [c.name, c.nsId, c.stripeId, c.contractId, c.order.billingFrequency.value === 'annual' ? 'Annual prepaid' : 'Monthly', usd(pe), usd(pa), usd(pe - pa), c.usage.determinable ? c.usage.units : 'Not determinable', c.usage.allowance.value, c.usage.rateMicros / 1e6, usd(c.usage.expectedNetCents), usd(c.usage.actualNetCents), usd(c.usage.billingDiffCents), usd(re), usd(rb), usd(re - rb), status, f ? `${f.id} ${f.label}` : ''] as Cell[];
  });
  const money = [5, 6, 7, 11, 12, 13, 14, 15, 16];
  const sum = (i: number) => Math.round(rows.reduce((s, x) => s + (x[i] as number), 0) * 100) / 100;
  const wb = xl().utils.book_new();
  xl().utils.book_append_sheet(wb, sheet([head, ...rows], [30, 11, 18, 11, 14, 14, 14, 12, 16, 10, 9, 14, 14, 12, 14, 14, 12, 20, 34], money, {
    fmt: { 8: 'int', 9: 'int', 10: 'rate', 17: 'status' }, freezeCols: 1,
    after: ({ rng }) => [{ kind: 'total', cells: head.map((_, c) => c === 0 ? 'Total' : money.includes(c) ? { v: sum(c), f: `SUM(${rng(c)})` } : null) }],
  }), `${M} reconciliation`);
  xl().utils.book_append_sheet(wb, sheet([
    ['Note'],
    [`Review month: ${r.month.longLabel}. Close cutoff ${fmtDateTime(r.config.closeCutoff)} MT.`],
    ['Δ = should − actual (positive = underbilled / revenue understated). Negatives in parentheses.'],
    [`Platform compares the invoices whose billing period covers ${M}, plus any additional ${M}-service charge an amendment requires.`],
    ['Usage = validated runs across verified product accounts − calendar-month allowance (prorated or day-weighted, rounded once half up) × contract rate, net of Controller-approved concessions.'],
    [`Revenue = platform (actual service days / 365, upgrade increments separate) + usage accrual; compared with NetSuite 4000/4010 for ${r.month.glPeriod}.`],
    ['Usage on unverified workspaces is excluded from every customer row.'],
  ], [140], [], { fmt: { 0: 'wrap' }, portrait: true, plain: true }), 'Notes');
  wb.Sheets.Notes[enc(0, 0)].s = HEAD;
  writeBook(wb, `Tieout_Reconciliation_${r.month.ym}.xlsx`, `RelayCloud · ${r.month.longLabel} reconciliation`);
}
