import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BadgeCheck, BookOpen, Check, ClipboardList, FileText, Receipt, RotateCcw, ShieldQuestion, X } from 'lucide-react';
import type { Ctx } from '../../App';
import type { Finding } from '../../engine/findings';
import type { Team } from '../../engine/types';
import { fmtUSD } from '../../engine/util';
import { reviewerName } from '../decisions';
import { Avatar, Btn, Card, Collapse, Link, Money, PageHead, Pill, Source, cx, CollapseGroup, FilterChip, SignOff, reveal, useToast } from '../kit';
import { JETable } from './Close';
import { evRank } from './Report';

type Tab = 'action' | 'approved' | 'explained';
type Sub = 'all' | 'under' | 'over' | 'info';
/** Team icons stay neutral gray: color is reserved for status and money direction. */
const TEAM_ICON: Record<string, typeof Receipt> = { Billing: Receipt, 'Revenue Accounting': BookOpen, 'Product Operations': ShieldQuestion, Controller: BadgeCheck };
const TEAMS: Team[] = ['Billing', 'Revenue Accounting', 'Product Operations', 'Controller'];
export const needsApproval = (f: Finding) => f.billingDocIds.length > 0 || f.jeIds.length > 0;
const short = (n?: string) => (n ?? 'Unverified workspace').replace(/, Inc\.$/, '');

function fromLegacy(filter?: string): { tab: Tab; sub: Sub } {
  switch (filter) {
    case 'under': return { tab: 'action', sub: 'under' };
    case 'over': return { tab: 'action', sub: 'over' };
    case 'needs_info': return { tab: 'action', sub: 'info' };
    case 'valid': return { tab: 'explained', sub: 'all' };
    case 'approved': return { tab: 'approved', sub: 'all' };
    default: return { tab: 'action', sub: 'all' };
  }
}

export default function Findings({ ctx, id, filter }: { ctx: Ctx; id?: string; filter?: string }) {
  const { r, decisions } = ctx;
  const init = fromLegacy(filter);
  const [tab, setTab] = useState<Tab>(init.tab);
  const [sub, setSub] = useState<Sub>(init.sub);
  const [team, setTeam] = useState<Team | ''>('');
  useEffect(() => { const x = fromLegacy(filter); setTab(x.tab); setSub(x.sub); }, [filter]);
  const isApproved = (f: Finding) => decisions[f.id]?.status === 'approved';
  const inTab = (f: Finding, t: Tab) => t === 'explained' ? f.classification === 'valid' : t === 'approved' ? f.classification !== 'valid' && isApproved(f) : f.classification !== 'valid' && !isApproved(f);
  const inSub = (f: Finding) => sub === 'all' ? true : sub === 'under' ? f.billingImpactCents > 0 : sub === 'over' ? f.billingImpactCents < 0 : f.classification === 'needs_info';
  const list = r.findings.filter((f) => inTab(f, tab) && inSub(f) && (!team || f.actions.some((a) => a.team === team)))
    .sort((a, b) => Number(!!a.conditional) - Number(!!b.conditional) || Math.abs(b.billingImpactCents) + Math.abs(b.revenueImpactCents) - Math.abs(a.billingImpactCents) - Math.abs(a.revenueImpactCents));
  const sel = r.findings.find((f) => f.id === id) ?? list[0];
  const toBill = list.reduce((s, f) => s + (f.classification === 'error' && f.billingImpactCents > 0 ? f.billingImpactCents : 0), 0);
  const toCredit = list.reduce((s, f) => s + (f.classification === 'error' && f.billingImpactCents < 0 ? -f.billingImpactCents : 0), 0);
  const reportQs = new URLSearchParams({ ...(team ? { team } : {}), ...(sub === 'under' || sub === 'over' ? { filter: sub } : tab === 'explained' ? { filter: 'valid' } : {}) }).toString();

  return (
    <div className="max-w-[1120px]">
      <PageHead title="Findings" sub="Approve or reject each correction"
        right={<Btn onClick={() => { window.location.hash = `/report${reportQs ? `?${reportQs}` : ''}`; }}><FileText size={15} /> Findings Report</Btn>} />
      <div className="flex items-center gap-1 border-b border-line mb-4">
        {([['action', 'Needs Action'], ['approved', 'Approved'], ['explained', 'Explained']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} onClick={() => { setTab(k); setSub('all'); window.location.hash = '/findings'; }} className={cx('px-3 py-2.5 text-[14px] -mb-px border-b-2 flex items-center gap-2', tab === k ? 'border-accent text-ink font-medium' : 'border-transparent text-ink-2 hover:text-ink')}>
            {l}<span className={cx('text-[12px] rounded-full px-1.5', tab === k ? 'bg-accent-wash text-accent-ink' : 'bg-surface-3 text-ink-3')}>{r.findings.filter((f) => inTab(f, k)).length}</span>
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2 pb-1.5">
          {tab === 'action' && (
            <FilterChip label="Type" value={sub} empty={'all' as Sub} onChange={setSub} options={[{ value: 'all' as Sub, label: 'All types' }, { value: 'under' as Sub, label: 'Underbilled' }, { value: 'over' as Sub, label: 'Overbilled' }, { value: 'info' as Sub, label: 'Needs information' }]} />
          )}
          <FilterChip label="Team" value={team as string} empty="" onChange={(v) => setTeam(v as Team | '')} options={[{ value: '', label: 'All teams' }, ...TEAMS.map((t) => ({ value: t as string, label: t }))]} />
        </div>
      </div>

      <div className="grid grid-cols-[340px_1fr] gap-5 items-start">
        <div>
          <div className="text-[13px] text-ink-3 mb-2 px-1">
            <div>{list.length > 1 && <span className="float-right">Largest first</span>}{list.length} item{list.length === 1 ? '' : 's'}</div>
            {(toBill || toCredit) ? <div className="mt-0.5">{toBill ? <>To bill <span className="text-teal font-medium">{fmtUSD(toBill)}</span></> : null}{toBill && toCredit ? ' · ' : null}{toCredit ? <>to credit <span className="text-amber font-medium">{fmtUSD(toCredit)}</span></> : null}</div> : null}
          </div>
          <Card pad={false} className="sticky top-4 overflow-hidden">
            {list.length === 0 && (
              <div className="px-5 py-10 text-center">
                <Check size={22} className="mx-auto text-green" />
                <div className="font-medium mt-2">{tab === 'action' ? 'All caught up' : 'Nothing here yet'}</div>
                <div className="text-[13px] text-ink-2 mt-1">{tab === 'action' ? 'Every correction is approved. Export the workpaper and entries.' : tab === 'approved' ? 'Approved corrections will appear here.' : ''}</div>
              </div>
            )}
            {list.map((f) => (
              <a key={f.id} href={`#/findings/${f.id}${filter ? `?filter=${filter}` : ''}`} className={cx('flex items-center gap-3 px-4 py-3 border-b border-line last:border-0', f.id === sel?.id ? 'bg-accent-wash' : 'hover:bg-surface-2')}>
                {f.customer ? <Avatar name={f.customer.name} /> : <span className="w-[30px] h-[30px] rounded-full bg-blue-wash text-blue grid place-items-center"><ShieldQuestion size={15} /></span>}
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">{short(f.customer?.name)}</div>
                  <div className="text-[13px] text-ink-2 leading-snug line-clamp-2">{f.label}</div>
                </div>
                <div className="text-right text-[13px] shrink-0">
                  {f.classification === 'valid' ? <span className="text-ink-3">—</span> : f.conditional || f.classification === 'needs_info' ? <span className="text-blue">Pending</span> : <Money c={f.billingImpactCents} sign className={cx('font-medium', f.billingImpactCents > 0 ? 'text-teal' : 'text-amber')} />}
                  {isApproved(f) && <div><Pill t="green">Approved</Pill></div>}
                </div>
              </a>
            ))}
          </Card>
        </div>
        {sel ? <FindingDetail key={sel.id} ctx={ctx} f={sel} next={(() => { const i = list.findIndex((x) => x.id === sel.id); return i < 0 ? undefined : (list[i + 1] ?? list[i - 1])?.id; })()} /> : <div />}
      </div>
    </div>
  );
}

function FindingDetail({ ctx, f, next }: { ctx: Ctx; f: Finding; next?: string }) {
  const toast = useToast();
  const { r, decisions, setDecision } = ctx;
  const [note, setNote] = useState('');
  const [needReason, setNeedReason] = useState(false);
  const [jeOpen, setJeOpen] = useState(false);
  const noteRef = useRef<HTMLInputElement>(null);
  const d = decisions[f.id];
  const docs = r.billingDocs.filter((x) => f.billingDocIds.includes(x.id));
  const jes = r.journalEntries.filter((x) => f.jeIds.includes(x.id));
  const fus = r.followUps.filter((x) => f.followUpIds.includes(x.id));
  const M = r.month.label;
  const clearTasks = () => f.actions.forEach((_, i) => setDecision(`task:${f.id}:${i}`, null));
  const go = (id?: string) => { if (id) window.location.hash = `/findings/${id}`; };
  const approve = () => {
    setDecision(f.id, { status: 'approved', by: reviewerName(), at: new Date().toISOString(), note });
    toast({ text: <>Approved <span className="font-medium">{short(f.customer?.name)}</span></>, undo: () => { setDecision(f.id, null); clearTasks(); go(f.id); } });
    go(next);
  };
  const reject = () => {
    // a rejection needs a reason on record (audit trail); approval notes stay optional
    if (!note.trim()) { setNeedReason(true); noteRef.current?.focus(); return; }
    setDecision(f.id, { status: 'rejected', by: reviewerName(), at: new Date().toISOString(), note }); clearTasks();
    toast({ text: <>Rejected <span className="font-medium">{short(f.customer?.name)}</span></>, undo: () => setDecision(f.id, null) });
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-start gap-4">
          {f.customer ? <Avatar name={f.customer.name} size={44} /> : <span className="w-11 h-11 rounded-full bg-blue-wash text-blue grid place-items-center"><ShieldQuestion size={20} /></span>}
          <div className="flex-1 min-w-0">
            <div className="text-[13px] text-ink-2">{f.customer ? <Link to={`/billing/${f.customer.nsId}`}>{f.customer.name}</Link> : 'No verified customer'} · {f.servicePeriod.replace(r.month.glPeriod, M)}</div>
            <h2 className="text-[22px] font-semibold tracking-tight leading-tight mt-0.5">{f.label}</h2>
          </div>
          <div className="text-right shrink-0">
            {f.classification === 'valid' ? <Pill t="green">No action</Pill> : f.classification === 'needs_info' && !f.conditional ? <Pill t="blue">Needs information</Pill> : f.conditional ? <><div className="text-[12px] text-ink-3">If billable</div><div className="text-[18px] font-semibold text-blue num">Up to {fmtUSD(f.conditional.maxCents)}</div></> : <><div className={cx('text-[12px]', f.billingImpactCents > 0 ? 'text-teal' : f.billingImpactCents < 0 ? 'text-amber' : 'text-ink-3')}>{f.billingImpactCents > 0 ? 'To bill' : f.billingImpactCents < 0 ? 'To credit' : 'Billing'}</div><div className="text-[24px] font-semibold"><Money c={Math.abs(f.billingImpactCents)} dim0 /></div></>}
          </div>
        </div>

        {f.facts.length > 0 && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 mt-5">
            {f.facts.map((x) => <div key={x.label}><dt className="text-[13px] text-ink-3">{x.label}</dt><dd className={cx('text-[14px] font-medium mt-0.5', x.bad && 'text-red')}>{x.value}</dd></div>)}
          </dl>
        )}

        {f.flow.length > 0 && (
          <div className="mt-5 flex items-stretch gap-2">
            {f.flow.map((x, i) => (
              <div key={x.label} className="flex items-center gap-2 flex-1 min-w-0">
                <div className={cx('flex-1 rounded-ctl px-3 py-2.5', x.bad ? 'bg-amber-wash' : 'bg-surface-2')}>
                  <div className="text-[12px] text-ink-3">{x.label}</div>
                  <Money c={x.cents} className={cx('text-[16px] font-semibold block', x.bad && 'text-amber')} />
                </div>
                {i < f.flow.length - 1 && <ArrowRight size={14} className="text-ink-3 shrink-0" />}
              </div>
            ))}
          </div>
        )}

        {(docs.length > 0 || jes.length > 0) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {docs.map((x) => <span key={x.id} className="inline-flex items-center gap-1.5 rounded-full bg-surface-3 px-3 py-1 text-[13px]"><FileText size={13} className="text-ink-3" />{x.type} <span className="font-semibold num">{fmtUSD(x.amountCents)}</span> <span className="text-ink-3">· {r.month.nextLabel}</span></span>)}
            {jes.map((j) => <button key={j.id} onClick={() => { setJeOpen(true); reveal(`je-${f.id}`); }} className="inline-flex items-center gap-1.5 rounded-full bg-accent-wash text-accent-ink px-3 py-1 text-[13px] hover:bg-accent/15">{j.plain} <span className="font-semibold num">{fmtUSD(j.lines.reduce((s, l) => s + l.debitCents, 0))}</span> <span className="opacity-70">· books</span></button>)}
          </div>
        )}

        {f.classification !== 'valid' && (
          <div className="mt-5 pt-4 border-t border-line">
            {d ? (
              <div className="flex items-center gap-3">
                <Pill t={d.status === 'approved' ? 'green' : 'red'}>{d.status === 'approved' ? 'Approved' : 'Rejected'}</Pill>
                <span className="text-[13px] text-ink-2 flex-1">{d.by} · {new Date(d.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}{d.note ? ` · “${d.note}”` : ''}</span>
                <Btn kind="ghost" onClick={() => { setDecision(f.id, null); clearTasks(); }}><RotateCcw size={14} /> Undo</Btn>
              </div>
            ) : needsApproval(f) ? (
              <div className="flex items-center gap-2">
                <Btn kind="primary" onClick={approve} className="whitespace-nowrap shrink-0"><Check size={15} /> Approve: {f.action.label}</Btn>
                <Btn onClick={reject} className="hover:!text-red hover:!border-red/40 hover:!bg-red-wash"><X size={15} /> Reject</Btn>
                <input ref={noteRef} value={note} onChange={(e) => { setNote(e.target.value); if (e.target.value.trim()) setNeedReason(false); }} placeholder={needReason ? 'Reason (required)' : 'Add a note'} aria-invalid={needReason} className={cx('flex-1 w-0 min-w-0 bg-surface-2 rounded-ctl px-3 py-2 text-[13px] outline-none focus:ring-2', needReason ? 'ring-2 ring-red/50 placeholder:text-red' : 'focus:ring-accent-line')} />
              </div>
            ) : (
              <div className="flex items-center gap-3 text-[14px]"><Pill t="blue">Next step</Pill><span className="font-medium">{f.action.label}</span><span className="text-ink-3">· not in totals until resolved</span></div>
            )}
          </div>
        )}
      </Card>

      <Card title="Tasks" pad={false} right={needsApproval(f) ? <span className="text-[13px] text-ink-3">{f.actions.filter((_, i) => decisions[`task:${f.id}:${i}`]).length} of {f.actions.length} done</span> : undefined}>
        <div className="pt-1">
          {f.actions.map((a, i) => { const I = TEAM_ICON[a.team] ?? ClipboardList; return (
            <div key={i} className="flex gap-3 px-5 py-3 border-t border-line text-[14px] first:border-t-0">
              <span className="w-8 h-8 rounded-full bg-surface-3 text-ink-2 grid place-items-center shrink-0" title={a.team}><I size={15} /></span>
              <div className={cx('min-w-0 flex-1', decisions[`task:${f.id}:${i}`] && 'text-ink-3')}><div className="text-[12px] text-ink-3">{a.team}</div><div>{a.action}</div></div>
              {needsApproval(f) && <div className="pt-1.5"><SignOff d={decisions[`task:${f.id}:${i}`]} verb="Done" doLabel="Mark done"
                lockedTip={d?.status === 'approved' ? undefined : 'Approve the correction first'}
                onDo={() => setDecision(`task:${f.id}:${i}`, { status: 'done', by: reviewerName(), at: new Date().toISOString() })}
                onUndo={() => setDecision(`task:${f.id}:${i}`, null)} /></div>}
            </div>
          ); })}
        </div>
      </Card>

      <CollapseGroup>
      <Collapse title="Explain" meta="What happened, why, and the effect on the books">
        <p className="leading-relaxed">{f.summary}</p>
        <p className="mt-3 text-[14px] text-ink-2 leading-relaxed"><span className="font-medium text-ink">Why it happened. </span>{f.rootCause}</p>
        <p className="mt-2 text-[14px] text-ink-2 leading-relaxed"><span className="font-medium text-ink">Effect on this period's books. </span>{f.booksNote}</p>
        {f.conditional && <p className="mt-2 text-[14px] text-blue">{f.conditional.note}</p>}
        <div className="mt-3 text-[12px] text-ink-3">Finding <span className="mono">{f.id}</span> · {f.rule}</div>
      </Collapse>
      <Collapse title="Calculation" meta={`${f.calc.length} steps`}>
        <table className="tbl text-[13px]"><tbody>{f.calc.map((x, i) => <tr key={i} className={x.strong ? 'font-semibold' : ''}><td className={x.strong ? '' : 'text-ink-2'}>{x.label}</td><td className="r num whitespace-nowrap">{x.value}</td></tr>)}</tbody></table>
      </Collapse>
      <Collapse title="Evidence" meta={`${f.evidence.length} source${f.evidence.length === 1 ? '' : 's'}`}>
        {[...f.evidence].sort((a, b) => evRank(a) - evRank(b)).map((e, i) => <Source key={i} s={e.source} label={e.label} />)}
      </Collapse>
      {jes.length > 0 && <Collapse id={`je-${f.id}`} open={jeOpen} onToggle={setJeOpen} title="Journal Entries" meta={`${jes.length} this period`}>{jes.map((j) => <JETable key={j.id} j={j} />)}</Collapse>}
      {fus.length > 0 && <Collapse title="Follow-Ups" meta={`${fus.length} for ${r.month.nextLabel}`}><ul className="text-[13px] space-y-1.5">{fus.map((x) => <li key={x.id}><span className="font-medium">{x.title}</span> — <span className="text-ink-2">{x.detail}</span>{x.amountCents ? <> (<Money c={x.amountCents} />)</> : null}</li>)}</ul></Collapse>}
      </CollapseGroup>
    </div>
  );
}
