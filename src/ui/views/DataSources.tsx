import { Fragment, useRef, useState } from 'react';
import { Activity, AlertTriangle, BookOpen, Building2, Check, ChevronRight, ClipboardCheck, FileSignature, ReceiptText, RotateCcw, Upload, type LucideIcon } from 'lucide-react';
import type { Ctx } from '../../App';
import { Btn, Card, cx } from '../kit';
import { fmtDateTime, fmtInt } from '../../engine/util';

type FileRow = { name: string; label: string; kind: 'csv' | 'pdfs' | 'pdf' | 'json' };
// icons describe the data each source holds (ledger, billing, customers, metering, contracts, reviewer inputs)
const SYSTEMS: { system: string; icon: LucideIcon; files: FileRow[] }[] = [
  { system: 'NetSuite', icon: BookOpen, files: [
    { name: 'netsuite_gl_detail.csv', label: 'GL detail', kind: 'csv' },
    { name: 'netsuite_opening_balances.csv', label: 'Opening balances', kind: 'csv' },
    { name: 'netsuite_revenue_plan_detail.csv', label: 'Revenue plans', kind: 'csv' },
  ] },
  { system: 'Stripe', icon: ReceiptText, files: [
    { name: 'stripe_invoices.csv', label: 'Invoices', kind: 'csv' },
    { name: 'stripe_invoice_lines.csv', label: 'Invoice lines', kind: 'csv' },
    { name: 'stripe_credit_notes.csv', label: 'Credit notes', kind: 'csv' },
    { name: 'stripe_credit_note_lines.csv', label: 'Credit note lines', kind: 'csv' },
  ] },
  { system: 'Salesforce', icon: Building2, files: [
    { name: 'salesforce_accounts.csv', label: 'Accounts', kind: 'csv' },
  ] },
  { system: 'Product Usage', icon: Activity, files: [
    { name: 'product_usage.csv', label: 'Usage records', kind: 'csv' },
    { name: 'usage_batch_controls.csv', label: 'Daily batch totals', kind: 'csv' },
    { name: 'product_account_mapping.csv', label: 'Workspace → customer mapping', kind: 'csv' },
  ] },
  { system: 'Contracts', icon: FileSignature, files: [
    { name: 'contracts/', label: 'Signed order forms & amendments', kind: 'pdfs' },
    { name: 'contract_register.csv', label: 'Contract register', kind: 'csv' },
  ] },
  { system: 'Review Inputs', icon: ClipboardCheck, files: [
    { name: 'billing_followups.pdf', label: 'Billing follow-up messages', kind: 'pdf' },
    { name: 'review_inputs/approvals.csv', label: 'Controller approvals', kind: 'csv' },
    { name: 'review_inputs/review_config.json', label: 'Period, cutoff & expected counts', kind: 'json' },
  ] },
];

type Status = { ok: boolean; text: string };

export default function DataSources({ ctx }: { ctx: Ctx }) {
  const { r, replaceFiles, resetPackage, loadedAt, replaced, runError } = ctx;
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const target = useRef<FileRow | null>(null);
  const L = r.loaded;
  const exp = r.config.expectedRowCounts ?? {};

  const status = (f: FileRow): { rows: string; st: Status } => {
    const base = f.name.split('/').pop()!;
    const issues = L.issues.filter((i) => i.file === base || i.file === f.name || (f.kind === 'pdfs' && i.file.startsWith('contracts/')));
    const err = issues.find((i) => i.severity === 'error');
    if (f.kind === 'pdfs') {
      const n = L.orders.length + L.amendments.length;
      return { rows: `${n} PDFs`, st: err ? { ok: false, text: err.message } : { ok: true, text: `${L.orders.length} order forms + ${L.amendments.length} amendments read` } };
    }
    if (f.kind === 'pdf') return { rows: `${L.messages.length} messages`, st: L.messages.length ? { ok: true, text: 'Messages read' } : { ok: false, text: 'No messages found' } };
    if (f.kind === 'json') return { rows: r.month.longLabel, st: { ok: true, text: `Cutoff ${fmtDateTime(r.config.closeCutoff).replace(/, \d{4},/, ',')} MT` } };
    if (base === 'approvals.csv') return { rows: `${fmtInt(L.approvals.length)} rows`, st: L.hasApprovalsFile ? { ok: true, text: 'Loaded' } : { ok: false, text: 'Not supplied — credits treated as unapproved' } };
    const n = L.physicalRows[base];
    if (err || n == null) return { rows: n == null ? '—' : `${fmtInt(n)} rows`, st: { ok: false, text: err?.message ?? 'Missing' } };
    if (exp[base] != null) return { rows: `${fmtInt(n)} rows`, st: n === exp[base] ? { ok: true, text: 'Matches source count' } : { ok: false, text: `Expected ${fmtInt(exp[base])} rows` } };
    if (base === 'product_usage.csv') { const t = r.usageValidation.batchTie; const ok = t.filter((b) => b.ok).length; return { rows: `${fmtInt(n)} rows`, st: { ok: ok === t.length, text: `${ok}/${t.length} days tie to batch totals` } }; }
    if (base === 'usage_batch_controls.csv') return { rows: `${fmtInt(n)} days`, st: { ok: true, text: 'Loaded' } };
    return { rows: `${fmtInt(n)} rows`, st: { ok: true, text: 'Loaded' } };
  };

  const choose = (f: FileRow) => { target.current = f; if (pick.current) { pick.current.value = ''; pick.current.multiple = f.kind === 'pdfs'; pick.current.accept = f.kind === 'pdfs' || f.kind === 'pdf' ? '.pdf' : f.kind === 'json' ? '.json' : '.csv'; pick.current.click(); } };
  const onPicked = async (list: FileList | null) => {
    const f = target.current; if (!f || !list?.length) return;
    const swaps = f.kind === 'pdfs' ? [...list].map((file) => ({ target: `contracts/${file.name}`, file })) : [{ target: f.name, file: list[0] }];
    setBusy(f.name);
    await replaceFiles(swaps);
    setBusy(null);
  };

  const sys = SYSTEMS.map((s) => {
    const rows = s.files.map((f) => ({ f, ...status(f) }));
    const bad = rows.filter((x) => !x.st.ok).length;
    return { ...s, rows, bad };
  });

  return (
    <Card title="Data Sources" sub={<>{loadedAt ? `Loaded ${loadedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} · ` : ''}replace a file to rerun</>} className="mb-4" pad={false}
      right={replaced.length ? <Btn kind="ghost" onClick={resetPackage}><RotateCcw size={14} /> Restore Original Files</Btn> : undefined}>
      <input ref={pick} type="file" className="hidden" onChange={(e) => onPicked(e.target.files)} />
      {runError && <div className="mx-5 mt-2 mb-1 text-[13px] text-red">Couldn't rerun: {runError}</div>}
      <div className="mt-2">
        {sys.map((s) => {
          const isOpen = open === s.system;
          return (
            <Fragment key={s.system}>
              <button onClick={() => setOpen(isOpen ? null : s.system)} className="w-full grid grid-cols-[18px_32px_minmax(0,1fr)_auto] gap-3 items-center px-5 py-3 border-t border-line hover:bg-surface-2 text-left">
                <ChevronRight size={15} className={cx('text-ink-3 transition-transform', isOpen && 'rotate-90')} />
                <span className="w-8 h-8 rounded-ctl bg-surface-3 text-ink-2 grid place-items-center" aria-hidden><s.icon size={16} strokeWidth={1.75} /></span>
                <span className="min-w-0">
                  <span className="font-medium text-[14px]">{s.system}</span>
                  <span className="text-[13px] text-ink-3"> · {s.files.length} {s.files.length === 1 ? 'file' : 'files'}</span>
                  {s.rows.some((x) => replaced.includes(x.f.name) || (x.f.kind === 'pdfs' && replaced.some((n) => n.startsWith('contracts/')))) && <span className="text-[12px] text-accent"> · replaced</span>}
                </span>
                <StatusText st={s.bad ? { ok: false, text: `${s.bad} need${s.bad === 1 ? 's' : ''} attention` } : { ok: true, text: 'All checks pass' }} />
              </button>
              {isOpen && (
                <div className="bg-surface-2/60 border-t border-line">
                  {s.rows.map(({ f, rows, st }) => (
                    <div key={f.name} className="grid grid-cols-[minmax(0,1.3fr)_110px_minmax(0,1.2fr)_110px] gap-3 items-center pl-[86px] pr-5 py-2 text-[13px] border-b border-line last:border-0">
                      <div className="min-w-0"><div>{f.label}</div><div className="text-[12px] text-ink-3 truncate">{f.kind === 'pdfs' ? 'contracts/*.pdf' : f.name.split('/').pop()}</div></div>
                      <div className="num text-right text-ink-2">{rows}</div>
                      <StatusText st={st} />
                      <div className="text-right">
                        <Btn kind="ghost" className="!py-0.5 whitespace-nowrap" onClick={() => choose(f)}>{busy === f.name ? 'Rerunning…' : <><Upload size={13} /> {f.kind === 'pdfs' ? 'Add PDFs' : 'Replace'}</>}</Btn>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
    </Card>
  );
}

function StatusText({ st }: { st: Status }) {
  return <span className={cx('inline-flex items-center gap-1.5 text-[13px] min-w-0', st.ok ? 'text-ink-2' : 'text-red')}>{st.ok ? <Check size={14} className="text-green shrink-0" /> : <AlertTriangle size={14} className="shrink-0" />}<span className="truncate">{st.text}</span></span>;
}
