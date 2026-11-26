import type { Ctx } from '../../App';
import { Card, Link, PageHead, Pill } from '../kit';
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
    <div>
      <PageHead title="Catch it next month" sub="The same workflow runs on next month's export folder. October's issues each map to a check that now runs automatically, and approved corrections carry forward so the team can confirm they actually happened." />
      <div className="grid grid-cols-3 gap-4 mb-5">
        {[
          ['1 · Export', 'Pull the same 12 reports from Salesforce, Stripe, NetSuite and metering, plus new or amended contract PDFs and the messages/approvals. Update review_inputs/review_config.json (month, cutoff, expected counts) and approvals.csv.'],
          ['2 · Run', <>Drop the folder on <Link to="/load">Run a review</Link>. Every term is re-read from the PDFs and every check reruns — no formulas to copy, nothing hard-coded to October.</>],
          ['3 · Review & approve', 'Work the findings by team, approve corrections, export the workpaper and journal entries. Carry-forward items below turn green when the next billing run shows them.'],
        ].map(([t, b]) => <Card key={String(t)}><div className="font-semibold mb-1">{t}</div><div className="text-[13px] text-ink-2">{b}</div></Card>)}
      </div>

      <Card className="mb-5" title="Checks that run every month" sub={`${CHECKS.length} checks · this month's exceptions shown`} pad={false}>
        <table className="tbl text-[13px]">
          <thead><tr><th>Area</th><th>Check</th><th>Catches</th><th className="r">{r.month.label}</th></tr></thead>
          <tbody>{CHECKS.map((c) => { const n = hits(c.ruleOrControl); return <tr key={c.check}><td className="text-ink-2">{c.area}</td><td>{c.check}</td><td className="text-ink-2">{c.catches}</td><td className="r">{n ? <Pill t="red">{n} hit{n > 1 ? 's' : ''}</Pill> : <Pill t="green">clear</Pill>}</td></tr>; })}</tbody>
        </table>
      </Card>

      <div className="grid grid-cols-2 gap-5">
        <Card title="Carry-forward: confirm in the next billing run" sub="Checked against the Stripe data in the loaded package" pad={false}>
          <table className="tbl text-[13px]"><thead><tr><th>Item</th><th>Customer</th><th>Expectation</th><th>Status</th></tr></thead>
            <tbody>{r.nextRun.map((n) => <tr key={n.id}><td className="num text-ink-3 whitespace-nowrap">{n.id}</td><td>{n.customer}</td><td className="text-ink-2">{n.expectation}</td><td><Pill t={n.status === 'Found' ? 'green' : n.status === 'Not yet issued' ? 'amber' : 'blue'}>{n.status}</Pill></td></tr>)}</tbody></table>
        </Card>
        <Card title="Prevent, don't just detect" sub="Process changes that would have stopped October's issues">
          <ul className="text-[13px] space-y-2.5">
            <li><span className="font-medium">Amendment load gate.</span> <span className="text-ink-2">Billing can't close a run while any signed amendment effective in the period lacks a billing load date (CON-2).</span></li>
            <li><span className="font-medium">Price-change review.</span> <span className="text-ink-2">Any change to a customer price's unit amount requires a matching executed document.</span></li>
            <li><span className="font-medium">Run completeness.</span> <span className="text-ink-2">Every customer whose recomputed overage is &gt; $0 must have a usage invoice before the run is released.</span></li>
            <li><span className="font-medium">Ingestion window.</span> <span className="text-ink-2">Issue usage invoices after the metering batch for the last day closes, or auto-bill late records as a supplemental line.</span></li>
            <li><span className="font-medium">Ownership queue.</span> <span className="text-ink-2">New workspaces need a verified owner before production usage; unverified usage is reported to Product Ops weekly.</span></li>
          </ul>
        </Card>
      </div>
      <Card className="mt-5" title="Later-service follow-ups" sub="Flagged, not reconciled — they belong to next month's review">
        <ul className="text-[13px] space-y-1.5">{r.followUps.map((x) => <li key={x.id}><span className="num text-ink-3">{x.id}</span> <Pill>{x.team}</Pill> <span className="font-medium">{x.customer}</span> — {x.title}. <span className="text-ink-2">{x.detail}</span></li>)}</ul>
      </Card>
    </div>
  );
}
