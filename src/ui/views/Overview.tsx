import { ArrowRight, CheckCircle2, Download, ShieldAlert } from 'lucide-react';
import type { Ctx } from '../../App';
import { fmtUSD } from '../../engine/util';
import { Btn, Card, Link, Money, PageHead, Pill, Stat, classLabel, classTone, kindTone } from '../kit';
import { exportWorkpaper } from '../export';

export default function Overview({ ctx }: { ctx: Ctx }) {
  const { r, independent } = ctx;
  const t = r.totals;
  const M = r.month.label;
  const plat = r.customers.reduce((a, c) => {
    const cmp = c.platform.comparisons.filter((x) => !x.expected.laterService);
    a.exp += cmp.reduce((s, x) => s + x.expected.cents, 0) + c.platform.additionalCharges.reduce((s, x) => s + x.cents, 0);
    a.act += cmp.reduce((s, x) => s + (x.actual?.cents ?? 0), 0) + c.platform.additionalCharges.reduce((s, x) => s + x.billedCents, 0);
    return a;
  }, { exp: 0, act: 0 });
  const usageExp = t.expectedUsageCents, usageAct = t.billedUsageNetCents;
  const errors = r.findings.filter((f) => f.classification === 'error');
  const investigate = r.findings.filter((f) => f.classification === 'needs_info');
  const valid = r.findings.filter((f) => f.classification === 'valid');
  const ctl = { pass: r.controls.filter((c) => c.status === 'pass').length, exc: r.controls.filter((c) => c.status === 'fail' || c.status === 'warn').length };
  const underN = errors.filter((f) => f.billingImpactCents > 0).length, overN = errors.filter((f) => f.billingImpactCents < 0).length;
  const revTotal = t.usageRevenueAdjCents + t.platformRevenueAdjCents;
  const unv = r.unverified[0];

  return (
    <div>
      <PageHead
        title={`${r.month.longLabel} billing review`}
        sub={<>Contract terms and validated usage recalculated for all {r.customers.length} customers, compared with Stripe billing and the NetSuite ledger as of the close cutoff. Every number links to its source.</>}
        right={<Btn kind="primary" onClick={() => exportWorkpaper(ctx)}><Download size={15} /> Export workpaper (.xlsx)</Btn>}
      />

      <div className="flex flex-wrap gap-2 mb-5">
        {independent && (independent.mismatches.length === 0
          ? <Pill t="green"><CheckCircle2 size={13} /> Independent recalculation agrees — {independent.checked} values, $0.00 difference</Pill>
          : <Pill t="red"><ShieldAlert size={13} /> Independent recalculation: {independent.mismatches.length} differences</Pill>)}
        <Link to="/controls"><Pill t={ctl.exc ? 'amber' : 'green'}>{ctl.pass} controls pass · {ctl.exc} need attention</Pill></Link>
        <Pill t="gray">{r.usageValidation.uniqueRecords.toLocaleString()} usage records · {r.loaded.orders.length + r.loaded.amendments.length} contracts · {r.loaded.tables['stripe_invoices.csv'].length} invoices · {r.loaded.tables['netsuite_gl_detail.csv'].length} GL lines</Pill>
      </div>

      <div className="grid grid-cols-4 gap-3 mb-6">
        <Stat t="red" label={`Underbilled · ${M} service`} value={<span className="num">{fmtUSD(t.underbilledCents)}</span>} sub={`${underN} customers · supplemental invoices`} />
        <Stat t="amber" label={`Overbilled · ${M} service`} value={<span className="num">{fmtUSD(t.overbilledCents)}</span>} sub={`${overN} customer · credit note`} />
        <Stat t="purple" label={`${M} revenue change`} value={<span className="num">{fmtUSD(revTotal, { sign: true })}</span>} sub={<>Usage {fmtUSD(t.usageRevenueAdjCents, { sign: true })} · Platform {fmtUSD(t.platformRevenueAdjCents, { sign: true })} · {r.journalEntries.length} entries</>} />
        <Stat t="blue" label="Unverified usage · not in totals" value={<span className="num">{unv ? `${unv.units.toLocaleString()} runs` : '—'}</span>} sub={unv ? `Conditional: ${fmtUSD(0)} – ${fmtUSD(unv.maxCents)} pending ownership` : 'None'} />
      </div>

      <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-5 mb-5">
        <Card title={<>1 · What should we have billed for {M} service?</>} sub="Platform and usage shown separately. Platform compares the invoices whose billing period covers October; revenue is a separate check." right={<Link to="/billing" className="text-[13px] flex items-center gap-1">All customers <ArrowRight size={14} /></Link>}>
          <table className="tbl">
            <thead><tr><th></th><th className="r">Should have billed</th><th className="r">Billed (net)</th><th className="r">Difference</th></tr></thead>
            <tbody>
              <tr><td className="w-[44%]">Platform invoices covering {M}</td><td className="r"><Money c={plat.exp} /></td><td className="r"><Money c={plat.act} /></td><td className="r"><Money c={plat.exp - plat.act} sign dim0 /></td></tr>
              <tr><td>Usage overage for {M}<div className="text-ink-3 text-[12px]">net of approved concessions</div></td><td className="r"><Money c={usageExp} /></td><td className="r"><Money c={usageAct} /></td><td className="r"><Money c={usageExp - usageAct} sign dim0 /></td></tr>
              <tr className="font-semibold"><td>Total</td><td className="r"><Money c={plat.exp + usageExp} /></td><td className="r"><Money c={plat.act + usageAct} /></td><td className="r"><Money c={plat.exp + usageExp - plat.act - usageAct} sign /></td></tr>
            </tbody>
          </table>
          <p className="text-[12.5px] text-ink-3 mt-3">Net difference {fmtUSD(plat.exp + usageExp - plat.act - usageAct)} = {fmtUSD(t.underbilledCents)} underbilled − {fmtUSD(t.overbilledCents)} overbilled. Underbilling and overbilling are corrected separately — never netted across customers.</p>
          <div className="mt-4 pt-4 border-t border-line">
            <div className="text-[12px] font-semibold uppercase tracking-wide text-ink-3 mb-2">{M} revenue (separate from billing)</div>
            <table className="tbl">
              <thead><tr><th></th><th className="r">Should be</th><th className="r">Booked</th><th className="r">Adjust</th></tr></thead>
              <tbody>
                <tr><td>Platform · days/365</td><td className="r"><Money c={t.expectedPlatformRevenueCents} /></td><td className="r"><Money c={t.bookedPlatformRevenueCents} /></td><td className="r"><Money c={t.platformRevenueAdjCents} sign dim0 /></td></tr>
                <tr><td>Usage · accrual</td><td className="r"><Money c={t.expectedUsageCents} /></td><td className="r"><Money c={t.bookedUsageRevenueCents} /></td><td className="r"><Money c={t.usageRevenueAdjCents} sign dim0 /></td></tr>
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="2 · Which differences need action?" sub="Each finding is classified, sized, and routed to the team that acts on it." right={<Link to="/findings" className="text-[13px] flex items-center gap-1">Findings <ArrowRight size={14} /></Link>}>
          <div className="space-y-1.5">
            {[...errors, ...investigate].map((f) => (
              <a key={f.id} href={`#/findings/${f.id}`} className="flex items-start gap-3 p-2.5 -mx-2.5 rounded-ctl hover:bg-surface-3">
                <span className="num text-ink-3 text-[12px] mt-0.5 w-9">{f.id}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{f.customer?.name ?? 'Unverified workspace'}</div>
                  <div className="text-ink-2 text-[12.5px] truncate">{f.title}</div>
                  <div className="mt-1"><Pill t={kindTone[f.kind]}>{f.kind}</Pill></div>
                </div>
                <div className="text-right text-[12.5px]">
                  {f.conditional ? <span className="text-blue">conditional</span> : <><div><Money c={f.billingImpactCents} sign /></div><div className="text-ink-3">rev <Money c={f.revenueImpactCents} sign dim0 /></div></>}
                </div>
              </a>
            ))}
          </div>
          <div className="mt-3 pt-3 border-t border-line text-[12.5px] text-ink-2">
            <Pill t={classTone.valid}>{classLabel.valid}</Pill> <span className="ml-1">{valid.length} differences explained — {valid.map((f) => f.customer?.name.replace(', Inc.', '')).join(', ')}. No action, kept on record so nobody “fixes” them twice.</span>
          </div>
        </Card>
      </div>

      <Card title="3 · How do we catch this next month?" sub="The same workflow reruns on next month's files; these are the checks that found October's issues." right={<Link to="/next" className="text-[13px] flex items-center gap-1">Next-month plan <ArrowRight size={14} /></Link>}>
        <div className="grid grid-cols-3 gap-4 text-[13px]">
          <div><div className="font-semibold mb-1">Root causes this month</div><ul className="list-disc ml-4 text-ink-2 space-y-0.5">{[...errors, ...investigate].map((f) => <li key={f.id}>{f.rule} <span className="text-ink-3">({f.customer?.name.replace(', Inc.', '') ?? 'unassigned'})</span></li>)}</ul></div>
          <div><div className="font-semibold mb-1">Rerun</div><p className="text-ink-2">Drop next month's export folder on <Link to="/load">Run a review</Link>. Terms are re-read from the PDFs, usage is re-validated against batch controls, and every check below runs again. Nothing is hard-coded to October.</p></div>
          <div><div className="font-semibold mb-1">Carry-forward</div><p className="text-ink-2">{r.nextRun.length} items to confirm in the next billing run — {r.billingDocs.length} proposed billing documents and {r.followUps.filter((f) => f.team === 'Billing').length} configuration fixes.</p></div>
        </div>
      </Card>
    </div>
  );
}
