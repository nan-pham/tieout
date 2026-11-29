// Deterministic term extraction from executed order forms and amendments.
// Every extracted value keeps the exact PDF line it came from so a reviewer can check it.
import type { PdfText, SourceRef, Term } from './types';
import { addMonths, dollarsToCents, dollarsToMicros, monthIndex, parseLongDate } from './util';

interface Line { page: number; line: number; text: string }

function flatten(pdf: PdfText): Line[] {
  const out: Line[] = [];
  pdf.pages.forEach((p, pi) => p.forEach((t, li) => out.push({ page: pi + 1, line: li + 1, text: t })));
  return out;
}
const cols = (t: string) => t.trim().split(/\s{3,}/).map((s) => s.trim()).filter(Boolean);
const src = (file: string, l: Line): SourceRef => ({ file, ref: `p${l.page}:L${l.line}`, text: l.text.trim().replace(/\s{3,}/g, '   ') });

class Reader {
  lines: Line[];
  constructor(public file: string, pdf: PdfText) { this.lines = flatten(pdf).filter((l) => l.text.trim() !== ''); }
  find(re: RegExp, from = 0): { l: Line; m: RegExpExecArray; i: number } | null {
    for (let i = from; i < this.lines.length; i++) {
      const m = re.exec(this.lines[i].text);
      if (m) return { l: this.lines[i], m, i };
    }
    return null;
  }
  must(re: RegExp, what: string, from = 0) {
    const r = this.find(re, from);
    if (!r) throw new ExtractionError(this.file, what);
    return r;
  }
  /** search a sentence that may wrap across lines; returns the first line of the match */
  sentence(re: RegExp): { m: RegExpExecArray; l: Line } | null {
    for (let i = 0; i < this.lines.length; i++) {
      const joined = this.lines.slice(i, i + 3).map((l) => l.text.trim()).join(' ');
      const m = re.exec(joined);
      if (m && m.index < this.lines[i].text.trim().length) return { m, l: this.lines[i] };
    }
    return null;
  }
  t<T>(value: T, l: Line): Term<T> { return { value, source: src(this.file, l) }; }
}

export class ExtractionError extends Error {
  constructor(public file: string, public what: string) { super(`${file}: could not find ${what}`); }
}

export interface OrderForm {
  kind: 'order_form';
  file: string;
  documentId: Term<string>;
  contractId: Term<string>;
  executed: Term<string>;
  customerName: Term<string>;
  serviceStart: Term<string>;
  serviceEndInclusive: Term<string>;
  serviceEndExclusive: Term<string>;
  billingFrequency: Term<'annual' | 'monthly'>;
  platformFeeCents: Term<number>;
  platformFeeUnit: 'year' | 'month';
  annualPlatformCents: number;
  firstPlatformInvoice: Term<string>;
  billingAnchorDay: number;
  overageRateMicros: Term<number>;
  includedRuns: Term<number>;
  paymentTerms: Term<string>;
}

export interface AmendmentChange { term: string; previous: string; amended: string; source: SourceRef }
export interface Amendment {
  kind: 'amendment';
  file: string;
  documentId: Term<string>;
  contractId: Term<string>;
  executed: Term<string>;
  customerName: Term<string>;
  originalOrder: Term<string>;
  effectiveFrom: Term<string>;
  termEndInclusive: Term<string>;
  changes: AmendmentChange[];
  includedRuns?: Term<{ from: number; to: number }>;
  overageRateMicros?: Term<{ from: number; to: number }>;
  annualPlatformCents?: Term<{ from: number; to: number }>;
  monthlyInvoice?: Term<{ fromCents: number; toCents: number; fromDate: string }>;
  catchUp?: Term<{ serviceMonth: string; cents: number; label: string }>;
  /** changed terms the review does not apply (not one of the recognised terms above) — surfaced by control CON-3 */
  unapplied: AmendmentChange[];
  clauses: Term<string>[];
}

export function parseOrderForm(file: string, pdf: PdfText): OrderForm {
  const r = new Reader(file, pdf);
  const doc = r.must(/\b(OF-\d{4}-\d+)\b/, 'document number');
  const ct = r.must(/Contract (CT-\d+)\s*\|\s*Executed\s+(.+)$/, 'contract id');
  const cust = r.must(/CUSTOMER \/ BILL TO/, 'customer header');
  const custLine = r.lines[cust.i + 1];
  const svc = r.must(/SERVICE START/, 'service term header');
  const svcLine = r.lines[svc.i + 1];
  const [start, end, billing, payment] = cols(svcLine.text);
  const plat = r.must(/^\s*RelayCloud Platform\s{3,}/, 'platform fee line');
  const fee = /\$([\d,]+\.\d{2})\s*\/\s*(year|month)/.exec(plat.l.text);
  if (!fee) throw new ExtractionError(file, 'platform fee amount');
  const wr = r.must(/^\s*Workflow runs\s{3,}.*\$([\d.]+)\s*\/\s*excess run/, 'overage rate');
  const inc = r.must(/([\d,]+) included runs per calendar month/, 'included runs', wr.i);
  const firstInv = r.sentence(/Platform fees are invoiced (?:in full on|on the \d+\w* of each month, beginning) ([A-Za-z]+ \d{1,2}, \d{4})/);
  if (!firstInv) throw new ExtractionError(file, 'platform invoicing sentence');
  const endEx = r.sentence(/ends at 00:00 [A-Za-z/_]+ on ([A-Za-z]+ \d{1,2}, \d{4})/);
  if (!endEx) throw new ExtractionError(file, 'end-exclusive boundary');
  const freq = /annual/i.test(billing) ? 'annual' : 'monthly';
  const feeCents = dollarsToCents(fee[1]);
  const unit = fee[2] as 'year' | 'month';
  const firstInvoiceIso = parseLongDate(firstInv.m[1]);
  return {
    kind: 'order_form', file,
    documentId: r.t(doc.m[1], doc.l),
    contractId: r.t(ct.m[1], ct.l),
    executed: r.t(parseLongDate(ct.m[2]), ct.l),
    customerName: r.t(cols(custLine.text)[0], custLine),
    serviceStart: r.t(parseLongDate(start), svcLine),
    serviceEndInclusive: r.t(parseLongDate(end), svcLine),
    serviceEndExclusive: r.t(parseLongDate(endEx.m[1]), endEx.l),
    billingFrequency: r.t(freq, svcLine),
    platformFeeCents: r.t(feeCents, plat.l),
    platformFeeUnit: unit,
    annualPlatformCents: unit === 'year' ? feeCents : feeCents * 12,
    firstPlatformInvoice: r.t(firstInvoiceIso, firstInv.l),
    billingAnchorDay: Number(firstInvoiceIso.slice(8, 10)),
    overageRateMicros: r.t(dollarsToMicros(wr.m[1]), wr.l),
    includedRuns: r.t(Number(inc.m[1].replace(/,/g, '')), inc.l),
    paymentTerms: r.t(payment, svcLine),
  };
}

export function parseAmendment(file: string, pdf: PdfText): Amendment {
  const r = new Reader(file, pdf);
  const doc = r.must(/\b(AM-OF-\d{4}-\d+)\b/, 'document number');
  const ct = r.must(/Contract (CT-\d+)\s*\|\s*Executed\s+(.+)$/, 'contract id');
  const cust = r.must(/CUSTOMER \/ BILL TO/, 'customer header');
  const custLine = r.lines[cust.i + 1];
  const scope = r.must(/ORIGINAL ORDER/, 'amendment scope header');
  const scopeLine = r.lines[scope.i + 1];
  const [orig, eff, termEnd] = cols(scopeLine.text);
  const effIso = parseLongDate(eff);
  const head = r.must(/^\s*TERM\s{3,}PREVIOUS\s{3,}AMENDED/, 'changes table');
  const stop = r.must(/^\s*04\s{2,}/, 'section 04', head.i);
  const changes: AmendmentChange[] = [];
  for (let i = head.i + 1; i < stop.i; i++) {
    const c = cols(r.lines[i].text);
    if (c.length === 3) changes.push({ term: c[0], previous: c[1], amended: c[2], source: src(file, r.lines[i]) });
  }
  const a: Amendment = {
    kind: 'amendment', file,
    documentId: r.t(doc.m[1], doc.l),
    contractId: r.t(ct.m[1], ct.l),
    executed: r.t(parseLongDate(ct.m[2]), ct.l),
    customerName: r.t(cols(custLine.text)[0], custLine),
    originalOrder: r.t(orig, scopeLine),
    effectiveFrom: r.t(effIso, scopeLine),
    termEndInclusive: r.t(parseLongDate(termEnd), scopeLine),
    changes,
    unapplied: [],
    clauses: [],
  };
  const unchanged = (s: string) => /unchanged/i.test(s);
  for (const ch of changes) {
    const term = { source: ch.source } as const;
    let applied = unchanged(ch.amended); // an unchanged term needs nothing applied
    if (applied) { /* nothing to apply */ } else if (/included workflow runs/i.test(ch.term)) {
      const n = (s: string) => Number(/([\d,]+)/.exec(s)![1].replace(/,/g, ''));
      a.includedRuns = { ...term, value: { from: n(ch.previous), to: n(ch.amended) } }; applied = true;
    } else if (/overage rate/i.test(ch.term)) {
      const n = (s: string) => dollarsToMicros(/\$([\d.]+)/.exec(s)![1]);
      a.overageRateMicros = { ...term, value: { from: n(ch.previous), to: n(ch.amended) } }; applied = true;
    } else if (/annual platform rate|platform fee/i.test(ch.term)) {
      const n = (s: string) => dollarsToCents(/\$([\d,.]+)/.exec(s)![1]);
      a.annualPlatformCents = { ...term, value: { from: n(ch.previous), to: n(ch.amended) } }; applied = true;
    } else if (/monthly platform invoice/i.test(ch.term)) {
      const m = /\$([\d,.]+)\s+from\s+([A-Za-z]+)\s+(\d{1,2})/.exec(ch.amended);
      if (m) {
        // first occurrence of that month/day on or after the effective date
        const mi = monthIndex(m[2]);
        let y = Number(effIso.slice(0, 4));
        let iso = `${y}-${String(mi + 1).padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        if (iso < effIso) iso = `${++y}-${iso.slice(5)}`;
        a.monthlyInvoice = { ...term, value: { fromCents: dollarsToCents(/\$([\d,.]+)/.exec(ch.previous)![1]), toCents: dollarsToCents(m[1]), fromDate: iso } }; applied = true;
      }
    } else if (/catch-up/i.test(ch.term)) {
      const m = /\$([\d,.]+)/.exec(ch.amended);
      const mon = /^([A-Za-z]+)/.exec(ch.term);
      if (m && mon) {
        const mi = monthIndex(mon[1]);
        let y = Number(effIso.slice(0, 4));
        if (mi + 1 < Number(effIso.slice(5, 7))) y++;
        a.catchUp = { ...term, value: { serviceMonth: `${y}-${String(mi + 1).padStart(2, '0')}`, cents: dollarsToCents(m[1]), label: ch.term } }; applied = true;
      }
    }
    if (!applied) a.unapplied.push(ch);
  }
  // section 04 clauses (verbatim, for reviewer context)
  const end = r.find(/^\s*05\s{2,}ACCEPTANCE/, stop.i) ?? { i: r.lines.length };
  let para = '';
  let first: Line | null = null;
  for (let i = stop.i + 1; i < end.i; i++) {
    const l = r.lines[i];
    first = first ?? l;
    para += (para ? ' ' : '') + l.text.trim();
    if (/[.:]$/.test(l.text.trim()) || i === end.i - 1) {
      a.clauses.push({ value: para, source: src(file, first) });
      para = '';
      first = null;
    }
  }
  return a;
}

/** Sanity check used by tests & controls: monthly fee × 12 should equal stated annual commitment. */
export function annualCommitmentCents(o: OrderForm): number { return o.annualPlatformCents; }
export const _internal = { cols, addMonths };
