import { Fragment, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, Copy, Printer } from 'lucide-react';
import type { Ctx } from '../../App';
import type { Finding } from '../../engine/findings';
import type { Team } from '../../engine/types';
import { fmtDateTime, fmtUSD } from '../../engine/util';
import { Btn, Money, cx, FilterChip } from '../kit';

/** Lead with the evidence that decides the finding: amendment terms, the Stripe line, late records / register rows. The Findings view uses the same order. */
export const evRank = (e: Finding['evidence'][number]) => /^contracts\/AM-/.test(e.source.file) ? 0 : e.source.file === 'stripe_invoice_lines.csv' ? 1 : (e.source.file === 'contract_register.csv' || e.label === 'Late record') ? 2 : e.source.file.startsWith('contracts/') ? 3 : 4;

export const TEAMS: Team[] = ['Billing', 'Revenue Accounting', 'Product Operations', 'Controller'];
export type ReportFilter = 'all' | 'error' | 'under' | 'over' | 'needs_info' | 'valid' | 'awaiting';

export function matchFilter(f: Finding, k: ReportFilter, approved: (id: string) => boolean) {
  return k === 'all' ? true
    : k === 'under' ? f.classification === 'error' && f.billingImpactCents > 0
    : k === 'over' ? f.classification === 'error' && f.billingImpactCents < 0
    : k === 'awaiting' ? (f.billingDocIds.length > 0 || f.jeIds.length > 0) && !approved(f.id)
    : f.classification === k;
}

const short = (n?: string) => (n ?? 'Unverified workspace').replace(/, Inc\.$/, '');

/** Plain-text summary for Slack / email. */
export function summaryText(ctx: Ctx, team?: Team): string {
  const { r, decisions, independent } = ctx;
  const t = r.totals;
  const M = r.month.longLabel;
  const act = r.findings.filter((f) => f.classification !== 'valid');
  const lines: string[] = [];
  lines.push(`${M} billing review${team ? ` — ${team} actions` : ''}`);
  if (!team) {
    lines.push(`• Underbilled ${fmtUSD(t.underbilledCents)} · Overbilled ${fmtUSD(t.overbilledCents)} (${r.month.label} service)`);
    lines.push(`• ${r.month.label} revenue ${fmtUSD(t.usageRevenueAdjCents + t.platformRevenueAdjCents, { sign: true })} across ${r.journalEntries.length} proposed entries`);
    if (r.unverified.length) lines.push(`• ${r.unverified.reduce((s, w) => s + w.units, 0).toLocaleString()} runs on an unverified workspace held for Product Operations (not in totals)`);
    if (independent && !independent.mismatches.length) lines.push(`• Ties out to an independent recalculation (${independent.checked} values, $0.00 difference)`);
    lines.push('');
  }
  for (const f of act) {
    const acts = f.actions.filter((a) => !team || a.team === team);
    if (team && !acts.length) continue;
    const amt = f.conditional ? `conditional ${fmtUSD(f.conditional.minCents)}–${fmtUSD(f.conditional.maxCents)}` : `${fmtUSD(f.billingImpactCents, { sign: true })} billing${f.revenueImpactCents ? `, ${fmtUSD(f.revenueImpactCents, { sign: true })} revenue` : ''}`;
    lines.push(`${f.id} ${short(f.customer?.name)} — ${f.title} (${amt})${decisions[f.id]?.status === 'approved' ? ' ✓ approved' : decisions[f.id]?.status === 'rejected' ? ' ✗ rejected' : ''}`);
    for (const a of acts) lines.push(`   ${team ? '' : `[${a.team}] `}${a.action}`);
  }
  if (!team) lines.push('', `${r.findings.filter((f) => f.classification === 'valid').length} other differences explained — no action.`);
  return lines.join('\n');
}

export default function Report({ ctx, team, filter }: { ctx: Ctx; team?: string; filter?: string }) {
  const { r, decisions, independent } = ctx;
  const [copied, setCopied] = useState(false);
  const scopeTeam = TEAMS.find((x) => x === team);
  const k = (filter as ReportFilter) ?? 'all';
  const approved = (id: string) => decisions[id]?.status === 'approved';
  const inScope = (f: Finding) => matchFilter(f, k, approved) && (!scopeTeam || f.actions.some((a) => a.team === scopeTeam));
  const t = r.totals, M = r.month.label;
  const corrections = r.findings.filter((f) => f.classification !== 'valid' && inScope(f));
  const valid = r.findings.filter((f) => f.classification === 'valid' && inScope(f));
  const jes = r.journalEntries.filter((j) => corrections.some((f) => f.id === j.findingId));
  const fus = r.followUps.filter((x) => (!scopeTeam || x.team === scopeTeam) && (!x.findingId || corrections.some((f) => f.id === x.findingId)));
  const scopeLabel = [scopeTeam ? `${scopeTeam} actions` : null, k !== 'all' ? ({ error: 'errors', under: 'underbilling', over: 'overbilling', needs_info: 'needs information', valid: 'valid explanations', awaiting: 'awaiting approval' } as Record<string, string>)[k] : null].filter(Boolean).join(' · ');
  const setScope = (tm: string, fl: string) => { const p = new URLSearchParams(); if (tm) p.set('team', tm); if (fl && fl !== 'all') p.set('filter', fl); window.location.hash = `/report${p.toString() ? `?${p}` : ''}`; };
  const copy = async () => { try { await navigator.clipboard.writeText(summaryText(ctx, scopeTeam)); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ } };
  const evRef = (e: Finding['evidence'][number]) => {
    const pdf = /^contracts\/(.+)\.pdf$/.exec(e.source.file);
    const line = /^p(\d+):L(\d+)$/.exec(e.source.ref);
    if (pdf) return `${pdf[1]}${line ? ` p.${line[1]} line ${line[2]}` : ''}`;
    if (e.source.file.endsWith('.pdf')) return e.source.ref; // messages: MSG-…
    return e.label.includes(e.source.ref) ? '' : e.source.ref;
  };
  const evidenceItems = (f: Finding) => [...f.evidence].sort((a, b) => evRank(a) - evRank(b)).slice(0, 3).map((e) => { const ref = evRef(e); return ref && !e.label.includes(ref) ? `${e.label} (${ref})` : e.label; });
  const firstSentence = (x: string) => (/^(.+?[.!?])(?=\s+[A-Z(]|$)/.exec(x.trim())?.[1] ?? x).trim();
  const docOf = (f: Finding) => r.billingDocs.find((d) => f.billingDocIds.includes(d.id));
  const jesOf = (f: Finding) => r.journalEntries.filter((j) => f.jeIds.includes(j.id));
  const billingCell = (f: Finding) => {
    const d = docOf(f);
    if (d) return `${d.type === 'Credit note' ? 'Credit note' : 'Invoice'} ${fmtUSD(d.amountCents)}`;
    if (f.classification === 'needs_info') return f.conditional ? `Hold · ${fmtUSD(f.conditional.minCents)}–${fmtUSD(f.conditional.maxCents)} if billable` : 'Hold';
    return '—';
  };
  const entryCell = (f: Finding) => {
    const n = jesOf(f).length;
    if (n) return `${f.revenueImpactCents ? `${fmtUSD(f.revenueImpactCents, { sign: true })} revenue` : 'Reclass only'}${n > 1 ? ` (${n} entries)` : ''}`;
    return f.classification === 'error' ? 'None (books already right)' : 'None';
  };
  const statusCell = (f: Finding) => decisions[f.id] ? (decisions[f.id].status === 'approved' ? 'Approved' : 'Rejected') : (f.billingDocIds.length || f.jeIds.length) ? 'Awaiting approval' : 'Needs information';
  const statusTone = (x: string) => x === 'Approved' ? 'text-green' : x === 'Rejected' ? 'text-red' : x === 'Needs information' ? 'text-blue' : 'text-amber';
  const generated = new Date();
  const nErr = r.findings.filter((f) => f.classification === 'error').length;
  const nInfo = r.findings.filter((f) => f.classification === 'needs_info').length;
  const nValid = r.findings.filter((f) => f.classification === 'valid').length;
  const hasRevenueIncrease = corrections.some((f) => f.revenueImpactCents > 0 && f.billingDocIds.length);
  const teamsShown = scopeTeam ? [scopeTeam] : TEAMS;
  const th = 'py-1.5 pr-3 font-medium text-left';
  const td = 'py-1.5 pr-3 align-top';

  return (
    <div className="min-h-screen bg-surface-2 print:bg-white">
      <div className="no-print sticky top-0 z-10 bg-surface/90 backdrop-blur border-b border-line">
        <div className="max-w-[860px] mx-auto px-6 py-3 flex items-center gap-2">
          <Btn kind="ghost" onClick={() => history.length > 1 ? history.back() : (window.location.hash = '/overview')}><ArrowLeft size={15} /> Back</Btn>
          <div className="ml-2"><FilterChip label="Team" value={scopeTeam ?? ''} empty="" onChange={(v) => setScope(v, k)} options={[{ value: '', label: 'All teams' }, ...TEAMS.map((x) => ({ value: x as string, label: x }))]} /></div>
          <FilterChip label="Findings" value={k} empty="all" onChange={(v) => setScope(scopeTeam ?? '', v)} options={[['all', 'All findings'], ['error', 'Errors'], ['under', 'Underbilled'], ['over', 'Overbilled'], ['needs_info', 'Needs information'], ['awaiting', 'Awaiting approval']].map(([v, l]) => ({ value: v, label: l }))} />
          <div className="ml-auto flex gap-2">
            <Btn onClick={copy}>{copied ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy Summary</>}</Btn>
            <Btn kind="primary" onClick={() => window.print()}><Printer size={15} /> Save as PDF</Btn>
          </div>
        </div>
      </div>

      <article className="report-print max-w-[860px] mx-auto my-8 print:my-0 bg-surface shadow-sh1 print:shadow-none rounded-card print:rounded-none px-14 py-12 print:px-0 print:py-0 text-[14px] leading-relaxed">
        <header className="border-b border-line pb-5">
          <div className="text-[13px] text-ink-3">RelayCloud · Revenue Accounting · Prepared for Priya Shah, Controller</div>
          <h1 className="text-[26px] font-semibold tracking-tight mt-1">{r.month.longLabel} Billing Review — Findings Report</h1>
          <div className="text-[13px] text-ink-2 mt-1">Close cutoff {fmtDateTime(r.config.closeCutoff)} MT · Generated {generated.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}{scopeLabel ? ` · Scope: ${scopeLabel}` : ''}</div>
        </header>

        {!scopeTeam && k === 'all' && (
          <section className="mt-6">
            <h2 className="text-[16px] font-semibold break-after-avoid">Summary</h2>
            <div className="grid grid-cols-4 gap-3 mt-3">
              {[['Underbilled', fmtUSD(t.underbilledCents), `${M} service`], ['Overbilled', fmtUSD(t.overbilledCents), `${M} service`], [`${M} revenue`, fmtUSD(t.usageRevenueAdjCents + t.platformRevenueAdjCents, { sign: true }), `${r.journalEntries.length} proposed entries`], ['Held, not in totals', r.unverified.length ? `${r.unverified.reduce((s, w) => s + w.units, 0).toLocaleString()} runs` : '—', 'unverified workspace']].map(([l, v, sub]) => (
                <div key={l} className="bg-surface-2 rounded-ctl px-3 py-2.5 print:border print:border-line"><div className="text-[12px] text-ink-2">{l}</div><div className="text-[18px] font-semibold num">{v}</div><div className="text-[12px] text-ink-3">{sub}</div></div>
              ))}
            </div>
            <ul className="mt-3 space-y-1 text-[13px] text-ink-2 list-disc pl-5">
              <li>All {r.customers.length} customers recalculated from contract terms and validated usage, then compared with Stripe billing and the NetSuite ledger{independent && !independent.mismatches.length ? `; ties out to an independent recalculation (${independent.checked} values, $0.00 difference)` : ''}.</li>
              <li><span className="text-ink font-medium">{nErr} error{nErr === 1 ? '' : 's'}</span> to correct · <span className="text-ink font-medium">{nInfo} item{nInfo === 1 ? '' : 's'}</span> need{nInfo === 1 ? 's' : ''} more information · {nValid} difference{nValid === 1 ? '' : 's'} explained, no action.</li>
              <li>Billing documents carry {r.month.nextLabel} issue dates; {M} entries post to {r.month.glPeriod}. Nothing is posted until approved.</li>
              {hasRevenueIncrease && <li>Revenue increases on underbilled items assume the supplemental invoice is approved and collection is expected; a waived charge is a price concession (ASC 606-10-32-7) and is not recognized.</li>}
            </ul>
          </section>
        )}

        {corrections.length > 0 && (
          <section className="mt-7">
            <h2 className="text-[16px] font-semibold break-after-avoid">Findings at a Glance</h2>
            <table className="w-full mt-2 text-[13px] border-collapse">
              <thead><tr className="text-ink-3 border-b border-line"><th className={th}>#</th><th className={th}>Customer</th><th className={th}>Issue</th><th className={th}>Billing fix</th><th className={th}>{M} entry</th><th className={cx(th, 'pr-0')}>Status</th></tr></thead>
              <tbody>{corrections.map((f) => { const st = statusCell(f); return (
                <tr key={f.id} className="border-b border-line break-inside-avoid">
                  <td className={cx(td, 'mono text-[12px] text-ink-3 whitespace-nowrap')}>{f.id}</td>
                  <td className={cx(td, 'font-medium')}>{short(f.customer?.name)}</td>
                  <td className={td}>{f.label}</td>
                  <td className={cx(td, 'num')}>{billingCell(f)}</td>
                  <td className={cx(td, 'num')}>{entryCell(f)}</td>
                  <td className={cx(td, 'pr-0 whitespace-nowrap', statusTone(st))}>{st}</td>
                </tr>); })}</tbody>
            </table>
          </section>
        )}

        <section className="mt-8">
          <h2 className="text-[16px] font-semibold break-after-avoid">{scopeTeam ? `${scopeTeam}: Findings` : 'Finding Details'}</h2>
          {corrections.length === 0 && <p className="text-ink-3 mt-2">None in this scope.</p>}
          {corrections.map((f) => {
            const d = docOf(f), js = jesOf(f), ev = evidenceItems(f);
            const rows: [string, ReactNode][] = [
              ['What happened', f.summary],
              ['Billing', d ? `${d.type} ${fmtUSD(d.amountCents)}: ${d.description.replace(/:\s*\$[\d,.]+$/, '')}` : f.classification === 'needs_info' ? 'Hold until resolved' : 'None'],
              [`${M} books`, <>{firstSentence(f.booksNote)}{js.length ? <span className="mono text-[12px] text-ink-3"> ({js.map((j) => j.id).join(', ')})</span> : null}</>],
              ...(f.reportNote ? [['Note', f.reportNote] as [string, ReactNode]] : []),
              ['Evidence', ev.join(' · ')],
            ];
            return (
              <div key={f.id} className="mt-3 pt-3 border-t border-line break-inside-avoid">
                <div className="flex items-baseline gap-3">
                  <span className="mono text-[12px] text-ink-3">{f.id}</span>
                  <span className="font-semibold">{short(f.customer?.name)}</span>
                  <span className="text-ink-2 flex-1">{f.label}</span>
                  <span className="text-right whitespace-nowrap">{f.conditional ? <span className="text-blue">{fmtUSD(f.conditional.minCents)}–{fmtUSD(f.conditional.maxCents)} conditional</span> : f.billingImpactCents ? <><Money c={f.billingImpactCents} sign className="font-semibold" /><span className="text-ink-3 text-[12px]"> billing</span></> : <span className="text-blue">Needs information</span>}</span>
                </div>
                <dl className="mt-1.5 grid grid-cols-[110px_minmax(0,1fr)] gap-x-4 gap-y-0.5 text-[13px] leading-snug">
                  {rows.map(([l, v]) => <Fragment key={l}><dt className="text-ink-3">{l}</dt><dd className={l === 'Evidence' ? 'text-ink-2' : ''}>{v}</dd></Fragment>)}
                </dl>
              </div>
            );
          })}
        </section>

        {corrections.length > 0 && (
          <section className="mt-8">
            <h2 className="text-[16px] font-semibold break-after-avoid">Actions by Team</h2>
            <div className={cx('mt-3 gap-x-8 gap-y-4', teamsShown.length > 1 ? 'grid grid-cols-2' : '')}>
              {teamsShown.map((tm) => {
                const items = corrections.flatMap((f) => f.actions.filter((a) => a.team === tm).map((a) => ({ f, a })));
                if (!items.length) return null;
                return (
                  <div key={tm}>
                    <div className="font-semibold">{tm} <span className="text-ink-3 font-normal">({items.length})</span></div>
                    <ul className="mt-1 space-y-1 text-[13px]">{items.map(({ f, a }, i) => <li key={i} className="flex gap-2"><TaskBox d={decisions[`task:${f.id}:${f.actions.indexOf(a)}`]} /><span><span className="font-medium">{short(f.customer?.name)}</span> <span className="mono text-[11px] text-ink-3">{f.id}</span>: {a.action}</span></li>)}</ul>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {jes.length > 0 && (!scopeTeam || scopeTeam === 'Revenue Accounting' || scopeTeam === 'Controller') && (
          <section className="mt-8">
            <h2 className="text-[16px] font-semibold break-after-avoid">Proposed {r.month.label} Entries</h2>
            <table className="w-full mt-2 text-[13px] border-collapse">
              <thead><tr className="text-left text-ink-3 border-b border-line"><th className="py-1.5 font-medium">Entry</th><th className="font-medium">Customer</th><th className="font-medium">Account</th><th className="font-medium text-right">Debit</th><th className="font-medium text-right">Credit</th></tr></thead>
              <tbody>{jes.flatMap((j) => j.lines.map((l, i) => (
                <tr key={j.id + i} className={cx(i === j.lines.length - 1 && 'border-b border-line')}>
                  <td className="py-1 mono text-[12px]">{i === 0 ? j.id : ''}</td><td>{i === 0 ? short(j.customer.name) : ''}</td><td>{l.account} {l.accountName}</td>
                  <td className="text-right num">{l.debitCents ? fmtUSD(l.debitCents) : ''}</td><td className="text-right num">{l.creditCents ? fmtUSD(l.creditCents) : ''}</td>
                </tr>)))}</tbody>
            </table>
          </section>
        )}

        {valid.length > 0 && (k === 'all' || k === 'valid') && !scopeTeam && (
          <section className="mt-8">
            <h2 className="text-[16px] font-semibold break-after-avoid">Explained — No Action</h2>
            <table className="w-full mt-2 text-[13px] border-collapse">
              <thead><tr className="text-ink-3 border-b border-line"><th className={th}>Customer</th><th className={th}>Difference</th><th className={cx(th, 'pr-0')}>Why no action</th></tr></thead>
              <tbody>{valid.map((f) => (
                <tr key={f.id} className="border-b border-line"><td className={cx(td, 'font-medium whitespace-nowrap')}>{short(f.customer?.name)}</td><td className={td}>{f.label}</td><td className={cx(td, 'pr-0 text-ink-2')}>{firstSentence(f.summary)}</td></tr>
              ))}</tbody>
            </table>
          </section>
        )}

        {fus.length > 0 && (
          <section className="mt-8">
            <h2 className="text-[16px] font-semibold break-after-avoid">Follow-Ups for {r.month.nextLabel}</h2>
            <table className="w-full mt-2 text-[13px] border-collapse">
              <thead><tr className="text-ink-3 border-b border-line"><th className={cx(th, 'w-6')} /><th className={th}>Customer</th><th className={th}>Check in the next run</th><th className={cx(th, 'pr-0')}>Owner</th></tr></thead>
              <tbody>{fus.map((x) => (
                <tr key={x.id} className="border-b border-line"><td className={cx(td, 'text-ink-3')}>☐</td><td className={cx(td, 'font-medium whitespace-nowrap')}>{x.customer.replace(/, Inc\.$/, '')}</td><td className={td}>{x.title}{x.amountCents ? ` (${fmtUSD(Math.abs(x.amountCents))} ${x.amountCents > 0 ? 'underbilled' : 'overbilled'})` : ''}</td><td className={cx(td, 'pr-0 whitespace-nowrap text-ink-2')}>{x.team}</td></tr>
              ))}</tbody>
            </table>
          </section>
        )}

        <footer className="mt-10 pt-4 border-t border-line text-[12px] text-ink-3">
          Generated by Tieout from the {M} export package. Amounts in USD, rounded half up once per component. Every figure traces to a source row or contract line in the app and the exported workpaper.
        </footer>
      </article>
    </div>
  );
}

function TaskBox({ d }: { d?: { by: string; at: string } }) {
  if (!d) return <span className="text-ink-3">☐</span>;
  const who = d.by.replace(/\s*\(.*\)$/, '').split(/\s+/).map((w) => w[0]).join('');
  return <span className="text-green whitespace-nowrap" title={`Done by ${d.by}`}>☑<span className="text-[11px] ml-1">{who} {new Date(d.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span></span>;
}
