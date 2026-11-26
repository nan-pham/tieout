import { Download } from 'lucide-react';
import type { Ctx } from '../../App';
import type { ProposedJE } from '../../engine/findings';
import { Btn, Card, Link, Money, PageHead, Pill, kindTone } from '../kit';
import { downloadJECsv } from '../export';

export function JETable({ j }: { j: ProposedJE }) {
  return (
    <div className="border border-line rounded-card mb-3 overflow-hidden">
      <div className="flex justify-between items-center px-3 py-2 bg-surface-2 border-b border-line text-[13px]">
        <div><span className="font-semibold num">{j.id}</span> · {j.customer.name} · <span className="text-ink-2">{j.memo}</span></div>
        <span className="text-ink-3 text-[12px]">{j.postingPeriod} · dated {j.date} · <Link to={`/findings/${j.findingId}`}>{j.findingId}</Link></span>
      </div>
      <table className="tbl text-[13px]">
        <thead><tr><th>Account</th><th>Line memo</th><th className="r">Debit</th><th className="r">Credit</th></tr></thead>
        <tbody>{j.lines.map((l, i) => <tr key={i}><td><span className="num">{l.account}</span> {l.accountName}</td><td className="text-ink-2">{l.memo}</td><td className="r">{l.debitCents ? <Money c={l.debitCents} /> : ''}</td><td className="r">{l.creditCents ? <Money c={l.creditCents} /> : ''}</td></tr>)}</tbody>
      </table>
      <div className="px-3 py-2 text-[12px] text-ink-3 border-t border-line num">{j.calc}</div>
    </div>
  );
}

export default function Close({ ctx }: { ctx: Ctx }) {
  const { r, decisions } = ctx;
  const M = r.month.label;
  const errors = r.findings.filter((f) => f.classification === 'error');
  const under = errors.filter((f) => f.billingImpactCents > 0), over = errors.filter((f) => f.billingImpactCents < 0);
  const byAcct = new Map<string, number>();
  for (const j of r.journalEntries) for (const l of j.lines) byAcct.set(`${l.account} ${l.accountName}`, (byAcct.get(`${l.account} ${l.accountName}`) ?? 0) + l.debitCents - l.creditCents);
  const noRev = errors.filter((f) => f.billingImpactCents !== 0 && f.revenueImpactCents === 0);
  return (
    <div>
      <PageHead title={`${M} close summary`} sub={`What changes ${M}'s books, what doesn't, and why. Proposed billing documents carry ${r.month.nextGlPeriod} issue dates; supported ${M}-service accounting corrections post to ${r.month.glPeriod}. Nothing here is posted — all items await Controller approval.`} right={<Btn onClick={() => downloadJECsv(r)}><Download size={15} /> Journal entries (.csv)</Btn>} />
      <div className="grid grid-cols-2 gap-5 mb-5">
        {[['Underbilling', under, 'red'] as const, ['Overbilling', over, 'amber'] as const].map(([label, fs, t]) => (
          <Card key={label} title={`${label} — ${M} service`} right={<Pill t={t}><Money c={Math.abs(fs.reduce((s, f) => s + f.billingImpactCents, 0))} /></Pill>}>
            <table className="tbl text-[13px]"><thead><tr><th>Customer</th><th>Cause</th><th className="r">Billing</th><th className="r">{M} revenue</th></tr></thead>
              <tbody>{fs.map((f) => <tr key={f.id}><td><Link to={`/findings/${f.id}`}>{f.customer?.name}</Link></td><td className="text-ink-2">{f.rule}</td><td className="r"><Money c={f.billingImpactCents} sign /></td><td className="r"><Money c={f.revenueImpactCents} sign dim0 /></td></tr>)}</tbody></table>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-[1fr_380px] gap-5">
        <div>
          <Card title={`Proposed ${r.month.glPeriod} journal entries`} sub="One customer per entry; never netted across customers or between platform assets and usage. Each line shows its calculation.">
            {r.journalEntries.map((j) => <div key={j.id} className="relative">{decisions[j.findingId] && <span className="absolute right-2 -top-1"><Pill t={decisions[j.findingId].status === 'approved' ? 'green' : 'red'}>{decisions[j.findingId].status}</Pill></span>}<JETable j={j} /></div>)}
            <div className="text-[12.5px] font-semibold uppercase tracking-wide text-ink-3 mt-4 mb-1">Net effect by account</div>
            <table className="tbl text-[13px]"><thead><tr><th>Account</th><th className="r">Net debit</th><th className="r">Net credit</th></tr></thead><tbody>{[...byAcct.entries()].map(([a, v]) => <tr key={a}><td>{a}</td><td className="r">{v > 0 ? <Money c={v} /> : ''}</td><td className="r">{v < 0 ? <Money c={-v} /> : v === 0 ? <span className="text-ink-3 text-[12px]">nets to zero</span> : ''}</td></tr>)}</tbody></table>
          </Card>
        </div>
        <div className="space-y-5">
          <Card title={`Billing corrections that need no further ${M} revenue entry`}>
            <ul className="text-[13px] space-y-3">
              {noRev.map((f) => <li key={f.id}><Link to={`/findings/${f.id}`} className="font-medium">{f.customer?.name}</Link><div className="text-ink-2">{f.booksNote}</div></li>)}
              {r.findings.filter((f) => f.kind === 'Billing correction + October adjustment').map((f) => <li key={f.id + 'b'}><span className="font-medium">{f.customer?.name}:</span> <span className="text-ink-2">the {r.month.label} entry above is the only revenue effect. The {r.month.nextGlPeriod} {r.billingDocs.find((d) => d.findingId === f.id)?.type.toLowerCase()} posts {r.billingDocs.find((d) => d.findingId === f.id)?.postingNote}.</span></li>)}
            </ul>
          </Card>
          <Card title="Proposed billing documents" sub={`${r.month.nextGlPeriod} issue dates · supplemental invoices and linked credit notes; finalized invoices are never edited`}>
            {r.billingDocs.map((d) => <div key={d.id} className="py-2 border-b border-line last:border-0 text-[13px]"><div className="flex justify-between"><span><span className="num text-ink-3">{d.id}</span> <span className="font-medium">{d.customer.name}</span></span><Money c={d.amountCents} /></div><div className="text-ink-2">{d.type} · {d.description}</div></div>)}
          </Card>
          <Card title="Revenue plan updates">
            {r.customers.filter((c) => c.revenue.planNeedsUpdate).map((c) => <div key={c.nsId} className="text-[13px]"><span className="font-medium">{c.name}</span> — <span className="text-ink-2">{c.revenue.plan?.planId}: {c.revenue.planNeedsUpdate!.reason}.</span></div>)}
            {!r.customers.some((c) => c.revenue.planNeedsUpdate) && <p className="text-ink-2 text-[13px]">None.</p>}
          </Card>
          <Card title={`Not in ${M} totals`}>
            <ul className="text-[13px] space-y-2">
              {r.findings.filter((f) => f.conditional).map((f) => <li key={f.id}><Pill t={kindTone[f.kind]}>{f.kind}</Pill> <Link to={`/findings/${f.id}`}>{f.title}</Link> — conditional <Money c={f.conditional!.minCents} />–<Money c={f.conditional!.maxCents} /></li>)}
              {r.followUps.filter((x) => x.amountCents).map((x) => <li key={x.id}><Pill>Later service</Pill> {x.customer}: {x.title} (<Money c={x.amountCents!} />)</li>)}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
