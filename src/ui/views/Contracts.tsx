import { Fragment, useState, type ReactNode } from 'react';
import { Check, ChevronRight, RotateCcw } from 'lucide-react';
import type { Ctx } from '../../App';
import { fmtDate, fmtInt, fmtRate, fmtUSD } from '../../engine/util';
import { reviewerName, type Decision } from '../decisions';
import { Avatar, Btn, DocLink, Money, PageHead, PdfLink, Pill, SortHeader, cx, fmtRef, type SortState, SignOff } from '../kit';
import type { SourceRef } from '../../engine/types';

type CK = 'name' | 'freq' | 'start' | 'end' | 'fee' | 'allow' | 'rate' | 'amend' | 'reviewed';

export default function Contracts({ ctx }: { ctx: Ctx }) {
  const { r, decisions, setDecision } = ctx;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<SortState<CK>>({ key: 'amend', dir: 'desc' });
  const docIds = [...r.customers.map((c) => c.order.documentId.value), ...r.customers.flatMap((c) => c.amendments.map((a) => a.doc.documentId.value))];
  const confirmed = docIds.filter((d) => decisions[`term:${d}`]).length;
  const confirm = (id: string) => setDecision(`term:${id}`, { status: 'confirmed', by: reviewerName(), at: new Date().toISOString() });
  const undo = (id: string) => setDecision(`term:${id}`, null);
  const cell = (id: string) => <SignOff d={decisions[`term:${id}`]} onDo={() => confirm(id)} onUndo={() => undo(id)} />;
  const list = r.customers.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => {
    const v = (c: typeof a): number | string => sort.key === 'name' ? c.name : sort.key === 'freq' ? c.order.billingFrequency.value : sort.key === 'start' ? c.order.serviceStart.value : sort.key === 'end' ? c.order.serviceEndInclusive.value : sort.key === 'fee' ? c.order.annualPlatformCents : sort.key === 'allow' ? c.order.includedRuns.value : sort.key === 'rate' ? c.order.overageRateMicros.value : sort.key === 'amend' ? c.amendments.length : decisions[`term:${c.order.documentId.value}`] ? 1 : 0;
    const x = v(a), y = v(b);
    const cmp = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
    return (sort.dir === 'asc' ? cmp : -cmp) || a.name.localeCompare(b.name);
  });
  return (
    <div className="max-w-[1120px]">
      <PageHead title="Contract Terms" sub="From the signed PDFs, checked against the register" right={
        <div className="flex items-center gap-3"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a customer" className="rounded-full px-4 py-1.5 text-[13px] bg-surface shadow-sh1 w-56 outline-none focus:ring-2 focus:ring-accent-line" /><span className="text-[13px] text-ink-2 whitespace-nowrap">{confirmed} of {docIds.length} reviewed</span>{confirmed < docIds.length ? <Btn className="whitespace-nowrap" onClick={() => docIds.filter((d) => !decisions[`term:${d}`]).forEach(confirm)}><Check size={15} /> Mark All Reviewed</Btn> : <Btn kind="ghost" className="whitespace-nowrap" onClick={() => docIds.forEach(undo)}><RotateCcw size={14} /> Undo All</Btn>}</div>} />
      
      <section className="bg-surface rounded-card shadow-sh1 overflow-hidden">
        <table className="tbl compact text-[13px]">
          <thead><tr className="group"><th style={{ width: 28 }}></th>
            <th><SortHeader k="name" first="asc" sort={sort} setSort={setSort}>Customer</SortHeader></th>
            <th><SortHeader k="freq" first="asc" sort={sort} setSort={setSort}>Frequency</SortHeader></th>
            <th><SortHeader k="start" first="asc" sort={sort} setSort={setSort}>Start</SortHeader></th>
            <th><SortHeader k="end" first="asc" sort={sort} setSort={setSort}>End</SortHeader></th>
            <th className="r"><SortHeader k="fee" right sort={sort} setSort={setSort}>Platform Fee</SortHeader></th>
            <th className="r"><SortHeader k="allow" right sort={sort} setSort={setSort}>Included Runs</SortHeader></th>
            <th className="r"><SortHeader k="rate" right sort={sort} setSort={setSort}>Overage</SortHeader></th>
            <th><SortHeader k="amend" sort={sort} setSort={setSort}>Amendments</SortHeader></th>
            <th className="r"><SortHeader k="reviewed" first="asc" right sort={sort} setSort={setSort}>Reviewed</SortHeader></th></tr></thead>
          <tbody>
            {list.map((c) => {
              const o = c.order, isOpen = open === c.nsId;
              return (
                <Fragment key={c.nsId}>
                  <tr className="click group/row" onClick={() => setOpen(isOpen ? null : c.nsId)}>
                    <td><ChevronRight size={15} className={cx('text-ink-3 transition-transform', isOpen && 'rotate-90')} /></td>
                    <td><div className="font-medium whitespace-nowrap">{c.name.replace(/, Inc\.$/, '')}</div><div className="text-[12px]"><DocLink file={o.file} id={o.documentId.value} /></div></td>
                    <td className="text-ink-2">{o.billingFrequency.value === 'annual' ? 'Annual' : 'Monthly'}</td>
                    <td className="text-ink-2 whitespace-nowrap">{fmtDate(o.serviceStart.value)}</td>
                    <td className="text-ink-2 whitespace-nowrap">{fmtDate(o.serviceEndInclusive.value)}</td>
                    <td className="r num whitespace-nowrap"><Money c={o.platformFeeCents.value} whole />/{o.platformFeeUnit === 'year' ? 'yr' : 'mo'}</td>
                    <td className="r num">{fmtInt(o.includedRuns.value)}</td>
                    <td className="r num">{fmtRate(o.overageRateMicros.value)}</td>
                    <td>{c.amendments.length === 0 ? <span className="text-ink-3">—</span> : c.amendments.map((a) => <div key={a.doc.documentId.value} className="flex flex-col items-start gap-1"><DocLink file={a.doc.file} id={a.doc.documentId.value} className="text-[12px]" />{!a.loadedToBilling && <Pill t="red">Not in billing</Pill>}</div>)}</td>
                    <td className="r" onClick={(e) => e.stopPropagation()}>{cell(o.documentId.value)}</td>
                  </tr>
                  {isOpen && (
                    <tr><td></td><td colSpan={9} className="!pt-1 !pb-4">
                      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-10">
                        <div>
                          <div className="flex items-center gap-2 h-[26px] mb-1"><span className="text-[14px] font-semibold text-ink">Order Form</span><DocLink file={o.file} id={o.documentId.value} className="text-[13px]" /></div>
                          <TermRow label="Service term" value={`${fmtDate(o.serviceStart.value)} – ${fmtDate(o.serviceEndInclusive.value)}`} s={o.serviceStart.source} />
                          <TermRow label="Platform fee" value={<><Money c={o.platformFeeCents.value} whole plainCents /> / {o.platformFeeUnit} · {o.billingFrequency.value} in advance</>} s={o.platformFeeCents.source} />
                          <TermRow label="First invoice" value={fmtDate(o.firstPlatformInvoice.value)} s={o.firstPlatformInvoice.source} />
                          <TermRow label="Included runs" value={`${fmtInt(o.includedRuns.value)} / month`} s={o.includedRuns.source} />
                          <TermRow label="Overage rate" value={`${fmtRate(o.overageRateMicros.value)} / run, billed in arrears`} s={o.overageRateMicros.source} />
                        </div>
                        <div>
                          {c.amendments.length === 0 && <><div className="flex items-center gap-2 h-[26px] mb-1"><span className="text-[14px] font-semibold text-ink">Amendment</span></div><div className="py-1.5 text-[13px] text-ink-3">None</div></>}
                          {c.amendments.map((a) => {
                            const changed = a.doc.changes.filter((ch) => !/unchanged/i.test(ch.amended));
                            const same = a.doc.changes.filter((ch) => /unchanged/i.test(ch.amended));
                            const tidy = (v: string) => v.replace(/\.00\b/g, '').replace(/ \/ calendar month/g, ' / month');
                            return (
                              <div key={a.doc.documentId.value} className="mb-3">
                                <div className="flex items-center gap-2 h-[26px] mb-1"><span className="text-[14px] font-semibold text-ink">Amendment</span><DocLink file={a.doc.file} id={a.doc.documentId.value} className="text-[13px]" /><span className="text-[13px] text-ink-3">effective {fmtDate(a.doc.effectiveFrom.value)}</span>
                                  <span className="ml-auto">{cell(a.doc.documentId.value)}</span></div>
                                {changed.map((ch) => <TermRow key={ch.term} label={ch.term.replace(/^Included workflow runs$/i, 'Included runs')} value={<><span className="text-ink-3 line-through decoration-ink-3">{tidy(ch.previous)}</span> → <span className="font-medium">{tidy(ch.amended)}</span></>} s={ch.source} />)}
                                {same.length > 0 && <div className="text-[12px] text-ink-3 pt-1">Unchanged: {same.map((ch) => ch.term.toLowerCase()).join(', ')}</div>}
                                {!a.loadedToBilling && <div className="text-[12px] text-red pt-1">Not loaded into billing yet.</div>}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/** One contract term: label, value, and a quiet line reference that opens the PDF (hover shows the source text). */
function TermRow({ label, value, s }: { label: string; value: ReactNode; s: SourceRef }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)_auto] gap-3 items-baseline py-1.5 border-b border-line last:border-0 text-[13px]">
      <div className="text-ink-2">{label}</div>
      <div className="min-w-0">{value}</div>
      <PdfLink file={s.file} refId={s.ref} plain title={s.text ? `“${s.text}”` : 'Open the signed PDF'} className="text-[12px] text-ink-3 whitespace-nowrap">{fmtRef(s.ref)}</PdfLink>
    </div>
  );
}

