import { useRef, useState } from 'react';
import { FolderOpen, RotateCcw, UploadCloud } from 'lucide-react';
import type { ReviewConfig } from '../../engine/types';
import { fromDrop, fromFileList, sampleFiles, suggestConfig, validCutoff, validMonth, type RawFile } from '../loadFiles';
import { Btn, Card, PageHead, cx } from '../kit';

type RunFn = (files: RawFile[], label: string, config?: ReviewConfig) => Promise<{ needsConfig: boolean }>;

export default function Load({ onRun, busy, error, hasResult, onResetDemo, signOffs }: { onRun: RunFn; busy: string | null; error: string | null; hasResult: boolean; onResetDemo?: () => Promise<void>; signOffs?: number }) {
  const [over, setOver] = useState(false);
  const [pending, setPending] = useState<{ files: RawFile[]; label: string } | null>(null);
  const [month, setMonth] = useState('');
  const [cutoff, setCutoff] = useState('');
  const [hint, setHint] = useState<{ suggested: boolean; hasApprovals: boolean } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const go = async (files: RawFile[], label: string) => {
    const res = await onRun(files, label);
    if (res.needsConfig) {
      setPending({ files, label });
      const s = await suggestConfig(files);
      setMonth(s.reviewMonth ?? ''); setCutoff(s.closeCutoff ?? '');
      setHint({ suggested: !!(s.reviewMonth && s.closeCutoff), hasApprovals: s.hasApprovals });
    }
    else if (!error) window.location.hash = '/overview';
  };
  return (
    <div className="max-w-[1120px]">
      <PageHead title="Run a Review" sub="Runs in your browser — nothing is uploaded" />
      <div className="grid grid-cols-[1fr_380px] gap-5">
        <div className="space-y-4">
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={async (e) => { e.preventDefault(); setOver(false); const f = await fromDrop(e.dataTransfer.items); go(f, `Folder dropped ${new Date().toLocaleString()}`); }}
            className={cx('border-2 border-dashed rounded-card p-10 text-center bg-surface transition', over ? 'border-accent bg-accent-wash' : 'border-line-2')}>
            <UploadCloud size={34} className="mx-auto text-accent" />
            <div className="font-semibold text-[16px] mt-2">Drop the package folder here</div>
            <div className="text-ink-2 mt-1">CSV extracts, the contracts/ folder, billing_followups.pdf and review_inputs/</div>
            <div className="flex justify-center gap-2 mt-4">
              <Btn kind="primary" onClick={() => input.current?.click()}><FolderOpen size={15} /> Choose Folder…</Btn>
              <Btn onClick={async () => go(await sampleFiles(), 'Supplied October 2026 package')}><RotateCcw size={15} /> Rerun Supplied October Package</Btn>
            </div>
            <input ref={input} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as object)} onChange={(e) => e.target.files && go(fromFileList(e.target.files), `Folder chosen ${new Date().toLocaleString()}`)} />
          </div>
          {busy && <Card><div className="text-ink-2">{busy}</div></Card>}
          {onResetDemo && hasResult && (
            <Card title="Reset Demo" sub="Back to the supplied October package with nothing approved. Clears approvals, task check-offs and contract-term confirmations saved in this browser; the data and calculations are not changed.">
              <div className="flex items-center gap-3">
                {!confirmReset
                  ? <Btn onClick={() => { setConfirmReset(true); window.setTimeout(() => setConfirmReset(false), 5000); }}><RotateCcw size={15} /> Reset Demo</Btn>
                  : <Btn kind="primary" onClick={async () => { setConfirmReset(false); await onResetDemo(); window.location.hash = '/overview'; }}><RotateCcw size={15} /> Click Again to Reset</Btn>}
                <span className="text-[13px] text-ink-3">{signOffs ? `${signOffs} sign-off${signOffs === 1 ? '' : 's'} saved for this period` : 'Nothing signed off yet'}</span>
              </div>
            </Card>
          )}
          {error && <Card><div className="text-red font-medium">Could not complete the review</div><div className="text-ink-2 mt-1 num text-[13px]">{error}</div></Card>}
          {pending && (
            <Card title="Review Settings Needed" sub="This folder has no review_inputs/review_config.json. Enter the review month and close cutoff (row-count checks will be skipped).">
              <div className="flex gap-3 items-end">
                <label className="text-[13px]">Review month<br /><input value={month} onChange={(e) => setMonth(e.target.value)} placeholder="2026-11" aria-invalid={!validMonth(month)} className="block bg-surface-2 rounded-ctl px-3 py-2 mt-1 text-[13px] outline-none focus:ring-2 focus:ring-accent-line" /></label>
                <label className="text-[13px] flex-1">Close cutoff (ISO with offset)<br /><input value={cutoff} onChange={(e) => setCutoff(e.target.value)} placeholder="2026-12-10T18:00:00-07:00" aria-invalid={!validCutoff(cutoff)} className="block w-full bg-surface-2 rounded-ctl px-3 py-2 mt-1 text-[13px] outline-none focus:ring-2 focus:ring-accent-line" /></label>
                <Btn kind="primary" disabled={!validMonth(month) || !validCutoff(cutoff)} onClick={async () => { const res = await onRun(pending.files, pending.label, { reviewMonth: month, closeCutoff: cutoff }); if (!res.needsConfig) { setPending(null); window.location.hash = '/overview'; } }}>Run Review</Btn>
              </div>
              {(!validMonth(month) || !validCutoff(cutoff)) && <div className="text-red text-[13px] mt-2">Enter the month as YYYY-MM and the cutoff as an ISO timestamp with its UTC offset, e.g. 2026-11-11T18:00:00-07:00.</div>}
              {hint?.suggested && <div className="text-ink-2 text-[13px] mt-2">Pre-filled from usage_batch_controls.csv (latest service month and its extract snapshot). Confirm both against the package instructions before running.</div>}
              {hint && !hint.hasApprovals && <div className="text-amber text-[13px] mt-2">No review_inputs/approvals.csv in this folder: any credit note will be held as unapproved until the Controller's approvals are recorded (one row per approval, citing its message).</div>}
            </Card>
          )}
        </div>
        <Card title="Expected Folder" sub="Same layout as the contestant package">
          <pre className="font-mono text-[12px] leading-5 text-ink-2 whitespace-pre-wrap">{`package/
  salesforce_accounts.csv
  product_account_mapping.csv
  contract_register.csv
  product_usage.csv
  usage_batch_controls.csv
  stripe_invoices.csv
  stripe_invoice_lines.csv
  stripe_credit_notes.csv
  stripe_credit_note_lines.csv
  netsuite_opening_balances.csv
  netsuite_gl_detail.csv
  netsuite_revenue_plan_detail.csv
  billing_followups.pdf
  contracts/  (executed order forms + amendments)
  review_inputs/
    review_config.json  (period, cutoff, counts)
    approvals.csv       (Controller approvals)`}</pre>
          <p className="text-[13px] text-ink-2 mt-3">review_inputs/ holds the two things no system export contains: the review settings and the approvals register (each row cites its message). Missing files or columns are reported as control exceptions, not silently skipped.</p>
          {!hasResult && <p className="text-[13px] text-ink-3 mt-3">Loading the supplied October package…</p>}
        </Card>
      </div>
    </div>
  );
}
