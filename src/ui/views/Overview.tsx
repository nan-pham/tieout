import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, BookOpen, Check, CheckCircle2, Circle, CircleDot, Download, FileMinus2, FilePlus2, FileText, ShieldAlert, ShieldQuestion } from 'lucide-react';
import type { Ctx } from '../../App';
import type { Finding } from '../../engine/findings';
import { fmtInt, fmtUSD } from '../../engine/util';
import { Avatar, Btn, Money, Pill, cx, largestFirst, useToast } from '../kit';
import { needsApproval } from './Findings';
import { reviewerName } from '../decisions';
import { downloadJECsv, exportWorkpaper } from '../export';

const short = (n?: string) => (n ?? 'Unverified workspace').replace(/, Inc\.$/, '');

export default function Overview({ ctx }: { ctx: Ctx }) {
  const { r, independent } = ctx;
  const toast = useToast();
  const t = r.totals;
  const M = r.month.longLabel.split(' ')[0];
  const errors = r.findings.filter((f) => f.classification === 'error');
  const investigate = r.findings.filter((f) => f.classification === 'needs_info');
  const valid = r.findings.filter((f) => f.classification === 'valid');
  const ctlPass = r.controls.filter((c) => c.status === 'pass' || c.status === 'info').length;
  const custUnder = new Set(errors.filter((f) => f.billingImpactCents > 0).map((f) => f.customer?.nsId)).size;
  const custOver = new Set(errors.filter((f) => f.billingImpactCents < 0).map((f) => f.customer?.nsId)).size;
  const needApproval = r.findings.filter((f) => f.billingDocIds.length > 0 || f.jeIds.length > 0);
  const approvedN = needApproval.filter((f) => ctx.decisions[f.id]?.status === 'approved').length;
  const exported = !!ctx.decisions['export:workpaper'];
  const isDecided = (f: Finding) => ctx.decisions[f.id]?.status === 'approved' || ctx.decisions[f.id]?.status === 'rejected';
  const rejectedN = needApproval.filter((f) => ctx.decisions[f.id]?.status === 'rejected').length;
  const decidedN = approvedN + rejectedN;
  const allApproved = decidedN === needApproval.length; // every correction decided: approved or rejected
  const firstPending = [...needApproval].filter((f) => !isDecided(f)).sort((a, b) => Math.abs(b.billingImpactCents) + Math.abs(b.revenueImpactCents) - Math.abs(a.billingImpactCents) - Math.abs(a.revenueImpactCents))[0];
  const steps = [
    { label: 'Review', state: 'done' },
    { label: 'Approve', state: allApproved ? 'done' : 'current' },
    { label: 'Export', state: exported && allApproved ? 'done' : allApproved ? 'current' : 'todo' },
  ] as const;
  const progress = (1 + decidedN / Math.max(1, needApproval.length) + (exported && allApproved ? 1 : 0)) / 3;
  const owners = [...new Set(investigate.flatMap((f) => f.actions.map((a) => a.team)).filter((x) => x !== 'Billing'))];
  const { setDecision } = ctx;
  const revTotal = t.usageRevenueAdjCents + t.platformRevenueAdjCents;
  // proposed revenue stays the headline; once the Controller decides, show what is approved and what was rejected (not posted)
  const revFindings = r.findings.filter((f) => f.revenueImpactCents !== 0 && !f.conditional);
  const revApproved = revFindings.filter((f) => ctx.decisions[f.id]?.status === 'approved').reduce((s, f) => s + f.revenueImpactCents, 0);
  const revRejected = revFindings.filter((f) => ctx.decisions[f.id]?.status === 'rejected').reduce((s, f) => s + f.revenueImpactCents, 0);
  const revDecided = revFindings.some((f) => isDecided(f));
  const revParts = [{ label: 'Usage', cents: t.usageRevenueAdjCents, bar: 'bg-accent' }, { label: 'Platform', cents: t.platformRevenueAdjCents, bar: 'bg-accent/40' }];
  const hr = new Date().getHours();
  const greeting = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const isApproved = (f: Finding) => ctx.decisions[f.id]?.status === 'approved';
  const M2 = r.month.label;
  const inv = r.billingDocs.filter((d) => d.type === 'Supplemental invoice'), crd = r.billingDocs.filter((d) => d.type === 'Credit note');
  const fOf = (id: string) => r.findings.find((f) => f.id === id)!;
  const groups = [
    { key: 'inv', title: `Issue ${inv.length} Invoice${inv.length === 1 ? '' : 's'}`, sub: `${fmtUSD(inv.reduce((s, d) => s + d.amountCents, 0))} to bill · ${r.month.nextLabel} issue date`, icon: FilePlus2, tone: 'bg-teal-wash text-teal', approvable: true,
      items: largestFirst(inv, (d) => d.amountCents, (d) => d.id).map((d) => ({ key: d.id, f: fOf(d.findingId), sub: fOf(d.findingId).label, amount: fmtUSD(d.amountCents) })) },
    { key: 'je', title: `Post ${r.journalEntries.length} Entr${r.journalEntries.length === 1 ? 'y' : 'ies'}`, sub: `Revenue ${fmtUSD(t.usageRevenueAdjCents + t.platformRevenueAdjCents, { sign: true })} · posts to ${r.month.glPeriod}`, icon: BookOpen, tone: 'bg-accent-wash text-accent', approvable: true,
      items: largestFirst(r.journalEntries, (j) => j.lines.reduce((s, l) => s + l.debitCents, 0), (j) => j.customer.nsId).map((j) => ({ key: j.id, f: fOf(j.findingId), sub: j.plain, amount: fmtUSD(j.lines.reduce((s, l) => s + l.debitCents, 0)) })) },
    ...(crd.length ? [{ key: 'crd', title: `Issue ${crd.length} Credit Note${crd.length === 1 ? '' : 's'}`, sub: `${fmtUSD(crd.reduce((s, d) => s + d.amountCents, 0))} to credit · linked to the original invoice`, icon: FileMinus2, tone: 'bg-amber-wash text-amber', approvable: true,
      items: largestFirst(crd, (d) => d.amountCents, (d) => d.id).map((d) => ({ key: d.id, f: fOf(d.findingId), sub: fOf(d.findingId).label, amount: fmtUSD(d.amountCents) })) }] : []),
    ...(investigate.length ? [{ key: 'ask', title: `Waiting on ${owners.join(' and ') || 'Others'}`, sub: 'Not in totals until resolved', icon: ShieldQuestion, tone: 'bg-blue-wash text-blue', approvable: false,
      items: investigate.map((f) => ({ key: f.id, f, sub: f.action.label, amount: f.conditional ? `Up to ${fmtUSD(f.conditional.maxCents)}` : '' })) }] : []),
  ];

  return (
    <div className="max-w-[1120px]">
      <div className="flex items-start justify-between gap-6">
        <div className="flex-1 min-w-0">
          <div className="text-[14px] text-ink-3 mb-1">{greeting}, {reviewerName().split(' ')[0]}</div>
          <h1 className="text-[30px] font-semibold tracking-[-0.02em] leading-tight">{needApproval.length} correction{needApproval.length === 1 ? '' : 's'} needed this period</h1>
          <p className="text-ink-2 mt-1.5 text-[14px] flex items-center flex-wrap gap-x-1.5">
            {investigate.length > 0 && <><span>{investigate.length} item{investigate.length > 1 ? 's' : ''} waiting on {owners.join(' and ') || 'another team'}</span><span className="text-ink-3">·</span></>}
            <span>{valid.length} difference{valid.length === 1 ? '' : 's'} explained</span>
            {independent && <><span className="text-ink-3">·</span>{independent.mismatches.length === 0
              ? <a href="#/controls" title={`Independent recalculation: ${independent.checked} values, $0.00 difference`} className="inline-flex items-center gap-1 hover:text-accent"><CheckCircle2 size={14} className="text-green" /> Ties out</a>
              : <a href="#/controls" className="inline-flex items-center gap-1 text-red hover:underline"><ShieldAlert size={14} /> {independent.mismatches.length} differences</a>}</>}
            <span className="text-ink-3">·</span>
            <a href="#/controls" className="hover:text-accent">{ctlPass} of {r.controls.length} controls pass</a>
          </p>
        </div>
        {!allApproved && <div className="flex items-center gap-2 shrink-0 mt-1">
          <Btn onClick={() => { window.location.hash = '/report'; }}><FileText size={15} /> Findings Report</Btn>
          {!allApproved && firstPending && <Btn kind="primary" onClick={() => { window.location.hash = `/findings/${firstPending.id}`; }}>Review {needApproval.length - decidedN} Correction{needApproval.length - decidedN === 1 ? '' : 's'} <ArrowRight size={15} /></Btn>}
        </div>}
      </div>

      <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4 mt-6">
        <div className="bg-surface rounded-card shadow-sh1 px-5 py-4">
          <div className="flex justify-between text-[13px] text-ink-2"><span>Billing to Correct</span><a href="#/close" className="hover:text-accent flex items-center gap-1">{r.billingDocs.length} documents <ArrowUpRight size={14} /></a></div>
          <div className="grid grid-cols-2 gap-3 mt-2">
            <a href="#/findings?filter=under" className="group rounded-ctl -mx-2 px-2 py-1 hover:bg-surface-2">
              <div className="text-[13px] text-teal">To bill · {custUnder} customer{custUnder === 1 ? '' : 's'} underbilled</div>
              <Money c={t.underbilledCents} className="text-[30px] font-semibold tracking-[-0.02em] leading-tight group-hover:text-accent-ink block" />
            </a>
            <a href="#/findings?filter=over" className="group rounded-ctl -mx-2 px-2 py-1 hover:bg-surface-2">
              <div className="text-[13px] text-amber">To credit · {custOver} customer{custOver === 1 ? '' : 's'} overbilled</div>
              <Money c={t.overbilledCents} className="text-[30px] font-semibold tracking-[-0.02em] leading-tight group-hover:text-accent-ink block" />
            </a>
          </div>
          <div className="flex h-1.5 rounded-full overflow-hidden gap-0.5 mt-3">
            <div className="bg-teal/70" style={{ flex: t.underbilledCents || 0.0001 }} />
            <div className="bg-amber/60" style={{ flex: t.overbilledCents || 0.0001 }} />
          </div>
        </div>
        <a href="#/close" className="group bg-surface rounded-card shadow-sh1 px-5 py-4 transition hover:-translate-y-px hover:shadow-[0_4px_14px_rgba(16,16,24,0.08),0_0_0_1px_rgba(85,56,217,0.25)]">
          <div className="flex justify-between text-[13px] text-ink-2"><span>Revenue</span><span className="flex items-center gap-1 group-hover:text-accent">{r.journalEntries.length} entries <ArrowUpRight size={14} /></span></div>
          <div className="flex items-baseline gap-2 mt-2">
            {revTotal !== 0 && (revTotal > 0 ? <ArrowUp size={24} strokeWidth={2.5} className="text-accent self-center" /> : <ArrowDown size={24} strokeWidth={2.5} className="text-accent self-center" />)}
            <Money c={Math.abs(revTotal)} className="text-[30px] font-semibold tracking-[-0.02em] leading-tight" />
            <span className="text-[13px] text-ink-3">{revTotal > 0 ? 'increase' : revTotal < 0 ? 'decrease' : 'no change'}</span>
          </div>
          <div className="flex h-1.5 rounded-full overflow-hidden gap-0.5 mt-3">
            {revParts.map((p) => <div key={p.label} className={p.bar} style={{ flex: Math.abs(p.cents) || 0.0001 }} />)}
          </div>
          <div className="flex gap-4 mt-2 text-[12px] text-ink-2">
            {revParts.map((p) => <span key={p.label} className="flex items-center gap-1.5"><span className={cx('w-2 h-2 rounded-full', p.bar)} />{p.label} <Money c={p.cents} sign className="text-ink" /></span>)}
          </div>
          {revDecided && <div className="mt-1.5 text-[12px] text-ink-2">Approved <Money c={revApproved} sign className="text-ink font-medium" />{revRejected !== 0 && <> · rejected <Money c={revRejected} sign />, not posted</>}</div>}
        </a>
      </div>

      <div className="bg-surface rounded-card shadow-sh1 px-5 py-3.5 mt-4 flex items-center gap-5">
        <div className="flex items-center gap-4 text-[13px] shrink-0">
          {steps.map((st) => (
            <span key={st.label} className={cx('flex items-center gap-1.5', st.state === 'done' ? 'text-green' : st.state === 'current' ? 'text-ink font-medium' : 'text-ink-3')}>
              {st.state === 'done' ? <CheckCircle2 size={15} /> : st.state === 'current' ? <CircleDot size={15} className="text-accent" /> : <Circle size={15} />}{st.label}
            </span>
          ))}
        </div>
        <div className="flex-1 h-1.5 bg-surface-3 rounded-full overflow-hidden"><div className="h-full bg-accent rounded-full transition-all" style={{ width: `${Math.max(3, progress * 100)}%` }} /></div>
        <a href="#/findings?filter=awaiting" className="text-[13px] text-ink-2 shrink-0 hover:text-accent">{approvedN} of {needApproval.length} approved{rejectedN ? ` · ${rejectedN} rejected` : ''}</a>
      </div>

      {allApproved ? (
        <div className="mt-6 rounded-card bg-green-wash px-6 py-5 flex items-center gap-4">
          <CheckCircle2 size={26} className="text-green shrink-0" />
          <div className="flex-1"><div className="font-semibold text-[16px]">All caught up</div><div className="text-[14px] text-ink-2">{rejectedN ? `Every correction is decided: ${approvedN} approved, ${rejectedN} rejected (kept out of the NetSuite file).` : 'Every correction is approved.'} Export the workpaper, the entries and the report to circulate.</div></div>
          <Btn onClick={() => { window.location.hash = '/report'; }}><FileText size={15} /> Findings Report</Btn>
          {(() => { const n = r.journalEntries.filter((j) => ctx.decisions[j.findingId]?.status === 'approved').length; return <Btn disabled={!n} onClick={() => downloadJECsv(r, ctx.decisions)} title="NetSuite import file: approved entries only"><Download size={15} /> Export {n || ''} Approved Entr{n === 1 ? 'y' : 'ies'}</Btn>; })()}
          <Btn kind="primary" onClick={() => { exportWorkpaper(ctx); setDecision('export:workpaper', { status: 'confirmed', by: reviewerName(), at: new Date().toISOString() }); }}><Download size={15} /> Export Workpaper</Btn>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 mt-6 items-start">
        {[['inv', 'crd'], ['je', 'ask']].map((keys) => <div key={keys[0]} className="flex flex-col gap-4 min-w-0">{groups.filter((g) => keys.includes(g.key)).map((g) => {
          const pending = g.items.filter((x) => needsApproval(x.f) && !isDecided(x.f));
          return (
            <section key={g.key} className="bg-surface rounded-card shadow-sh1 overflow-hidden">
              <div className="flex items-center gap-3 px-5 pt-4 pb-3">
                <span className={cx('w-8 h-8 rounded-full grid place-items-center', g.tone)}><g.icon size={16} /></span>
                <div className="flex-1"><div className="font-semibold">{g.title}</div><div className="text-[13px] text-ink-3">{g.sub}</div></div>
                {g.approvable && (pending.length
                  ? <Btn onClick={() => { const ids = pending.map((x) => x.f.id); ids.forEach((id) => setDecision(id, { status: 'approved', by: reviewerName(), at: new Date().toISOString(), note: `Approved with group: ${g.title}` })); toast({ text: <>Approved {ids.length} {ids.length === 1 ? 'item' : 'items'} · <span className="font-medium">{g.title}</span></>, undo: () => ids.forEach((id) => { setDecision(id, null); r.findings.find((x) => x.id === id)?.actions.forEach((_, i) => setDecision(`task:${id}:${i}`, null)); }) }); }}><Check size={14} /> Approve All</Btn>
                  : g.items.some((x) => ctx.decisions[x.f.id]?.status === 'rejected') ? <Pill t="gray">Decided</Pill> : <Pill t="green">Approved</Pill>)}
              </div>
              {g.items.map((x) => (
                <a key={x.key} href={`#/findings/${x.f.id}`} className="flex items-center gap-3 px-5 py-2.5 border-t border-line hover:bg-surface-2">
                  {x.f.customer ? <Avatar name={x.f.customer.name} size={26} /> : <span className="w-[26px] h-[26px] rounded-full bg-blue-wash text-blue grid place-items-center"><ShieldQuestion size={13} /></span>}
                  <div className="min-w-0 flex-1"><div className="font-medium text-[14px] truncate">{short(x.f.customer?.name)}</div><div className="text-[12px] text-ink-2 truncate">{x.sub}</div></div>
                  {isApproved(x.f) && <Check size={15} className="text-green" />}
                  {ctx.decisions[x.f.id]?.status === 'rejected' && <span className="text-[12px] font-medium text-red">Rejected</span>}
                  <span className="text-[14px] font-medium num">{x.amount.includes('$') && !x.amount.startsWith('Up') ? <>{x.amount.slice(0, x.amount.lastIndexOf('.'))}<span className="cents">{x.amount.slice(x.amount.lastIndexOf('.'))}</span></> : x.amount}</span>
                </a>
              ))}
            </section>
          );
        })}</div>)}
      </div>

      <div className="flex items-center gap-6 mt-5 text-[13px]">
        <a href="#/findings?filter=valid" className="text-ink-2 hover:text-accent flex items-center gap-1.5"><CheckCircle2 size={15} className="text-green" /> {valid.length} differences explained — no action <ArrowRight size={14} /></a>
        <a href="#/next" className="text-ink-2 hover:text-accent flex items-center gap-1.5">Next month: these checks now run automatically <ArrowRight size={14} /></a>
      </div>
    </div>
  );
}
