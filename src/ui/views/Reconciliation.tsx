import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronRight, Download, Table2 } from 'lucide-react';
import { exportReconciliation } from '../export';
import type { Ctx } from '../../App';
import type { CustomerReview } from '../../engine/review';
import { fmtRate, fmtUSD } from '../../engine/util';
import { Avatar, Btn, Collapse, Dot, Drawer, Money, PageHead, Pill, SortHeader, Stat, cx, reveal, type SortState } from '../kit';
import CustomerDetail from './CustomerDetail';

export function customerStatus(c: CustomerReview) {
  const usage = c.usage.billingDiffCents !== 0 || c.usage.accrualDiffCents !== 0;
  const plat = c.platform.billingDiffCents !== 0 || c.revenue.adjCents !== 0;
  return { usage, plat, any: usage || plat };
}
export const platExp = (c: CustomerReview) => c.platform.comparisons.filter((x) => !x.expected.laterService).reduce((s, x) => s + x.expected.cents, 0) + c.platform.additionalCharges.reduce((s, x) => s + x.cents, 0);
export const platAct = (c: CustomerReview) => c.platform.comparisons.filter((x) => !x.expected.laterService).reduce((s, x) => s + (x.actual?.cents ?? 0), 0) + c.platform.additionalCharges.reduce((s, x) => s + x.billedCents, 0);
const short = (n: string) => n.replace(/, Inc\.$/, '');
type SortKey = 'diff' | 'name' | 'plat' | 'usage' | 'rev';

export default function Reconciliation({ ctx, selected }: { ctx: Ctx; selected?: string }) {
  const { r } = ctx;
  const [showClean, setShowClean] = useState(false);
  const [full, setFull] = useState(false);
  const [totalsOpen, setTotalsOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<SortState<SortKey>>({ key: 'diff', dir: 'desc' });
  const M = r.month.label;
  const open = (ns: string) => { window.location.hash = `/billing/${ns}`; };
  const close = () => { window.location.hash = '/billing'; };
  const revDiffOf = (c: CustomerReview) => c.revenue.adjCents + c.usage.accrualDiffCents;
  const sortVal = (c: CustomerReview) => sort.key === 'plat' ? platExp(c) - platAct(c) : sort.key === 'usage' ? c.usage.billingDiffCents : sort.key === 'rev' ? revDiffOf(c) : Math.abs(platExp(c) - platAct(c)) + Math.abs(c.usage.billingDiffCents) + Math.abs(revDiffOf(c));
  const sorter = (a: CustomerReview, b: CustomerReview) => {
    const cmp = sort.key === 'name' ? a.name.localeCompare(b.name) : sortVal(a) - sortVal(b);
    return (sort.dir === 'asc' ? cmp : -cmp) || a.name.localeCompare(b.name);
  };
  const withDiff = r.customers.filter((c) => customerStatus(c).any).sort(sorter);
  const clean = r.customers.filter((c) => !customerStatus(c).any).sort(sorter);
  const all = r.customers.reduce((a, c) => ({ pe: a.pe + platExp(c), pa: a.pa + platAct(c), ue: a.ue + c.usage.expectedNetCents, ua: a.ua + c.usage.actualNetCents }), { pe: 0, pa: 0, ue: 0, ua: 0 });
  const rows = useMemo(() => (q ? r.customers.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).sort(sorter) : [...withDiff, ...(showClean ? clean : [])]), [r, q, showClean, withDiff, clean, sorter]);
  const revDiff = (c: CustomerReview) => c.revenue.adjCents + c.usage.accrualDiffCents;
  const maxBill = Math.max(1, ...r.customers.map((c) => Math.abs(platExp(c) - platAct(c) + c.usage.billingDiffCents)));
  const issues = (c: CustomerReview) => r.findings.filter((f) => f.customer?.nsId === c.nsId && f.classification !== 'valid');

  return (
    <div className="max-w-[1120px]">
      <PageHead title="Customers" sub="Should have billed vs. billed, by customer"
        right={<div className="flex gap-2"><Btn onClick={() => setFull(!full)}><Table2 size={15} /> {full ? 'Simple View' : 'Full Reconciliation'}</Btn><Btn onClick={() => exportReconciliation(r)}><Download size={15} /> Export Reconciliation</Btn></div>} />

      <div className="grid grid-cols-3 gap-4 mb-4">
        <Stat label="Should Have Billed" value={fmtUSD(all.pe + all.ue)} sub={`Platform invoices covering ${M} (incl. annual and mid-month periods) + usage`} />
        <Stat label="Billed (Net of Credits)" value={fmtUSD(all.pa + all.ua)} sub="Stripe, issued credits only" />
        <Stat label="Underbilled · Overbilled" value={<><span className="text-teal">{fmtUSD(r.totals.underbilledCents)}</span><span className="text-ink-3 font-normal"> · </span><span className="text-amber">{fmtUSD(r.totals.overbilledCents)}</span></>} sub={`Corrected separately, never netted (net ${fmtUSD(all.pe + all.ue - all.pa - all.ua, { sign: true })})`} onClick={() => { setTotalsOpen(true); reveal('totals'); }} />
      </div>
      <Collapse id="totals" open={totalsOpen} onToggle={setTotalsOpen} className="mb-6" title="Platform, Usage, and Revenue Totals" meta={`${fmtUSD(r.totals.underbilledCents)} under · ${fmtUSD(r.totals.overbilledCents)} over · revenue ${fmtUSD(r.totals.usageRevenueAdjCents + r.totals.platformRevenueAdjCents, { sign: true })}`}>
        <div className="grid grid-cols-2 gap-6">
          <table className="tbl text-[13px]">
            <thead><tr><th>Billing</th><th className="r">Should bill</th><th className="r">Billed</th><th className="r">Δ</th></tr></thead>
            <tbody>
              <tr><td>Platform invoices covering the period</td><td className="r"><Money c={all.pe} /></td><td className="r"><Money c={all.pa} /></td><td className="r"><Money c={all.pe - all.pa} sign dim0 /></td></tr>
              <tr><td>Usage overage (net of approved concessions)</td><td className="r"><Money c={all.ue} /></td><td className="r"><Money c={all.ua} /></td><td className="r"><Money c={all.ue - all.ua} sign dim0 /></td></tr>
            </tbody>
          </table>
          <table className="tbl text-[13px]">
            <thead><tr><th>Revenue</th><th className="r">Should be</th><th className="r">Booked</th><th className="r">Adjust</th></tr></thead>
            <tbody>
              <tr><td>Platform · days / 365</td><td className="r"><Money c={r.totals.expectedPlatformRevenueCents} /></td><td className="r"><Money c={r.totals.bookedPlatformRevenueCents} /></td><td className="r"><Money c={r.totals.platformRevenueAdjCents} sign dim0 /></td></tr>
              <tr><td>Usage · accrual</td><td className="r"><Money c={r.totals.expectedUsageCents} /></td><td className="r"><Money c={r.totals.bookedUsageRevenueCents} /></td><td className="r"><Money c={r.totals.usageRevenueAdjCents} sign dim0 /></td></tr>
            </tbody>
          </table>
        </div>
        <p className="text-[13px] text-ink-3 mt-3">Platform compares the invoices whose billing period covers the review period; revenue is recalculated separately (days / 365) because neither an invoice nor its day-share equals revenue. Underbilling and overbilling are corrected separately — never netted across customers.</p>
      </Collapse>

      <div className="flex items-center gap-3 mb-3">
        <div className="font-medium">{q ? `Matching “${q}”` : `${withDiff.length} customers with differences`}</div>
        {sort.key === 'diff' ? <span className="text-[12px] text-ink-3">Largest difference first · click a column to sort</span> : <button onClick={() => setSort({ key: 'diff', dir: 'desc' })} className="text-[12px] text-accent">Reset sort</button>}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a customer" className="ml-auto rounded-full px-4 py-1.5 text-[13px] bg-surface shadow-sh1 w-64 outline-none focus:ring-2 focus:ring-accent-line" />
      </div>

      {!full ? (
        <section className="bg-surface rounded-card shadow-sh1 overflow-hidden">
          <div className="group grid grid-cols-[minmax(0,1fr)_200px_120px_120px_120px_28px] px-5 py-3 text-[13px] text-ink-3 border-b border-line">
            <SortHeader k="name" first="asc" sort={sort} setSort={setSort}>Customer</SortHeader><span className="text-center" title="Teal: underbilled (to bill) · Amber: overbilled (to credit)">Billing difference</span><SortHeader k="plat" right sort={sort} setSort={setSort}>Platform Δ</SortHeader><SortHeader k="usage" right sort={sort} setSort={setSort}>Usage Δ</SortHeader><SortHeader k="rev" right sort={sort} setSort={setSort}>Revenue Δ</SortHeader><span />
          </div>
          {rows.map((c) => {
            const is = issues(c);
            return (
              <button key={c.nsId} onClick={() => open(c.nsId)} className={cx('w-full text-left grid grid-cols-[minmax(0,1fr)_200px_120px_120px_120px_28px] px-5 py-3.5 border-b border-line items-center hover:bg-surface-2', selected === c.nsId && 'bg-accent-wash')}>
                <div className="min-w-0 flex items-center gap-3">
                  <Avatar name={c.name} />
                  <div className="min-w-0">
                  <div className="font-medium">{short(c.name)}</div>
                  <div className="mt-0.5">{is.length ? <Dot t={is[0].classification === 'needs_info' ? 'blue' : is[0].billingImpactCents < 0 ? 'amber' : 'teal'} className="truncate">{is[0].label}</Dot> : <Dot t="green">Ties out</Dot>}</div>
                  </div>
                </div>
                <DiffBar cents={platExp(c) - platAct(c) + c.usage.billingDiffCents} max={maxBill} />
                <div className="text-right"><Money c={platExp(c) - platAct(c)} sign dim0 /></div>
                <div className="text-right"><Money c={c.usage.billingDiffCents} sign dim0 /></div>
                <div className="text-right"><Money c={revDiff(c)} sign dim0 /></div>
                <ChevronRight size={16} className="text-ink-3 justify-self-end" />
              </button>
            );
          })}
          {!q && (
            <button onClick={() => setShowClean(!showClean)} className="w-full text-left px-5 py-3 text-[13px] text-ink-2 flex items-center gap-2 hover:bg-surface-2">
              <CheckCircle2 size={15} className="text-green" /> {showClean ? `Hide these ${clean.length} customers` : `${clean.filter((c) => c.usage.determinable).length} customers tie out on platform, usage and revenue${clean.some((c) => !c.usage.determinable) ? ` · ${clean.filter((c) => !c.usage.determinable).length} with usage not determinable` : ''} — show`}
            </button>
          )}
        </section>
      ) : (
        <section className="bg-surface rounded-card shadow-sh1 overflow-x-auto">
          <table className="tbl compact text-[13px]">
            <thead>
              <tr className="group">
                <th rowSpan={2} style={{ minWidth: 200 }}><SortHeader k="name" first="asc" sort={sort} setSort={setSort}>Customer</SortHeader></th>
                <th colSpan={3} className="text-center !text-ink-2">Platform invoices covering the period</th>
                <th colSpan={4} className="text-center !text-ink-2">Usage overage</th>
                <th colSpan={3} className="text-center !text-ink-2">Revenue</th>
              </tr>
              <tr>
                <th className="r">Should bill</th><th className="r">Billed</th><th className="r"><SortHeader k="plat" right sort={sort} setSort={setSort}>Δ</SortHeader></th>
                <th className="r">Runs / allow.</th><th className="r">Should bill</th><th className="r">Billed net</th><th className="r"><SortHeader k="usage" right sort={sort} setSort={setSort}>Δ</SortHeader></th>
                <th className="r">Should be</th><th className="r">Booked</th><th className="r"><SortHeader k="rev" right sort={sort} setSort={setSort}>Δ</SortHeader></th>
              </tr>
            </thead>
            <tbody>
              {(q ? rows : [...withDiff, ...clean].sort(sorter)).map((c) => {
                const re = c.revenue.expectedCents + c.usage.expectedNetCents, rb = c.revenue.bookedCents + c.usage.accrualCents;
                return (
                  <tr key={c.nsId} className="click" onClick={() => open(c.nsId)}>
                    <td><div className="font-medium whitespace-nowrap">{short(c.name)}</div><div className="text-ink-3 text-[12px] whitespace-nowrap">{c.order.billingFrequency.value === 'annual' ? 'Annual prepaid' : `Monthly · ${c.order.billingAnchorDay === 1 ? '1st' : `${c.order.billingAnchorDay}th`}`}{c.amendments.length ? ` · ${c.amendments.length} amendment` : ''}</div></td>
                    <td className="r"><Money c={platExp(c)} /></td><td className="r"><Money c={platAct(c)} /></td><td className="r font-semibold"><Money c={platExp(c) - platAct(c)} sign dim0 /></td>
                    <td className="r num text-ink-2 whitespace-nowrap">{c.productAccounts.length ? <>{c.usage.units.toLocaleString()} / {c.usage.allowance.value.toLocaleString()}<div className="text-ink-3">@ {fmtRate(c.usage.rateMicros)}</div></> : <Pill t="blue">no verified acct</Pill>}</td>
                    <td className="r"><Money c={c.usage.expectedNetCents} /></td><td className="r"><Money c={c.usage.actualNetCents} /></td><td className="r font-semibold"><Money c={c.usage.billingDiffCents} sign dim0 /></td>
                    <td className="r"><Money c={re} /></td><td className="r"><Money c={rb} /></td><td className="r font-semibold"><Money c={re - rb} sign dim0 /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      {selected && <Drawer onClose={close}><CustomerDetail ctx={ctx} nsId={selected} /></Drawer>}
    </div>
  );
}


/** Diverging bar: teal grows right (underbilled → to bill), amber grows left (overbilled → to credit). */
function DiffBar({ cents, max }: { cents: number; max: number }) {
  const w = Math.min(50, (Math.abs(cents) / max) * 50);
  return (
    <div className="relative h-2 mx-3" title={cents ? `${cents > 0 ? 'To bill' : 'To credit'} ${fmtUSD(Math.abs(cents))}` : 'Billing ties out'}>
      <div className="absolute inset-y-0 left-1/2 w-px -ml-px bg-line-2" />
      {cents !== 0 && <div className={cents > 0 ? 'absolute inset-y-0 left-1/2 rounded-r-full bg-teal' : 'absolute inset-y-0 right-1/2 rounded-l-full bg-amber'} style={{ width: `${Math.max(w, 1.5)}%` }} />}
    </div>
  );
}
