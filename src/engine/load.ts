// Parses a review package into typed source tables + contract terms, and records load-level issues.
import Papa from 'papaparse';
import type { PackageInput, PdfText, Row, SourceRef } from './types';
import { type Amendment, type OrderForm, ExtractionError, parseAmendment, parseOrderForm } from './contracts';

export const REQUIRED_CSV = [
  'salesforce_accounts.csv',
  'product_account_mapping.csv',
  'contract_register.csv',
  'product_usage.csv',
  'usage_batch_controls.csv',
  'stripe_invoices.csv',
  'stripe_invoice_lines.csv',
  'stripe_credit_notes.csv',
  'stripe_credit_note_lines.csv',
  'netsuite_opening_balances.csv',
  'netsuite_gl_detail.csv',
  'netsuite_revenue_plan_detail.csv',
] as const;
export type CsvName = (typeof REQUIRED_CSV)[number];

export const REQUIRED_COLUMNS: Record<CsvName, string[]> = {
  'salesforce_accounts.csv': ['AccountId', 'AccountName', 'StripeCustomerId__c', 'NetSuiteCustomerInternalId__c'],
  'product_account_mapping.csv': ['product_account_id', 'salesforce_account_id', 'account_label', 'effective_from', 'effective_to'],
  'contract_register.csv': ['document_id', 'contract_id', 'salesforce_account_id', 'document_type', 'document_filename', 'signed_at', 'effective_from', 'effective_to', 'supersedes_document_id', 'billing_loaded_at', 'approval_reference'],
  'product_usage.csv': ['record_id', 'product_account_id', 'sku', 'service_date', 'units', 'ingested_at', 'record_status', 'replaces_record_id', 'batch_id'],
  'usage_batch_controls.csv': ['service_date', 'batch_id', 'distinct_active_record_count', 'active_units_total', 'extracted_at'],
  'stripe_invoices.csv': ['id', 'number', 'customer_id', 'status', 'created', 'finalized_at', 'currency', 'subtotal', 'total_discount_amount', 'total'],
  'stripe_invoice_lines.csv': ['id', 'invoice_id', 'description', 'product_id', 'price_id', 'quantity', 'unit_amount_decimal', 'amount', 'discount_amount', 'period_start', 'period_end', 'proration'],
  'stripe_credit_notes.csv': ['id', 'number', 'invoice_id', 'customer_id', 'status', 'created', 'voided_at', 'amount', 'reason'],
  'stripe_credit_note_lines.csv': ['id', 'credit_note_id', 'invoice_line_item_id', 'description', 'amount', 'service_start', 'service_end_exclusive', 'service_period_source'],
  'netsuite_opening_balances.csv': ['Customer Internal ID', 'Account Number', 'As Of Date', 'Debit Balance', 'Credit Balance', 'Source Reference'],
  'netsuite_gl_detail.csv': ['Internal ID', 'Line ID', 'Transaction Type', 'Document Number', 'Date', 'Posting Period', 'Account Number', 'Customer Internal ID', 'Debit', 'Credit', 'Memo', 'External Source ID', 'Revenue Plan ID', 'Created At'],
  'netsuite_revenue_plan_detail.csv': ['Revenue Plan ID', 'Revenue Element ID', 'Customer Internal ID', 'Source Document ID', 'Recognition Start', 'Recognition End Exclusive', 'Posting Period', 'Planned Amount', 'Recognized Amount', 'Journal Internal ID', 'Plan Updated At'],
};

export interface LoadIssue { severity: 'error' | 'warn'; file: string; message: string }

export interface Message { id: string; when: string; from: string; subject: string; body: string; source: SourceRef }

export interface Approval {
  approval_id: string; netsuite_customer_id: string; customer_name: string; component: string; service_month: string;
  amount_usd: string; status: 'approved' | 'requested' | 'cancelled' | string; approval_reference: string; decided_by: string; note: string;
}

export interface Loaded {
  tables: Record<CsvName, Row[]>;
  physicalRows: Record<string, number>;
  orders: OrderForm[];
  amendments: Amendment[];
  messages: Message[];
  approvals: Approval[];
  hasApprovalsFile: boolean;
  issues: LoadIssue[];
}

export function parseCsv(text: string): { rows: Row[]; fields: string[]; errors: string[] } {
  const res = Papa.parse<Row>(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: 'greedy', dynamicTyping: false });
  return {
    rows: res.data.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim(), (v ?? '').trim()]))),
    fields: (res.meta.fields ?? []).map((f) => f.trim()),
    errors: res.errors.map((e) => `row ${e.row}: ${e.message}`),
  };
}

export function parseMessages(file: string, pdf: PdfText): Message[] {
  const lines: { text: string; ref: string }[] = [];
  pdf.pages.forEach((p, pi) => p.forEach((t, li) => lines.push({ text: t.trim(), ref: `p${pi + 1}:L${li + 1}` })));
  const noise = /^RelayCloud \| Fictional|^RelayCloud Sales and Billing|^Selected internal messages|Snapshot:/;
  const out: Message[] = [];
  let cur: Message | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.text || noise.test(l.text)) continue;
    if (/^MSG-\d{4}-\d+\s*\|/.test(l.text)) {
      // header may wrap: keep appending until it has 3 separators, then absorb a short subject continuation
      let head = l.text;
      while ((head.match(/\|/g) ?? []).length < 3 && i + 1 < lines.length) head += ' ' + lines[++i].text;
      const nxt = lines[i + 1]?.text ?? '';
      if (nxt && nxt.length < 45 && !/[.:]$/.test(nxt) && !/^MSG-/.test(nxt)) { head += ' ' + nxt; i++; }
      const m = /^(MSG-\d{4}-\d+)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+)$/.exec(head)!;
      cur = { id: m[1], when: m[2], from: m[3], subject: m[4], body: '', source: { file, ref: l.ref, text: head } };
      out.push(cur);
    } else if (cur) cur.body += (cur.body ? ' ' : '') + l.text;
  }
  return out;
}

export function loadPackage(pkg: PackageInput): Loaded {
  const issues: LoadIssue[] = [];
  const tables = {} as Record<CsvName, Row[]>;
  const physicalRows: Record<string, number> = {};
  for (const name of REQUIRED_CSV) {
    const text = pkg.csv[name];
    if (text == null) {
      issues.push({ severity: 'error', file: name, message: 'Required file missing from package' });
      tables[name] = [];
      continue;
    }
    const { rows, fields, errors } = parseCsv(text);
    physicalRows[name] = rows.length;
    tables[name] = rows;
    const missing = REQUIRED_COLUMNS[name].filter((c) => !fields.includes(c));
    if (missing.length) issues.push({ severity: 'error', file: name, message: `Missing columns: ${missing.join(', ')}` });
    for (const e of errors.slice(0, 5)) issues.push({ severity: 'error', file: name, message: `Parse error ${e}` });
  }

  const orders: OrderForm[] = [];
  const amendments: Amendment[] = [];
  for (const r of tables['contract_register.csv']) {
    const path = `contracts/${r.document_filename}`;
    const pdf = pkg.pdf[path];
    if (!pdf) {
      issues.push({ severity: 'error', file: path, message: `Contract PDF listed in register (${r.document_id}) not found in package` });
      continue;
    }
    try {
      if (r.document_type === 'amendment') amendments.push(parseAmendment(path, pdf));
      else orders.push(parseOrderForm(path, pdf));
    } catch (e) {
      const msg = e instanceof ExtractionError ? `Term extraction failed: ${e.what}. Review this document manually.` : String(e);
      issues.push({ severity: 'error', file: path, message: msg });
    }
  }
  for (const p of Object.keys(pkg.pdf).filter((p) => p.startsWith('contracts/'))) {
    if (!tables['contract_register.csv'].some((r) => `contracts/${r.document_filename}` === p))
      issues.push({ severity: 'warn', file: p, message: 'Contract PDF is not indexed in contract_register.csv' });
  }

  const msgPdf = pkg.pdf['billing_followups.pdf'];
  const messages = msgPdf ? parseMessages('billing_followups.pdf', msgPdf) : [];
  if (!msgPdf) issues.push({ severity: 'warn', file: 'billing_followups.pdf', message: 'Messages file not supplied; approvals and context will rely on review_inputs only' });

  const apText = pkg.csv['review_inputs/approvals.csv'];
  const approvals = apText ? (parseCsv(apText).rows as unknown as Approval[]) : [];
  if (!apText) issues.push({ severity: 'warn', file: 'review_inputs/approvals.csv', message: 'No approvals register supplied: every credit note will be treated as unapproved' });

  return { tables, physicalRows, orders, amendments, messages, approvals, hasApprovalsFile: !!apText, issues };
}
