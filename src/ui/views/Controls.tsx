import { useState } from 'react';
import { ArrowRight, Check, CheckCircle2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ReviewResult } from '../../engine';
import { fmtDate, fmtInt } from '../../engine/util';
import type { Ctx } from '../../App';
import DataSources from './DataSources';
import { Card, Collapse, DocLink, PageHead, Pill, Stat, cx, reveal, statusLabel, statusTone, CollapseGroup } from '../kit';

export default function Controls({ ctx }: { ctx: Ctx }) {
  const { r, independent } = ctx;
  const uv = r.usageValidation;
  const [passOpen, setPassOpen] = useState(false);
  const [indOpen, setIndOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const exceptions = r.controls.filter((c) => c.status === 'fail' || c.status === 'warn');
  const passing = r.controls.filter((c) => c.status === 'pass' || c.status === 'info');
  const areas = [...new Set(passing.map((c) => c.area))];
  return (
    <div className="max-w-[1120px]">
      <PageHead title="Data & Controls" sub="Checks that run before any finding is trusted" />
      <div className="grid grid-cols-3 gap-4 mb-6">
        <Stat label="Checks Passing" value={`${passing.length} of ${r.controls.length}`} sub={`${exceptions.length} need attention`} onClick={() => { setPassOpen(true); reveal('passing'); }} />
        <Stat label="Independent Recalculation" value={independent ? (independent.mismatches.length ? `${independent.mismatches.length} differences` : '$0.00 difference') : 'n/a'} sub={independent ? `${independent.checked} values matched by a separate script` : 'Supplied package only'} onClick={() => { setIndOpen(true); reveal('independent'); }} />
        <Stat label="Usage Records Validated" value={(uv.uniqueRecords - uv.inactive - uv.replaced - uv.afterCutoff.length).toLocaleString()} sub={`of ${uv.rawRows.toLocaleString()} rows · ${uv.batchTie.filter((b) => b.ok).length}/${uv.batchTie.length} days tie to batch totals`} onClick={() => { setUsageOpen(true); reveal('usage-recon'); }} />
      </div>

      <div className="bg-surface rounded-card shadow-sh1 px-5 py-4 mb-4 flex items-start gap-6 flex-wrap">
        {(['Package', 'Contracts', 'Customers', 'Usage', 'Billing', 'Approvals', 'Ledger'] as const).filter((a) => r.controls.some((c) => c.area === a)).map((a) => (
          <div key={a}>
            <div className="text-[12px] text-ink-3 mb-1.5">{a}</div>
            <div className="flex gap-1">
              {r.controls.filter((c) => c.area === a).map((c) => (
                <button key={c.id} title={`${c.id} · ${c.name} — ${statusLabel[c.status]}`} aria-label={`${c.id} ${c.name}: ${statusLabel[c.status]}`}
                  onClick={() => { if (c.status === 'fail' || c.status === 'warn') reveal(`ctl-${c.id}`); else { setPassOpen(true); reveal('passing'); } }}
                  className={cx('w-5 h-5 rounded-[5px] grid place-items-center transition-transform hover:scale-110', tileCls(c.status))}><TileGlyph s={c.status} /></button>
              ))}
            </div>
          </div>
        ))}
        <div className="ml-auto flex items-center gap-3 text-[12px] text-ink-3 self-center">
          {(['pass', 'warn', 'fail'] as const).map((st) => <span key={st} className="flex items-center gap-1.5"><i className={cx('w-4 h-4 rounded-[4px] grid place-items-center not-italic', tileCls(st))}><TileGlyph s={st} small /></i>{statusLabel[st]}</span>)}
        </div>
      </div>

      <Card title="Needs Attention" sub={exceptions.every((c) => ['CON-2', 'CUS-2', 'USG-3'].includes(c.id)) ? 'Each one is covered by a finding or held out of the totals' : 'Resolve these before relying on the findings'} className="mb-4" pad={false}>
        <div className="mt-2">
          {exceptions.map((c) => {
            const v = explain(c, r);
            return (
              <div key={c.id} id={`ctl-${c.id}`} className="px-5 py-4 border-t border-line scroll-mt-16">
                <div className="flex items-start gap-3">
                  <span className={cx('w-2 h-2 rounded-full mt-[7px] shrink-0', c.status === 'fail' ? 'bg-red' : 'bg-warning')} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2"><span className="font-medium text-[14px]">{v.title}</span><Pill t={statusTone[c.status]}>{statusLabel[c.status]}</Pill><span className="ml-auto text-[12px] text-ink-3" title={c.name}>{c.id}</span></div>
                    <div className="text-[13px] text-ink-2 mt-1">{v.summary}</div>
                    {v.rows.length > 0 && (
                      <div className="mt-2.5 rounded-ctl border border-line divide-y divide-line">
                        {v.rows.map((row, k) => { const aligned = v.rows.some((x) => x.ref !== undefined || x.what !== undefined); return (
                          <div key={k} className={cx('grid gap-4 items-center px-3 py-2 text-[13px]', aligned ? 'grid-cols-[minmax(0,12rem)_minmax(0,9.5rem)_minmax(8rem,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto]')}>
                            {aligned
                              ? <><div className="min-w-0 font-medium truncate">{row.who}</div><div className="min-w-0 truncate">{row.ref ?? <span className="text-ink-3">—</span>}</div><div className="min-w-0 text-ink-2">{row.what}</div></>
                              : <div className="min-w-0"><span className="font-medium">{row.who}</span></div>}
                            {row.to ? <a href={`#${row.to}`} title={row.link} className="inline-flex items-center gap-1 text-accent hover:underline whitespace-nowrap text-[13px]">{(() => { const m = /^(F-\d+)\s+(.*)$/.exec(row.link); return m ? <>{m[1]}<span className="hidden xl:inline"> {m[2]}</span></> : row.link; })()}<ArrowRight size={13} /></a> : <span className="text-[12px] text-ink-3 whitespace-nowrap">{row.link}</span>}
                          </div>
                        ); })}
                      </div>
                    )}
                    {v.note && <div className="text-[12px] text-ink-3 mt-2">{v.note}</div>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <DataSources ctx={ctx} />

      <CollapseGroup>
      <Collapse id="passing" open={passOpen} onToggle={setPassOpen} className="mb-4" title={<span className="flex items-center gap-2"><CheckCircle2 size={16} className="text-green" /> {passing.length} checks pass</span>} meta={areas.join(' · ')}>
        {areas.map((a) => (
          <div key={a} className="mb-3">
            <div className="text-[13px] text-ink-3 mb-1">{a}</div>
            {passing.filter((c) => c.area === a).map((c) => (
              <Collapse key={c.id} bare title={<span className="font-normal">{c.name}</span>} meta={<span className="mono text-[12px]">{c.id}</span>}>
                <div className="text-[13px] text-ink-2">{c.detail}</div>
                {c.items?.length ? <ul className="mt-1 text-[12px] text-ink-3 space-y-0.5">{c.items.map((i, k) => <li key={k}>{i}</li>)}</ul> : null}
              </Collapse>
            ))}
          </div>
        ))}
      </Collapse>

      <Collapse id="independent" open={indOpen} onToggle={setIndOpen} className="mb-4" title="Independent Recalculation" meta="How the numbers are double-checked">
        <p className="text-[14px] text-ink-2 leading-relaxed">A separate Python script (<span className="mono">verify/independent_check.py</span>) re-reads the raw files and contract PDFs with different code and recomputes every customer: usage, allowance, rates, billed amounts, credits, accruals, platform invoices, revenue, contract-asset reclass, unverified-usage scenarios, totals and journal-entry movements. The app compares itself to that output; <span className="mono">npm test</span> fails on any one-cent difference.</p>
        {independent && independent.mismatches.length > 0 && <ul className="mt-2 text-[12px]">{independent.mismatches.slice(0, 20).map((m) => <li key={m}>{m}</li>)}</ul>}
      </Collapse>

      <Collapse id="usage-recon" open={usageOpen} onToggle={setUsageOpen} className="mb-4" title="Usage Reconciliation" meta="Export rows → validated records">
        <table className="tbl text-[13px]">
          <tbody>
            <tr><td>Physical export rows</td><td className="r num">{uv.rawRows.toLocaleString()}</td></tr>
            <tr><td>− exact duplicate rows (same record_id)</td><td className="r num">{uv.exactDuplicates.length}</td></tr>
            <tr><td>− inactive / replaced versions</td><td className="r num">{uv.inactive + uv.replaced}</td></tr>
            <tr><td>− ingested after close cutoff</td><td className="r num">{uv.afterCutoff.length}</td></tr>
            <tr className="font-semibold"><td>Validated records (= batch controls)</td><td className="r num">{(uv.uniqueRecords - uv.inactive - uv.replaced - uv.afterCutoff.length).toLocaleString()}</td></tr>
            <tr><td>Period records / runs</td><td className="r num">{uv.monthRecords} / {uv.monthUnits.toLocaleString()}</td></tr>
            <tr><td>… of which on unverified workspaces</td><td className="r num">{r.unverified.reduce((s, w) => s + w.records, 0)} / {r.unverified.reduce((s, w) => s + w.units, 0).toLocaleString()}</td></tr>
          </tbody>
        </table>
      </Collapse>

      <Collapse title="Accounting Policy Applied" meta="From START_HERE.pdf">
        <ul className="text-[13px] text-ink-2 space-y-1.5 list-disc ml-4">
          <li>Platform revenue = actual service days / 365, independent of invoice frequency; upgrade increments kept separate from the base schedule.</li>
          <li>Usage: aggregate verified accounts, apply one calendar-month allowance (prorated or day-weighted, rounded once half up), × signed rate, rounded once to cents.</li>
          <li>Usage accrued Dr 1150 / Cr 4010 in the service month; next-month invoice Dr 1100 / Cr 1150.</li>
          <li>Customer-level net debit in 2200 reclassified to 1160; only incremental changes proposed.</li>
          <li>Only issued credit notes count; approvals come from the Controller. Requests are not approvals.</li>
          <li>Evidence available by cutoff {r.config.closeCutoff}; later records are excluded.</li>
        </ul>
      </Collapse>
      </CollapseGroup>
    </div>
  );
}

/** who · ref (document or record id) · what (detail) · link — laid out in aligned columns when a group has refs or details */
type Row = { who: ReactNode; ref?: ReactNode; what?: ReactNode; link: string; to?: string };
type Ctl = ReviewResult['controls'][number];

/** Plain-language view of an exception, with each item linked to the finding (or customer) that resolves it. */
function explain(c: Ctl, r: ReviewResult): { title: string; summary: ReactNode; rows: Row[]; note?: ReactNode } {
  const fnd = (ns?: string, pred?: (f: ReviewResult['findings'][number]) => boolean) => r.findings.find((f) => (ns ? f.customer?.nsId === ns : true) && (!pred || pred(f)));
  const short = (n: string) => n.replace(/, Inc\.$/, '');
  const toFinding = (f?: ReviewResult['findings'][number]): Pick<Row, 'link' | 'to'> => f ? { link: `${f.id} ${f.label ?? 'View finding'}`, to: `/findings/${f.id}` } : { link: 'No finding' };
  if (c.id === 'CON-2') {
    const rows = r.customers.flatMap((cu) => cu.amendments.filter((a) => !a.loadedToBilling).map((a) => ({
      who: short(cu.name),
      ref: <DocLink file={a.doc.file} id={a.doc.documentId.value} />,
      what: `Effective ${fmtDate(a.doc.effectiveFrom.value)}`,
      ...toFinding(fnd(cu.nsId, (f) => f.classification !== 'valid')),
    })));
    return { title: 'Signed amendments not loaded into billing', summary: `${rows.length} signed amendment${rows.length === 1 ? ' was' : 's were'} never loaded into Stripe, so this period's invoices used the old terms.`, rows };
  }
  if (c.id === 'CUS-2') {
    const f6 = fnd(undefined, (f) => !f.customer && f.classification === 'needs_info');
    const rows: Row[] = r.unverified.map((w) => ({ who: 'Unverified workspace', ref: <span className="mono text-[12px] text-ink-2">{w.productAccountId}</span>, what: `${fmtInt(w.units)} runs held out of totals`, ...toFinding(f6) }));
    const noAcct = r.customers.filter((cu) => cu.productAccounts.length === 0);
    rows.push(...noAcct.map((cu) => ({ who: short(cu.name), what: 'No verified product account — usage not determinable', ...toFinding(fnd(cu.nsId, (f) => f.classification === 'needs_info')) })));
    rows.push(...r.usageValidation.outsideMappingWindow.map((x) => ({ who: 'Mapped workspace', ref: <span className="mono text-[12px] text-ink-2">{x.product_account_id}</span>, what: `${fmtInt(Number(x.units))} runs on ${fmtDate(x.service_date)} outside every mapping window — not attributed`, link: 'See Data Sources' })));
    const multi = r.customers.filter((cu) => cu.productAccounts.length > 1);
    return {
      title: 'Workspaces and customers not verified to each other',
      summary: <>{r.unverified.length} workspace{r.unverified.length === 1 ? ' has' : 's have'} no verified owner; its usage is reported but kept out of all totals until Product Operations confirms who it belongs to.{noAcct.length ? <> {noAcct.length} customer{noAcct.length === 1 ? ' has' : 's have'} no verified product account, so {noAcct.length === 1 ? 'its' : 'their'} usage can't be measured. The two lists are not matched to each other (MSG-2026-131).</> : null}</>,
      rows,
      note: multi.length ? <>Also checked: {multi.map((cu, i) => <span key={cu.nsId}>{i ? ' and ' : ''}<a className="hover:underline hover:text-accent" href={`#/billing/${cu.nsId}`}>{short(cu.name)}</a></span>)} each have two workspaces (East + West), combined before applying the allowance.</> : undefined,
    };
  }
  if (c.id === 'USG-3') {
    const rows = r.customers.flatMap((cu) => cu.usage.lateRecords.map((x) => ({
      who: short(cu.name),
      ref: <span className="mono text-[12px] text-ink-2">{x.record_id}</span>,
      what: `${fmtInt(x.units)} runs for ${fmtDate(x.service_date)} arrived ${fmtDate(x.ingested_at.slice(0, 10))}, after the usage invoice`,
      ...toFinding(fnd(cu.nsId, (f) => f.classification !== 'valid')),
    })));
    const cut = r.usageValidation.afterCutoff.length;
    return { title: 'Usage arrived after invoicing', summary: <>{rows.length} record{rows.length === 1 ? '' : 's'} arrived after the customer was already invoiced. {cut ? `${cut} record${cut === 1 ? '' : 's'} arrived after the close cutoff and ${cut === 1 ? 'is' : 'are'} excluded.` : 'Nothing arrived after the close cutoff.'}</>, rows };
  }
  if (c.id === 'PKG-2') {
    const exp = r.config.expectedRowCounts ?? {};
    const rows = Object.entries(exp).filter(([f, n]) => (r.loaded.physicalRows[f] ?? 0) !== n).map(([f, n]) => ({ who: f, ref: `${fmtInt(r.loaded.physicalRows[f] ?? 0)} rows`, what: `${fmtInt(n)} expected`, link: 'See Data Sources' }));
    return { title: 'Files incomplete or changed', summary: `${rows.length} file${rows.length === 1 ? ' has' : 's have'} a different row count than the source system reported. Findings that depend on ${rows.length === 1 ? 'it' : 'them'} may be incomplete.`, rows };
  }
  return { title: c.name, summary: c.detail, rows: (c.items ?? []).filter((i) => !i.endsWith(' ✓')).map((i) => ({ who: i, link: '' })) };
}

/** Status tiles: quiet passes, loud problems. Each tile carries a glyph, so status never rests on colour alone. */
function tileCls(s: string) {
  return s === 'fail' ? 'bg-red' : s === 'warn' ? 'bg-warning' : 'bg-green-wash ring-1 ring-inset ring-green-line';
}
function TileGlyph({ s, small }: { s: string; small?: boolean }) {
  const z = small ? 10 : 12;
  if (s === 'fail') return <X size={z} strokeWidth={3} className="text-white" aria-hidden />;
  if (s === 'warn') return <span aria-hidden className={cx('font-bold leading-none text-[#0b0b0b]', small ? 'text-[10px]' : 'text-[12px]')}>!</span>;
  return <Check size={small ? 9 : 11} strokeWidth={3} className="text-green" aria-hidden />;
}
