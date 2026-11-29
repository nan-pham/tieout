import { CheckCircle2, CheckCheck, Download, FileMinus2, FilePlus2, FolderOpen, Settings2 } from 'lucide-react';
import type { Ctx } from '../../App';
import { Card, Collapse, Link, PageHead, Pill, CollapseGroup, cx } from '../kit';
import { rule } from '../../engine/findings';

// The catalogue of checks this workflow runs every month (product definition, not data).
const CHECKS: { area: string; check: string; catches: string; ruleOrControl: string[] }[] = [
  { area: 'Contracts', check: 'Every signed amendment shows a billing load date in the contract register', catches: 'Amendments that never reached Stripe (allowance, price, platform upgrades)', ruleOrControl: ['CON-2'] },
  { area: 'Contracts', check: 'Terms re-extracted from executed PDFs and agreed to the register and Salesforce', catches: 'Register/PDF drift, wrong effective dates, misfiled documents', ruleOrControl: ['CON-1'] },
  { area: 'Usage', check: 'De-duplicate on record_id, apply corrections, tie every service date to batch controls', catches: 'Double-counted or missing metering', ruleOrControl: ['USG-1', 'USG-2'] },
  { area: 'Usage', check: 'Compare record ingestion time with the usage invoice finalization time', catches: 'Late-arriving usage billed short', ruleOrControl: ['USG-3', rule.USAGE_LATE] },
  { area: 'Usage', check: 'Every product account with usage has a verified owner; unverified usage isolated with conditional exposure', catches: 'Unbillable or misattributed usage', ruleOrControl: ['CUS-2', rule.UNVERIFIED] },
  { area: 'Billing', check: 'Recompute every customer’s overage from contract terms; compare to the usage invoice (qty, unit price, amount)', catches: 'Wrong price, wrong allowance, skipped invoices', ruleOrControl: [rule.USAGE_RATE, rule.USAGE_ALLOWANCE, rule.USAGE_MISSING] },
  { area: 'Billing', check: 'Generate the expected platform invoice schedule from each contract and match it to Stripe', catches: 'Missing/extra platform invoices, unbilled catch-up charges', ruleOrControl: [rule.PLATFORM_CATCHUP, rule.PLATFORM_BILLING] },
  { area: 'Approvals', check: 'Credits match Controller approvals one-to-one; voids and requests have no effect', catches: 'Duplicate or unsupported concessions', ruleOrControl: ['APR-1'] },
  { area: 'Accounting', check: 'Recalculate platform revenue (days/365) and usage accrual from contract; roll forward 1100/1150/1160/2200', catches: 'Accruals built from wrong bills; missing upgrade revenue; contract-asset presentation', ruleOrControl: ['GL-3', 'GL-4', rule.PLATFORM_REVENUE, rule.USAGE_ACCRUAL] },
  { area: 'Ledger', check: 'Every Stripe document issued by cutoff is posted; entries balance; created by cutoff', catches: 'Unposted invoices or credits, cutoff errors', ruleOrControl: ['BIL-2', 'GL-1'] },
];

export default function NextMonth({ ctx }: { ctx: Ctx }) {
  const { r } = ctx;
  const hits = (keys: string[]) => {
    const c = r.controls.filter((x) => keys.includes(x.id) && (x.status === 'fail' || x.status === 'warn')).length;
    const f = r.findings.filter((x) => keys.includes(x.rule) && x.classification !== 'valid').length;
    return c + f;
  };
  return (
    <div className="max-w-[1120px]">
      <PageHead title="Next Month" sub="Rerun next month; corrections carry forward" />
      <div className="grid grid-cols-3 gap-4 mb-6">
        {([
          [Download, '1 · Export', 'Same NetSuite, Stripe, Salesforce and usage reports, plus any new contract PDFs.'],
          [FolderOpen, '2 · Run', <>Drop the folder on <Link to="/load">Run a Review</Link>. Every term is re-read and every check reruns.</>],
          [CheckCheck, '3 · Approve', 'Approve corrections, export, then confirm the items below.'],
        ] as const).map(([Icon, t, b]) => (
          <Card key={String(t)}><div className="flex items-start gap-3">
            <span className="w-8 h-8 rounded-full bg-accent-wash text-accent grid place-items-center shrink-0"><Icon size={16} /></span>
            <div><div className="font-semibold mb-0.5">{t}</div><div className="text-[13px] text-ink-2">{b}</div></div>
          </div></Card>
        ))}
      </div>

      {(() => {
        const isCfg = (n: (typeof r.nextRun)[number]) => n.status.startsWith('Configuration');
        const docs = r.nextRun.filter((n) => !isCfg(n)), cfg = r.nextRun.filter(isCfg);
        const done = (n: (typeof r.nextRun)[number]) => n.status === 'Found';
        const icon = (n: (typeof r.nextRun)[number]) => isCfg(n) ? Settings2 : /^Credit note/i.test(n.expectation) ? FileMinus2 : FilePlus2;
        return (
          <Card className="mb-4" title="Confirm in the Next Billing Run" sub="Turns green when the loaded Stripe data shows the correction" pad={false}>
            <div className="px-5 pt-3 pb-4 grid grid-cols-2 gap-6">
              {([['Documents issued', docs, 'bg-teal'], ['Setup fixes verified', cfg, 'bg-accent']] as const).map(([label, items, on]) => (
                <div key={label}>
                  <div className="flex items-baseline justify-between text-[13px] mb-1.5"><span className="text-ink-2">{label}</span><span className="font-semibold num">{items.filter(done).length} of {items.length}</span></div>
                  <div className="flex gap-1">{items.map((n) => <span key={n.id} title={`${n.customer.replace(/, Inc\.$/, '')}: ${n.status}`} className={cx('h-2 flex-1 rounded-full', done(n) ? on : 'bg-surface-3')} />)}</div>
                </div>
              ))}
            </div>
            <div>
              {r.nextRun.map((n) => { const I = icon(n); return (
                <div key={n.id} className="grid grid-cols-[32px_minmax(0,1fr)_190px] gap-3 items-center px-5 py-3 border-t border-line">
                  <span className={cx('w-8 h-8 rounded-full grid place-items-center', done(n) ? 'bg-green-wash text-green' : isCfg(n) ? 'bg-accent-wash text-accent' : /^Credit note/i.test(n.expectation) ? 'bg-amber-wash text-amber' : 'bg-teal-wash text-teal')}>{done(n) ? <CheckCircle2 size={16} /> : <I size={16} />}</span>
                  <div className="min-w-0"><div className="font-medium">{n.customer.replace(/, Inc\.$/, '')}</div><div className="text-[13px] text-ink-2 truncate">{n.expectation}</div></div>
                  <div className="text-right"><Pill t={done(n) ? 'green' : isCfg(n) ? 'gray' : 'amber'}>{done(n) ? 'Found' : isCfg(n) ? 'Verify next run' : 'Not yet issued'}</Pill></div>
                </div>
              ); })}
            </div>
          </Card>
        );
      })()}
      <CollapseGroup>
        <Collapse title="Checks That Run Every Month" meta={`${CHECKS.length} checks · ${CHECKS.filter((c) => hits(c.ruleOrControl)).length} caught something this period`}>
          <table className="tbl text-[13px]">
            <thead><tr><th>Area</th><th>Check</th><th>Catches</th><th className="r">This period</th></tr></thead>
            <tbody>{CHECKS.map((c) => { const n = hits(c.ruleOrControl); return <tr key={c.check}><td className="text-ink-2">{c.area}</td><td>{c.check}</td><td className="text-ink-2">{c.catches}</td><td className="r">{n ? <Pill t="red">{n} hit{n > 1 ? 's' : ''}</Pill> : <Pill t="green">clear</Pill>}</td></tr>; })}</tbody>
          </table>
        </Collapse>
        <Collapse title="Prevent, Don't Just Detect" meta="5 process changes">
          <ul className="text-[13px] space-y-2.5">
            <li><span className="font-medium">Amendment load gate.</span> <span className="text-ink-2">Billing can't close a run while any signed amendment effective in the period lacks a billing load date (CON-2).</span></li>
            <li><span className="font-medium">Price-change review.</span> <span className="text-ink-2">Any change to a customer price's unit amount requires a matching executed document.</span></li>
            <li><span className="font-medium">Run completeness.</span> <span className="text-ink-2">Every customer whose recomputed overage is &gt; $0 must have a usage invoice before the run is released.</span></li>
            <li><span className="font-medium">Ingestion window.</span> <span className="text-ink-2">Issue usage invoices after the metering batch for the last day closes, or auto-bill late records as a supplemental line.</span></li>
            <li><span className="font-medium">Ownership queue.</span> <span className="text-ink-2">New workspaces need a verified owner before production usage; unverified usage is reported to Product Ops weekly.</span></li>
          </ul>
        </Collapse>
        <Collapse title="Later-Service Follow-Ups" meta={`${r.followUps.length} items for next month's review`}>
          <ul className="text-[13px] space-y-1.5">{r.followUps.map((x) => <li key={x.id}><Pill>{x.team}</Pill> <span className="font-medium">{x.customer}</span> — {x.title}. <span className="text-ink-2">{x.detail}</span></li>)}</ul>
        </Collapse>
      </CollapseGroup>
    </div>
  );
}
