import { useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Download } from 'lucide-react';
import type { Ctx } from '../../App';
import type { ProposedJE } from '../../engine/findings';
import { fmtUSD } from '../../engine/util';
import { Btn, Card, Collapse, Link, Money, PageHead, Pill, Stat, cx, largestFirst, reveal, CollapseGroup } from '../kit';
import { downloadJECsv } from '../export';

export function JETable({ j }: { j: ProposedJE }) {
  return (
    <div className="bg-surface-2 rounded-ctl mb-3 overflow-hidden">
      <table className="tbl text-[13px]">
        <thead><tr><th className="!bg-surface-2">Account</th><th className="!bg-surface-2">Line memo</th><th className="r !bg-surface-2">Debit</th><th className="r !bg-surface-2">Credit</th></tr></thead>
        <tbody>{j.lines.map((l, i) => <tr key={i}><td><span className="mono">{l.account}</span> {l.accountName}</td><td className="text-ink-2">{l.memo}</td><td className="r">{l.debitCents ? <Money c={l.debitCents} /> : ''}</td><td className="r">{l.creditCents ? <Money c={l.creditCents} /> : ''}</td></tr>)}</tbody>
      </table>
      <div className="px-3 py-2 text-[12px] text-ink-3 border-t border-line"><span className="mono">{j.id}</span> · {j.postingPeriod} · dated {j.date} · {j.calc}</div>
    </div>
  );
}

export default function Close({ ctx }: { ctx: Ctx }) {
  const { r, decisions } = ctx;
  const M = r.month.label;
  const [open, setOpen] = useState<string | null>(null);
  const [acctOpen, setAcctOpen] = useState(false);
  const errors = r.findings.filter((f) => f.classification === 'error');
  const byAcct = new Map<string, number>();
  for (const j of r.journalEntries) for (const l of j.lines) byAcct.set(`${l.account} ${l.accountName}`, (byAcct.get(`${l.account} ${l.accountName}`) ?? 0) + l.debitCents - l.creditCents);
  const noRev = errors.filter((f) => f.billingImpactCents !== 0 && f.revenueImpactCents === 0);
  const needAppr = r.findings.filter((f) => f.billingDocIds.length > 0 || f.jeIds.length > 0);
  const approved = needAppr.filter((f) => decisions[f.id]?.status === 'approved').length;
  const jeFindings = needAppr.length;
  const rev = r.totals.usageRevenueAdjCents + r.totals.platformRevenueAdjCents;
  const invoices = r.billingDocs.filter((d) => d.type === 'Supplemental invoice'), credits = r.billingDocs.filter((d) => d.type === 'Credit note');
  const jeAmount = (j: ProposedJE) => j.lines.reduce((s, l) => s + l.debitCents, 0);
  const cleared = r.journalEntries.filter((j) => decisions[j.findingId]?.status === 'approved').length;
  const revF = r.findings.filter((f) => f.revenueImpactCents !== 0 && !f.conditional);
  const revApproved = revF.filter((f) => decisions[f.id]?.status === 'approved').reduce((s, f) => s + f.revenueImpactCents, 0);
  const revDecided = revF.some((f) => decisions[f.id]?.status === 'approved' || decisions[f.id]?.status === 'rejected');
  // shown beside the button instead of a browser tooltip
  const exportNote = cleared === r.journalEntries.length ? '' : cleared ? 'Pending and rejected entries are left out' : 'Approve a correction to export its entries';

  return (
    <div className="max-w-[1120px]">
      <PageHead title="Close & Entries" sub={`Posts to ${r.month.glPeriod} · documents issue in ${r.month.nextLabel}`} right={<div className="flex items-center gap-3">{exportNote && <span className="text-[13px] text-ink-3">{exportNote}</span>}<Btn disabled={!cleared} onClick={() => downloadJECsv(r, decisions)}><Download size={15} /> Export {cleared || ''} Approved Entr{cleared === 1 ? 'y' : 'ies'}</Btn></div>} />
      <div className="grid grid-cols-3 gap-4 mb-6">
        <Stat label="Revenue Change" value={<span className="flex items-center gap-1.5">{rev !== 0 && (rev > 0 ? <ArrowUp size={22} strokeWidth={2.5} className="text-accent" /> : <ArrowDown size={22} strokeWidth={2.5} className="text-accent" />)}<Money c={Math.abs(rev)} /></span>} sub={`${r.journalEntries.length} proposed entries${revDecided ? ` · ${fmtUSD(revApproved, { sign: true })} approved` : ''}`} onClick={() => { setAcctOpen(true); reveal('net-effect'); }} />
        <Stat label="Billing Documents" value={String(r.billingDocs.length)} sub={`${invoices.length} invoices ${fmtUSD(invoices.reduce((s, d) => s + d.amountCents, 0))} · ${credits.length} credit ${fmtUSD(credits.reduce((s, d) => s + d.amountCents, 0))}`} onClick={() => reveal('billing-docs')} />
        <Stat label="Controller Approval" value={`${approved} of ${jeFindings}`} sub="corrections approved" to="/findings?filter=awaiting" />
      </div>

      <RevenueBridge ctx={ctx} />

      <Card title="Proposed Entries" right={<span className="text-[13px] text-ink-3">{cleared} of {r.journalEntries.length} approved to post · largest first</span>} pad={false} className="mb-4">
        <div className="mt-2">
          {largestFirst(r.journalEntries, jeAmount, (j) => j.customer.nsId).map((j) => {
            const d = decisions[j.findingId];
            return (
              <div key={j.id} className="border-t border-line">
                <button onClick={() => setOpen(open === j.id ? null : j.id)} className="w-full grid grid-cols-[18px_minmax(0,1fr)_130px_90px] gap-3 items-center px-5 py-3 text-left hover:bg-surface-2">
                  <ChevronRight size={15} className={cx('text-ink-3 transition-transform', open === j.id && 'rotate-90')} />
                  <div className="min-w-0"><div className="font-medium truncate">{j.customer.name.replace(/, Inc\.$/, '')}</div><div className="text-[13px] text-ink-2 truncate">{j.plain}</div></div>
                  <Money c={jeAmount(j)} className="text-right font-medium" />
                  <span className="text-right">{d ? <Pill t={d.status === 'approved' ? 'green' : 'red'}>{d.status === 'approved' ? 'Approved' : 'Rejected'}</Pill> : <Link to={`/findings/${j.findingId}`} className="text-[13px]">Review</Link>}</span>
                </button>
                {open === j.id && <div className="px-5 pb-4 pl-12"><JETable j={j} /></div>}
              </div>
            );
          })}
        </div>
      </Card>

      <div id="billing-docs" className="scroll-mt-6" /><Card title={`Billing Documents · ${r.month.nextLabel} Issue Date`} sub="Supplemental invoices and linked credit notes. Finalized invoices are never edited." right={<span className="text-[13px] text-ink-3">Largest first</span>} pad={false} className="mb-4">
        <div className="mt-2">
          {largestFirst(r.billingDocs, (d) => d.amountCents, (d) => d.id).map((d) => (
            <a key={d.id} href={`#/findings/${d.findingId}`} className="grid grid-cols-[minmax(0,1fr)_150px_110px] gap-3 items-center px-5 py-3 border-t border-line hover:bg-surface-2">
              <div className="min-w-0"><div className="font-medium truncate">{d.customer.name.replace(/, Inc\.$/, '')}</div><div className="text-[13px] text-ink-2 truncate">{d.description}</div></div>
              <span className="text-[13px] text-ink-2">{d.type}</span>
              <Money c={d.amountCents} className="text-right font-medium" />
            </a>
          ))}
        </div>
      </Card>

      <CollapseGroup>
        <Collapse title="How Each Billing Fix Hits the Books" meta={`${noRev.length + errors.filter((f) => f.kind === 'Billing correction + October adjustment').length} explained`}>
          <ul className="text-[13px] space-y-3">
            {noRev.map((f) => <li key={f.id}><span className="font-medium">{f.customer?.name}: </span><span className="text-ink-2">{f.booksNote}</span></li>)}
            {errors.filter((f) => f.kind === 'Billing correction + October adjustment').map((f) => { const bd = r.billingDocs.find((d) => d.findingId === f.id); return <li key={f.id}><span className="font-medium">{f.customer?.name}: </span><span className="text-ink-2">the entry is the only revenue effect. The {r.month.nextLabel} {bd?.type.toLowerCase()} posts {bd?.postingNote}.</span></li>; })}
          </ul>
        </Collapse>
        <Collapse id="net-effect" open={acctOpen} onToggle={setAcctOpen} title="Net Effect by Account" meta={`${byAcct.size} accounts`}>
          <table className="tbl text-[13px]"><thead><tr><th>Account</th><th className="r">Net debit</th><th className="r">Net credit</th></tr></thead><tbody>{[...byAcct.entries()].map(([a, v]) => <tr key={a}><td>{a}</td><td className="r">{v > 0 ? <Money c={v} /> : ''}</td><td className="r">{v < 0 ? <Money c={-v} /> : v === 0 ? <span className="text-ink-3 text-[12px]">nets to zero</span> : ''}</td></tr>)}</tbody></table>
        </Collapse>
        <Collapse title="Revenue Plan Updates" meta={`${r.customers.filter((c) => c.revenue.planNeedsUpdate).length}`}>
          {r.customers.filter((c) => c.revenue.planNeedsUpdate).map((c) => <div key={c.nsId} className="text-[13px]"><span className="font-medium">{c.name}</span> — <span className="text-ink-2">{c.revenue.plan?.planId}: {c.revenue.planNeedsUpdate!.reason}.</span></div>)}
        </Collapse>
        <Collapse title="Kept Out of Totals" meta={`${r.findings.filter((f) => f.conditional).length + r.followUps.filter((x) => x.amountCents).length} items`}>
          <ul className="text-[13px] space-y-2">
            {r.findings.filter((f) => f.conditional).map((f) => <li key={f.id}><Link to={`/findings/${f.id}`}>{f.title}</Link> <span className="text-ink-2">— conditional {fmtUSD(f.conditional!.minCents)}–{fmtUSD(f.conditional!.maxCents)}</span></li>)}
            {r.followUps.filter((x) => x.amountCents).map((x) => <li key={x.id}><span className="font-medium">{x.customer}:</span> <span className="text-ink-2">{x.title} ({fmtUSD(Math.abs(x.amountCents!))} {x.amountCents! > 0 ? 'underbilled' : 'overbilled'}) — later service</span></li>)}
          </ul>
        </Collapse>
      </CollapseGroup>
    </div>
  );
}

/** Revenue bridge (waterfall): booked revenue → each proposed correction → proposed revenue. */
function RevenueBridge({ ctx }: { ctx: Ctx }) {
  const { r } = ctx;
  const t = r.totals;
  const booked = t.bookedPlatformRevenueCents + t.bookedUsageRevenueCents;
  const steps = largestFirst(r.findings.filter((f) => f.revenueImpactCents !== 0 && !f.conditional), (f) => f.revenueImpactCents, (f) => f.id);
  const proposed = booked + steps.reduce((s, f) => s + f.revenueImpactCents, 0);
  if (!steps.length) return null;
  // running totals; the axis is zoomed to the change (booked revenue is far larger than any correction)
  let run = booked;
  const bars = steps.map((f) => { const from = run; run += f.revenueImpactCents; return { f, from, to: run }; });
  const vals = [booked, proposed, ...bars.flatMap((b) => [b.from, b.to])];
  const span = Math.max(...vals) - Math.min(...vals) || 1;
  const lo = Math.min(...vals) - span * 0.9, hi = Math.max(...vals) + span * 0.15;
  const y = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const H = 150;
  const col = (key: string, top: number, bottom: number, cls: string, label: ReactNode, value: ReactNode, sub?: ReactNode, href?: string, anchor?: boolean, inLvl?: number, outLvl?: number) => {
    const body = (
      <>
        <div className="relative w-full" style={{ height: H }}>
          <div className="absolute left-1/2 -translate-x-1/2 text-[12px] font-medium whitespace-nowrap num" style={{ bottom: `calc(${top}% + 4px)` }}>{value}</div>
          {inLvl != null && <div className="absolute left-0 w-[28%] border-t border-dashed border-ink-3/50" style={{ bottom: `${inLvl}%` }} />}
          {outLvl != null && <div className="absolute right-0 w-[28%] border-t border-dashed border-ink-3/50" style={{ bottom: `${outLvl}%` }} />}
          <div className={cx('absolute left-[28%] right-[28%] rounded-[3px]', cls)} style={{ bottom: `${bottom}%`, height: `${Math.max(top - bottom, 1.2)}%` }} />
          {anchor && <div className="absolute left-[24%] right-[24%] h-[4px] bg-surface" style={{ bottom: '12%', transform: 'skewY(-8deg)' }} />}
        </div>
        <div className="text-[12px] text-center mt-2 leading-tight"><div className="font-medium text-ink truncate">{label}</div>{sub && <div className="text-ink-3 line-clamp-2">{sub}</div>}</div>
      </>
    );
    return href ? <a key={key} href={href} className="flex-1 min-w-0 rounded-ctl hover:bg-surface-2 px-1 pb-1">{body}</a> : <div key={key} className="flex-1 min-w-0 px-1 pb-1">{body}</div>;
  };
  return (
    <Card title="Revenue Bridge" sub={`Booked ${r.month.label} revenue to proposed, one correction at a time`} className="mb-4"
      right={<span className="flex items-center gap-3 text-[12px] text-ink-3"><span className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-sm bg-accent" />Increase</span><span className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-sm bg-amber" />Decrease</span></span>}>
      <div className="flex items-start gap-1 border-b border-line">
        {col('booked', y(booked), 0, 'bg-ink-3/35', 'Booked', fmtUSD(booked), 'in NetSuite', undefined, true, undefined, y(booked))}
        {bars.map(({ f, from, to }) => col(f.id, y(Math.max(from, to)), y(Math.min(from, to)), f.revenueImpactCents > 0 ? 'bg-accent/85' : 'bg-amber/85',
          (f.customer?.name ?? 'Unverified').replace(/, Inc\.$/, ''), fmtUSD(f.revenueImpactCents, { sign: true }), f.label, `#/findings/${f.id}`, false, y(from), y(to)))}
        {col('proposed', y(proposed), 0, 'bg-ink-2', 'Proposed', fmtUSD(proposed), `${fmtUSD(proposed - booked, { sign: true })} total`, undefined, true, y(proposed))}
      </div>
      <div className="text-[12px] text-ink-3 mt-2">Scale zoomed to the corrections (break on the total bars). Click a correction to open its finding.</div>
    </Card>
  );
}
