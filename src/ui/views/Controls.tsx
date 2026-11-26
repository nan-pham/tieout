import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Ctx } from '../../App';
import { Card, PageHead, Pill, statusLabel, statusTone } from '../kit';

export default function Controls({ ctx }: { ctx: Ctx }) {
  const { r, independent } = ctx;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const uv = r.usageValidation;
  const areas = [...new Set(r.controls.map((c) => c.area))];
  return (
    <div>
      <PageHead title="Data & controls" sub="Completeness, reconciliation and evidence-timing checks run before any finding is trusted. Exceptions here explain findings; they are not hidden." />
      <div className="grid grid-cols-[1fr_360px] gap-5">
        <div className="space-y-4">
          {areas.map((a) => (
            <Card key={a} title={a} pad={false}>
              {r.controls.filter((c) => c.area === a).map((c) => (
                <div key={c.id} className="border-b border-line last:border-0">
                  <button className="w-full text-left px-5 py-3 flex items-start gap-3 hover:bg-surface-2" onClick={() => setOpen({ ...open, [c.id]: !open[c.id] })}>
                    {c.items?.length ? (open[c.id] ? <ChevronDown size={16} className="mt-0.5 text-ink-3" /> : <ChevronRight size={16} className="mt-0.5 text-ink-3" />) : <span className="w-4" />}
                    <div className="flex-1">
                      <div className="flex items-center gap-2"><span className="num text-[11.5px] text-ink-3">{c.id}</span><span className="font-medium">{c.name}</span></div>
                      <div className="text-ink-2 text-[13px] mt-0.5">{c.detail}</div>
                    </div>
                    <Pill t={statusTone[c.status]}>{statusLabel[c.status]}</Pill>
                  </button>
                  {open[c.id] && c.items?.length ? (
                    <ul className="px-12 pb-3 text-[12.5px] text-ink-2 space-y-0.5">{c.items.map((i, k) => <li key={k} className="num text-[12px]">{i}</li>)}</ul>
                  ) : null}
                </div>
              ))}
            </Card>
          ))}
        </div>
        <div className="space-y-4">
          <Card title="Independent recalculation" sub="A separate Python script (verify/independent_check.py) recomputes every customer from the raw files. The app compares itself to that output.">
            {independent ? (
              independent.mismatches.length === 0
                ? <div><Pill t="green">Agrees</Pill><p className="mt-2 text-[13px] text-ink-2">{independent.checked} values compared — usage, allowance, rates, billed amounts, credits, accruals, platform invoices, revenue, contract-asset reclass, unverified-usage scenarios, totals and journal-entry movements. Difference: $0.00.</p></div>
                : <div><Pill t="red">{independent.mismatches.length} differences</Pill><ul className="mt-2 text-[12px] num">{independent.mismatches.slice(0, 20).map((m) => <li key={m}>{m}</li>)}</ul></div>
            ) : <p className="text-ink-2 text-[13px]">Available for the supplied October package. For a new month, the in-app controls on this page still run; rerun the Python script to refresh the independent figures.</p>}
          </Card>
          <Card title="Usage reconciliation" sub="Export rows → validated records">
            <table className="tbl text-[13px]">
              <tbody>
                <tr><td>Physical export rows</td><td className="r num">{uv.rawRows.toLocaleString()}</td></tr>
                <tr><td>− exact duplicate rows (same record_id)</td><td className="r num">{uv.exactDuplicates.length}</td></tr>
                <tr><td>− inactive / replaced versions</td><td className="r num">{uv.inactive + uv.replaced}</td></tr>
                <tr><td>− ingested after close cutoff</td><td className="r num">{uv.afterCutoff.length}</td></tr>
                <tr className="font-semibold"><td>Validated records (= batch controls)</td><td className="r num">{(uv.uniqueRecords - uv.inactive - uv.replaced - uv.afterCutoff.length).toLocaleString()}</td></tr>
                <tr><td>Service dates tied to batch controls</td><td className="r num">{uv.batchTie.filter((b) => b.ok).length}/{uv.batchTie.length}</td></tr>
                <tr><td>{r.month.label} records / runs</td><td className="r num">{uv.monthRecords} / {uv.monthUnits.toLocaleString()}</td></tr>
                <tr><td>… of which on unverified workspaces</td><td className="r num">{r.unverified.reduce((s, w) => s + w.records, 0)} / {r.unverified.reduce((s, w) => s + w.units, 0).toLocaleString()}</td></tr>
              </tbody>
            </table>
          </Card>
          <Card title="Policy applied" sub="From START_HERE.pdf — the exercise accounting policy">
            <ul className="text-[12.5px] text-ink-2 space-y-1.5 list-disc ml-4">
              <li>Platform revenue = actual service days / 365, independent of invoice frequency; upgrade increments kept separate from the base schedule.</li>
              <li>Usage: aggregate verified accounts, apply one calendar-month allowance (prorated or day-weighted, rounded once half up), × signed rate, rounded once to cents.</li>
              <li>Usage accrued Dr 1150 / Cr 4010 in the service month; next-month invoice Dr 1100 / Cr 1150.</li>
              <li>Customer-level net debit in 2200 reclassified to 1160; only incremental changes proposed.</li>
              <li>Only issued credit notes count; approvals come from the Controller. Requests are not approvals.</li>
              <li>Evidence available by cutoff {r.config.closeCutoff}; later records are excluded.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
