export type Row = Record<string, string>;

export interface PdfText {
  /** pages[p][l] = one visual line of text (columns separated by 3+ spaces) */
  pages: string[][];
}

export interface ReviewConfig {
  reviewMonth: string; // "2026-10"
  closeCutoff: string; // ISO timestamp with offset
  timezone?: string;
  expectedRowCounts?: Record<string, number>;
  expectedPopulation?: Partial<Record<'customers' | 'productAccounts' | 'orderForms' | 'amendments' | 'uniqueUsageRecords' | 'usageDates', number>>;
  source?: string;
}

export interface PackageInput {
  /** CSV files keyed by path relative to the package root, e.g. "stripe_invoices.csv", "review_inputs/approvals.csv" */
  csv: Record<string, string>;
  /** PDF text keyed by relative path, e.g. "contracts/OF-2026-118.pdf", "billing_followups.pdf" */
  pdf: Record<string, PdfText>;
  config: ReviewConfig;
  /** names of every file seen in the package (for completeness checks) */
  fileList: string[];
}

export interface SourceRef {
  file: string;
  /** row id, document id, or "page:line" */
  ref: string;
  text?: string;
}

export interface Term<T> {
  value: T;
  source: SourceRef;
}

export type Team = 'Billing' | 'Revenue Accounting' | 'Product Operations' | 'Sales Ops' | 'Controller';
export type Classification = 'error' | 'valid' | 'needs_info';
export type Status = 'pass' | 'warn' | 'fail' | 'info';
