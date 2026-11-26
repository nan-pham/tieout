import { useRef, useState } from 'react';
import { FolderOpen, RotateCcw, UploadCloud } from 'lucide-react';
import type { ReviewConfig } from '../../engine/types';
import { fromDrop, fromFileList, sampleFiles, type RawFile } from '../loadFiles';
import { Btn, Card, PageHead, cx } from '../kit';

type RunFn = (files: RawFile[], label: string, config?: ReviewConfig) => Promise<{ needsConfig: boolean }>;

export default function Load({ onRun, busy, error, hasResult }: { onRun: RunFn; busy: string | null; error: string | null; hasResult: boolean }) {
  const [over, setOver] = useState(false);
  const [pending, setPending] = useState<{ files: RawFile[]; label: string } | null>(null);
  const [month, setMonth] = useState('');
  const [cutoff, setCutoff] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const go = async (files: RawFile[], label: string) => {
    const res = await onRun(files, label);
    if (res.needsConfig) setPending({ files, label });
    else if (!error) window.location.hash = '/overview';
  };
  return (
    <div>
      <PageHead title="Run a review" sub="Point the workflow at a month's export folder. Everything runs in your browser — files are not uploaded anywhere." />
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
              <Btn kind="primary" onClick={() => input.current?.click()}><FolderOpen size={15} /> Choose folder…</Btn>
              <Btn onClick={async () => go(await sampleFiles(), 'Supplied October 2026 package')}><RotateCcw size={15} /> Rerun supplied October package</Btn>
            </div>
            <input ref={input} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as object)} onChange={(e) => e.target.files && go(fromFileList(e.target.files), `Folder chosen ${new Date().toLocaleString()}`)} />
          </div>
          {busy && <Card><div className="text-ink-2">{busy}</div></Card>}
          {error && <Card><div className="text-red font-medium">Could not complete the review</div><div className="text-ink-2 mt-1 num text-[12.5px]">{error}</div></Card>}
          {pending && (
            <Card title="Review settings needed" sub="This folder has no review_inputs/review_config.json. Enter the review month and close cutoff (row-count checks will be skipped).">
              <div className="flex gap-3 items-end">
                <label className="text-[13px]">Review month<br /><input value={month} onChange={(e) => setMonth(e.target.value)} placeholder="2026-11" className="border border-line-2 rounded-ctl px-2 py-1 mt-1" /></label>
                <label className="text-[13px] flex-1">Close cutoff (ISO with offset)<br /><input value={cutoff} onChange={(e) => setCutoff(e.target.value)} placeholder="2026-12-10T18:00:00-07:00" className="border border-line-2 rounded-ctl px-2 py-1 mt-1 w-full" /></label>
                <Btn kind="primary" onClick={async () => { const res = await onRun(pending.files, pending.label, { reviewMonth: month, closeCutoff: cutoff }); if (!res.needsConfig) { setPending(null); window.location.hash = '/overview'; } }}>Run review</Btn>
              </div>
            </Card>
          )}
        </div>
        <Card title="Expected folder" sub="Same layout as the contestant package">
          <pre className="num text-[11.5px] leading-5 text-ink-2 whitespace-pre-wrap">{`package/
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
    review_config.json  (month, cutoff, expected counts)
    approvals.csv       (Controller approvals, requests, cancellations)`}</pre>
          <p className="text-[12.5px] text-ink-2 mt-3">review_inputs/ holds the two things no system export contains: the review settings and the approvals register (each row cites its message). Missing files or columns are reported as control exceptions, not silently skipped.</p>
          {!hasResult && <p className="text-[12.5px] text-ink-3 mt-3">Loading the supplied October package…</p>}
        </Card>
      </div>
    </div>
  );
}
