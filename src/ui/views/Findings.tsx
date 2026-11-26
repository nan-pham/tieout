import { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { Ctx } from '../../App';
import type { Finding } from '../../engine/findings';
import { fmtUSD } from '../../engine/util';
import { reviewerName } from '../decisions';
import { Btn, Card, Link, Money, PageHead, Pill, Source, classLabel, classTone, cx, kindTone } from '../kit';
import { JETable } from './Close';

export default function Findings({ ctx, id }: { ctx: Ctx; id?: string }) {
  const { r } = ctx;
  const [cls, setCls] = useState<'all' | Finding['classification']>('all');
  const sel = r.findings.find((f) => f.id === id) ?? r.findings[0];
  const list = r.findings.filter((f) => cls === 'all' || f.classification === cls);
  return (
    <div>
      <PageHead title="Findings" sub="Errors, valid explanations and open questions — each with the customer, affected period, supportable amount, evidence and the next step for the right team. Confirmed amounts and conditional exposure are never combined." />
      <div className="flex gap-2 mb-3">
        {(['all', 'error', 'needs_info', 'valid'] as const).map((k) => (
          <button key={k} onClick={() => setCls(k)} className={cx('px-3 py-1 rounded-ctl border text-[13px]', cls === k ? 'bg-accent text-white border-accent' : 'bg-surface border-line-2 text-ink-2')}>
            {k === 'all' ? `All (${r.findings.length})` : `${classLabel[k]} (${r.findings.filter((f) => f.classification === k).length})`}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[360px_1fr] gap-5 items-start">
        <Card pad={false} className="sticky top-4">
          {list.map((f) => (
            <a key={f.id} href={`#/findings/${f.id}`} className={cx('block px-4 py-3 border-b border-line last:border-0', f.id === sel?.id ? 'bg-accent-wash' : 'hover:bg-surface-2')}>
              <div className="flex items-center gap-2"><span className="num text-[11.5px] text-ink-3">{f.id}</span><Pill t={classTone[f.classification]}>{classLabel[f.classification]}</Pill>{ctx.decisions[f.id] && <Pill t={ctx.decisions[f.id].status === 'approved' ? 'green' : 'red'}>{ctx.decisions[f.id].status}</Pill>}</div>
              <div className="font-medium mt-1">{f.customer?.name ?? 'Unverified workspace'}</div>
              <div className="text-[12.5px] text-ink-2 line-clamp-2">{f.title}</div>
              {f.classification !== 'valid' && <div className="text-[12px] mt-1">{f.conditional ? <span className="text-blue">Conditional {fmtUSD(f.conditional.minCents)}–{fmtUSD(f.conditional.maxCents)}</span> : <>Billing <Money c={f.billingImpactCents} sign /> · Revenue <Money c={f.revenueImpactCents} sign dim0 /></>}</div>}
            </a>
          ))}
        </Card>
        {sel && <FindingDetail ctx={ctx} f={sel} />}
      </div>
    </div>
  );
}

function FindingDetail({ ctx, f }: { ctx: Ctx; f: Finding }) {
  const { r, decisions, setDecision } = ctx;
  const [note, setNote] = useState('');
  const d = decisions[f.id];
  const docs = r.billingDocs.filter((x) => f.billingDocIds.includes(x.id));
  const jes = r.journalEntries.filter((x) => f.jeIds.includes(x.id));
  const fus = r.followUps.filter((x) => f.followUpIds.includes(x.id));
  const needsApproval = docs.length > 0 || jes.length > 0;
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center gap-2 flex-wrap"><span className="num text-ink-3">{f.id}</span><Pill t={classTone[f.classification]}>{classLabel[f.classification]}</Pill><Pill t={kindTone[f.kind]}>{f.kind}</Pill><Pill>{f.priority} priority</Pill><Pill>Service: {f.servicePeriod}</Pill></div>
        <h2 className="text-[19px] font-semibold mt-2">{f.title}</h2>
        <div className="text-ink-2 mt-0.5">{f.customer ? <Link to={`/customer/${f.customer.nsId}`}>{f.customer.name}</Link> : 'No verified customer'} · {f.rule}</div>
        <p className="mt-3">{f.summary}</p>
        <p className="mt-2 text-ink-2"><span className="font-semibold text-ink">Root cause: </span>{f.rootCause}</p>
        <div className="grid grid-cols-3 gap-3 mt-4">
          <div className="border border-line rounded-card p-3"><div className="text-[11px] uppercase font-semibold text-ink-3">Billing (confirmed)</div><div className="text-[18px] font-semibold mt-1"><Money c={f.billingImpactCents} sign dim0 /></div><div className="text-[12px] text-ink-3">{f.billingImpactCents > 0 ? 'underbilled' : f.billingImpactCents < 0 ? 'overbilled' : 'no billing change'}</div></div>
          <div className="border border-line rounded-card p-3"><div className="text-[11px] uppercase font-semibold text-ink-3">{r.month.label} revenue</div><div className="text-[18px] font-semibold mt-1"><Money c={f.revenueImpactCents} sign dim0 /></div><div className="text-[12px] text-ink-3">{f.revenueImpactCents ? 'adjust October' : 'no October revenue change'}</div></div>
          <div className={cx('border rounded-card p-3', f.conditional ? 'border-blue-line bg-blue-wash' : 'border-line')}><div className="text-[11px] uppercase font-semibold text-ink-3">Conditional exposure</div><div className="text-[18px] font-semibold mt-1 num">{f.conditional ? `${fmtUSD(f.conditional.minCents)} – ${fmtUSD(f.conditional.maxCents)}` : '—'}</div><div className="text-[12px] text-ink-3">{f.conditional ? 'not in totals' : 'none'}</div></div>
        </div>
        {f.conditional && <p className="text-[12.5px] text-blue mt-2">{f.conditional.note}</p>}
        <div className="mt-4 bg-surface-2 border border-line rounded-card p-3 text-[13px]"><span className="font-semibold">What this does to {r.month.label}'s books: </span>{f.booksNote}</div>
      </Card>

      <div className="grid grid-cols-2 gap-4">
        <Card title="Calculation" sub="Recomputed from source; rounding once, half up">
          <table className="tbl text-[13px]"><tbody>{f.calc.map((x, i) => <tr key={i} className={x.strong ? 'font-semibold' : ''}><td className={x.strong ? '' : 'text-ink-2'}>{x.label}</td><td className="r num whitespace-nowrap">{x.value}</td></tr>)}</tbody></table>
        </Card>
        <Card title="Evidence" sub="Trace each input to its file and row">
          {f.evidence.map((e, i) => <Source key={i} s={e.source} label={e.label} />)}
        </Card>
      </div>

      <Card title="Recommended actions">
        <table className="tbl text-[13px]"><thead><tr><th style={{ width: 170 }}>Team</th><th>Action</th></tr></thead>
          <tbody>{f.actions.map((a, i) => <tr key={i}><td><Pill t={a.team === 'Billing' ? 'amber' : a.team === 'Revenue Accounting' ? 'purple' : a.team === 'Product Operations' ? 'blue' : 'gray'}>{a.team}</Pill></td><td>{a.action}</td></tr>)}</tbody></table>
        {docs.length > 0 && (
          <div className="mt-4">
            <div className="text-[12px] font-semibold uppercase tracking-wide text-ink-3 mb-1">Proposed billing document</div>
            {docs.map((x) => <div key={x.id} className="border border-line rounded-card p-3 text-[13px] mb-2"><div className="flex justify-between"><span className="font-semibold">{x.id} · {x.type}</span><Money c={x.amountCents} className="font-semibold" /></div><div className="text-ink-2">{x.description} · against {x.against} · {x.servicePeriod} service · {x.issue}</div><div className="text-ink-3 text-[12px] mt-1">When posted: {x.postingNote}</div></div>)}
          </div>
        )}
        {jes.length > 0 && <div className="mt-4"><div className="text-[12px] font-semibold uppercase tracking-wide text-ink-3 mb-1">Proposed {r.month.glPeriod} journal entries</div>{jes.map((j) => <JETable key={j.id} j={j} />)}</div>}
        {fus.length > 0 && <div className="mt-4"><div className="text-[12px] font-semibold uppercase tracking-wide text-ink-3 mb-1">Follow-ups (later service)</div><ul className="text-[13px] list-disc ml-5">{fus.map((x) => <li key={x.id}><span className="font-medium">{x.title}</span> — <span className="text-ink-2">{x.detail}</span>{x.amountCents ? <> (<Money c={x.amountCents} />)</> : null}</li>)}</ul></div>}
      </Card>

      {needsApproval && (
        <Card title="Controller decision" sub="Corrections are recommendations until approved. Decisions are saved in this browser and included in the export.">
          {d ? (
            <div className="flex items-center gap-3"><Pill t={d.status === 'approved' ? 'green' : 'red'}>{d.status}</Pill><span className="text-[13px] text-ink-2">{d.by} · {new Date(d.at).toLocaleString()}{d.note ? ` · “${d.note}”` : ''}</span><Btn kind="ghost" onClick={() => setDecision(f.id, null)}>Undo</Btn></div>
          ) : (
            <div className="flex items-center gap-2">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="flex-1 border border-line-2 rounded-ctl px-3 py-1.5 text-[13px]" />
              <Btn kind="primary" onClick={() => setDecision(f.id, { status: 'approved', by: reviewerName(), at: new Date().toISOString(), note })}><Check size={15} /> Approve correction</Btn>
              <Btn onClick={() => setDecision(f.id, { status: 'rejected', by: reviewerName(), at: new Date().toISOString(), note })}><X size={15} /> Reject</Btn>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
