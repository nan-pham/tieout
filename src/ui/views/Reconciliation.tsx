import { useMemo, useState } from 'react';
import type { Ctx } from '../../App';
import type { CustomerReview } from '../../engine/review';
import { fmtRate } from '../../engine/util';
import { Card, Money, PageHead, Pill, cx } from '../kit';

type Filter = 'all' | 'diff' | 'clean';

export function customerStatus(c: CustomerReview) {
  const usage = c.usage.billingDiffCents !== 0 || c.usage.accrualDiffCents !== 0;
  const plat = c.platform.billingDiffCents !== 0 || c.revenue.adjCents !== 0;
  return { usage, plat, any: usage || plat };
}

export default function Reconciliation({ ctx }: { ctx: Ctx }) {
  const { r } = ctx;
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const rows = useMemo(() => r.customers
    .filter((c) => (filter === 'all' ? true : filter === 'diff' ? customerStatus(c).any : !customerStatus(c).any))
    .filter((c) => c.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(customerStatus(b).any) - Number(customerStatus(a).any) || a.name.localeCompare(b.name)), [r, filter, q]);
  const M = r.month.label;
  const platExp = (c: CustomerReview) => c.platform.comparisons.filter((x) => !x.expected.laterService).reduce((s, x) => s + x.expected.cents, 0) + c.platform.additionalCharges.reduce((s, x) => s + x.cents, 0);
  const platAct = (c: CustomerReview) => c.platform.comparisons.filter((x) => !x.expected.laterService).reduce((s, x) => s + (x.actual?.cents ?? 0), 0) + c.platform.additionalCharges.reduce((s, x) => s + x.billedCents, 0);
  const tot = rows.reduce((a, c) => ({ pe: a.pe + platExp(c), pa: a.pa + platAct(c), ue: a.ue + c.usage.expectedNetCents, ua: a.ua + c.usage.actualNetCents, re: a.re + c.revenue.expectedCents + c.usage.expectedNetCents, rb: a.rb + c.revenue.bookedCents + c.usage.accrualCents }), { pe: 0, pa: 0, ue: 0, ua: 0, re: 0, rb: 0 });
  return (
    <div>
      <PageHead title={`Expected vs billed — ${M} service`} sub={<>For each customer: what the contract and validated usage say we should have billed, what Stripe billed (net of issued credits), and what NetSuite recognized. Platform compares the invoices whose billing period covers {M}; {M} revenue is shown separately because neither invoice amount equals revenue.</>} />
      <div className="flex items-center gap-2 mb-3">
        {(['all', 'diff', 'clean'] as Filter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cx('px-3 py-1 rounded-ctl border text-[13px]', filter === f ? 'bg-accent text-white border-accent' : 'bg-surface border-line-2 text-ink-2')}>
            {f === 'all' ? `All ${r.customers.length}` : f === 'diff' ? `With differences (${r.customers.filter((c) => customerStatus(c).any).length})` : 'Clean'}
          </button>
        ))}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer…" className="ml-auto border border-line-2 rounded-ctl px-3 py-1 text-[13px] bg-surface w-60" />
      </div>
      <Card pad={false}>
        <div className="overflow-x-auto">
          <table className="tbl text-[12.5px]">
            <thead>
              <tr>
                <th rowSpan={2} style={{ minWidth: 220 }}>Customer</th>
                <th colSpan={3} className="text-center !border-l border-line">Platform invoices covering {M}</th>
                <th colSpan={4} className="text-center !border-l border-line">Usage overage · {M}</th>
                <th colSpan={3} className="text-center !border-l border-line">{M} revenue</th>
              </tr>
              <tr>
                <th className="r !border-l border-line">Should bill</th><th className="r">Billed</th><th className="r">Δ</th>
                <th className="r !border-l border-line">Runs / allow.</th><th className="r">Should bill</th><th className="r">Billed net</th><th className="r">Δ</th>
                <th className="r !border-l border-line">Should be</th><th className="r">Booked</th><th className="r">Δ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const pe = platExp(c), pa = platAct(c);
                const re = c.revenue.expectedCents + c.usage.expectedNetCents, rb = c.revenue.bookedCents + c.usage.accrualCents;
                return (
                  <tr key={c.nsId} className="click" onClick={() => { window.location.hash = `/customer/${c.nsId}`; }}>
                    <td><div className="font-medium whitespace-nowrap">{c.name.replace(/, Inc\.$/, '')}</div><div className="text-ink-3 text-[11.5px] whitespace-nowrap">{c.order.billingFrequency.value === 'annual' ? 'Annual prepaid' : `Monthly · ${c.order.billingAnchorDay === 1 ? '1st' : `${c.order.billingAnchorDay}th`}`}{c.amendments.length ? ` · ${c.amendments.length} amendment` : ''}</div></td>
                    <td className="r"><Money c={pe} /></td><td className="r"><Money c={pa} /></td><td className="r font-semibold"><Money c={pe - pa} sign dim0 /></td>
                    <td className="r num text-[12px] text-ink-2 whitespace-nowrap">{c.productAccounts.length ? <>{c.usage.units.toLocaleString()} / {c.usage.allowance.value.toLocaleString()}<div className="text-ink-3">@ {fmtRate(c.usage.rateMicros)}</div></> : <Pill t="blue">no verified acct</Pill>}</td>
                    <td className="r"><Money c={c.usage.expectedNetCents} /></td><td className="r"><Money c={c.usage.actualNetCents} /></td><td className="r font-semibold"><Money c={c.usage.billingDiffCents} sign dim0 /></td>
                    <td className="r"><Money c={re} /></td><td className="r"><Money c={rb} /></td><td className="r font-semibold"><Money c={re - rb} sign dim0 /></td>
                  </tr>
                );
              })}
              <tr className="font-semibold bg-surface-2">
                <td>Total ({rows.length})</td>
                <td className="r"><Money c={tot.pe} /></td><td className="r"><Money c={tot.pa} /></td><td className="r"><Money c={tot.pe - tot.pa} sign dim0 /></td>
                <td className="r"></td><td className="r"><Money c={tot.ue} /></td><td className="r"><Money c={tot.ua} /></td><td className="r"><Money c={tot.ue - tot.ua} sign dim0 /></td>
                <td className="r"><Money c={tot.re} /></td><td className="r"><Money c={tot.rb} /></td><td className="r"><Money c={tot.re - tot.rb} sign dim0 /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-[12.5px] text-ink-3 mt-3">Δ = should − actual (positive = underbilled / revenue understated). Annual prepaid customers show their September invoice because its billing period covers {M}; nothing new is billed in {M}, but {M} revenue still exists. Unverified-workspace usage is excluded from every customer row.</p>
    </div>
  );
}
