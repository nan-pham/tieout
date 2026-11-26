import { Check } from 'lucide-react';
import type { Ctx } from '../../App';
import { fmtDate, fmtInt, fmtRate, fmtUSD } from '../../engine/util';
import { reviewerName } from '../decisions';
import { Btn, Card, PageHead, Pill, Source } from '../kit';

export default function Contracts({ ctx }: { ctx: Ctx }) {
  const { r, decisions, setDecision } = ctx;
  const docs = [...r.customers.map((c) => ({ c, id: c.order.documentId.value })), ...r.customers.flatMap((c) => c.amendments.map((a) => ({ c, id: a.doc.documentId.value })))];
  const confirmed = docs.filter((d) => decisions[`term:${d.id}`]?.status === 'confirmed').length;
  return (
    <div>
      <PageHead title="Contract terms" sub="Terms are read from the executed PDFs by fixed rules (no AI at run time) and cross-checked to the register and Salesforce. Each value shows the exact line it came from; a reviewer confirms each document once." right={<Pill t={confirmed === docs.length ? 'green' : 'amber'}>{confirmed}/{docs.length} documents confirmed</Pill>} />
      <div className="space-y-3">
        {r.customers.map((c) => {
          const o = c.order;
          const k = `term:${o.documentId.value}`;
          return (
            <Card key={c.nsId} pad={false}>
              <div className="grid grid-cols-[230px_1fr_150px] gap-4 px-5 py-3 items-start">
                <div><div className="font-medium">{c.name}</div><div className="num text-[11.5px] text-ink-3">{o.documentId.value} · {o.contractId.value}</div></div>
                <div className="text-[13px]">
                  <div>{fmtDate(o.serviceStart.value)} – {fmtDate(o.serviceEndInclusive.value)} · Platform {fmtUSD(o.platformFeeCents.value)}/{o.platformFeeUnit} ({o.billingFrequency.value}, invoiced from {fmtDate(o.firstPlatformInvoice.value)}) · {fmtInt(o.includedRuns.value)} runs/month · {fmtRate(o.overageRateMicros.value)}/excess run</div>
                  <details className="mt-1"><summary className="text-accent cursor-pointer text-[12.5px]">Source lines</summary>
                    <Source s={o.serviceStart.source} label="Term" /><Source s={o.platformFeeCents.source} label="Platform fee" /><Source s={o.firstPlatformInvoice.source} label="Invoicing" /><Source s={o.overageRateMicros.source} label="Rate" /><Source s={o.includedRuns.source} label="Allowance" /><Source s={o.serviceEndExclusive.source} label="End boundary" />
                  </details>
                  {c.amendments.map((a) => {
                    const ka = `term:${a.doc.documentId.value}`;
                    return (
                      <div key={ka} className="mt-2 border-l-2 border-accent-line pl-3">
                        <div className="flex items-center gap-2"><span className="font-medium">{a.doc.documentId.value}</span><span className="text-ink-3">effective {fmtDate(a.doc.effectiveFrom.value)}</span>{a.loadedToBilling ? <Pill t="green">loaded</Pill> : <Pill t="red">not loaded to billing</Pill>}
                          {decisions[ka] ? <Pill t="green"><Check size={12} /> confirmed</Pill> : <Btn kind="ghost" className="!py-0.5" onClick={() => setDecision(ka, { status: 'confirmed', by: reviewerName(), at: new Date().toISOString() })}>Confirm</Btn>}</div>
                        {a.doc.changes.map((ch) => <div key={ch.term} className="text-[12.5px] text-ink-2">{ch.term}: {ch.previous} → <span className="text-ink font-medium">{ch.amended}</span></div>)}
                      </div>
                    );
                  })}
                </div>
                <div className="text-right">{decisions[k] ? <div><Pill t="green"><Check size={12} /> confirmed</Pill><div className="text-[11px] text-ink-3 mt-1">{decisions[k].by}</div></div> : <Btn onClick={() => setDecision(k, { status: 'confirmed', by: reviewerName(), at: new Date().toISOString() })}><Check size={14} /> Confirm</Btn>}</div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
