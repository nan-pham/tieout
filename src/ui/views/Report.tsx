import { useState } from 'react';
import { ArrowLeft, Check, Copy, Printer } from 'lucide-react';
import type { Ctx } from '../../App';
import type { Finding } from '../../engine/findings';
import type { Team } from '../../engine/types';
import { fmtDate, fmtUSD } from '../../engine/util';
import { Btn, Money, cx, FilterChip } from '../kit';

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
    lines.push(`${f.id} ${short(f.customer?.name)} — ${f.title} (${amt})${decisions[f.id]?.status === 'approved' ? ' ✓ approved' : ''}`);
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
  // lead with the evidence that decides the finding: amendment terms, the Stripe line, late records / register rows
  const evRank = (e: Finding['evidence'][number]) => /^contracts\/AM-/.test(e.source.file) ? 0 : e.source.file === 'stripe_invoice_lines.csv' ? 1 : (e.source.file === 'contract_register.csv' || e.label === 'Late record') ? 2 : e.source.file.startsWith('contracts/') ? 3 : 4;
  const evidenceLine = (f: Finding) => [...f.evidence].sort((a, b) => evRank(a) - evRank(b)).slice(0, 3).map((e) => `${e.source.file.replace(/^contracts\//, '')} ${e.source.ref}${e.source.text ? ` — “${e.source.text.slice(0, 90)}${e.source.text.length > 90 ? '…' : ''}”` : ''}`).join(' · ');
  const generated = new Date();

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

      <article className="max-w-[860px] mx-auto my-8 print:my-0 bg-surface shadow-sh1 print:shadow-none rounded-card print:rounded-none px-14 py-12 print:px-0 print:py-0 text-[14px] leading-relaxed">
        <header className="border-b border-line pb-5">
          <div className="text-[13px] text-ink-3">RelayCloud · Revenue Accounting · Prepared for Priya Shah, Controller</div>
          <h1 className="text-[26px] font-semibold tracking-tight mt-1">{r.month.longLabel} Billing Review — Findings Report</h1>
          <div className="text-[13px] text-ink-2 mt-1">Close cutoff {r.config.closeCutoff.replace('T', ' ').slice(0, 16)} MT · Generated {fmtDate(generated.toISOString())}{scopeLabel ? ` · Scope: ${scopeLabel}` : ''}</div>
        </header>

        {!scopeTeam && k === 'all' && (
          <section className="mt-6">
            <h2 className="text-[16px] font-semibold break-after-avoid">Summary</h2>
            <div className="grid grid-cols-4 gap-3 mt-3">
              {[['Underbilled', fmtUSD(t.underbilledCents), `${M} service`], ['Overbilled', fmtUSD(t.overbilledCents), `${M} service`], [`${M} revenue`, fmtUSD(t.usageRevenueAdjCents + t.platformRevenueAdjCents, { sign: true }), `${r.journalEntries.length} proposed entries`], ['Held, not in totals', r.unverified.length ? `${r.unverified.reduce((s, w) => s + w.units, 0).toLocaleString()} runs` : '—', 'unverified workspace']].map(([l, v, s]) => (
                <div key={l} className="bg-surface-2 rounded-ctl px-3 py-2.5 print:border print:border-line"><div className="text-[12px] text-ink-2">{l}</div><div className="text-[18px] font-semibold num">{v}</div><div className="text-[12px] text-ink-3">{s}</div></div>
              ))}
            </div>
            <p className="mt-3 text-ink-2">
              Contract terms and validated usage were recalculated for all {r.customers.length} customers and compared with Stripe billing and the NetSuite ledger.
              {' '}{r.findings.filter((f) => f.classification === 'error').length} errors need billing corrections and/or {M} entries; {(() => { const n = r.findings.filter((f) => f.classification === 'needs_info').length; return `${n} item${n === 1 ? ' needs' : 's need'} more information`; })()}; {r.findings.filter((f) => f.classification === 'valid').length} differences are explained and need no action.
              {independent && !independent.mismatches.length ? ` Results tie out to an independent recalculation (${independent.checked} values, $0.00 difference).` : ''}
              {' '}Billing documents carry {r.month.nextLabel} issue dates; {M} entries post to {r.month.glPeriod}. Nothing is posted until approved.
            </p>
          </section>
        )}

        <section className="mt-7">
          <h2 className="text-[16px] font-semibold break-after-avoid">{scopeTeam ? `${scopeTeam}: What to Do` : 'Findings Requiring Action'}</h2>
          {corrections.length === 0 && <p className="text-ink-3 mt-2">None in this scope.</p>}
          {corrections.map((f) => (
            <div key={f.id} className="mt-4 pt-4 border-t border-line break-inside-avoid">
              <div className="flex items-baseline gap-3">
                <span className="mono text-[12px] text-ink-3">{f.id}</span>
                <span className="font-semibold">{short(f.customer?.name)}</span>
                <span className="text-ink-2 flex-1">{f.title}</span>
                <span className="text-right whitespace-nowrap">{f.conditional ? <span className="text-blue">{fmtUSD(f.conditional.minCents)}–{fmtUSD(f.conditional.maxCents)} conditional</span> : <><Money c={f.billingImpactCents} sign className="font-semibold" /><span className="text-ink-3 text-[12px]"> billing</span></>}</span>
              </div>
              <p className="mt-1.5">{f.summary}</p>
              <div className="mt-1.5 text-[13px] text-ink-2"><span className="font-medium text-ink">{M} books: </span>{f.revenueImpactCents ? `${fmtUSD(f.revenueImpactCents, { sign: true })} revenue entry. ` : 'No revenue change. '}{f.booksNote}</div>
              <div className="mt-1 text-[12px] text-ink-3"><span className="font-medium text-ink-2">Evidence: </span>{evidenceLine(f)}</div>
              <ul className="mt-2 space-y-0.5">{f.actions.filter((a) => !scopeTeam || a.team === scopeTeam).map((a, i) => <li key={i} className="flex gap-2"><TaskBox d={decisions[`task:${f.id}:${f.actions.indexOf(a)}`]} /><span>{!scopeTeam && <span className="font-medium">{a.team}: </span>}{a.action}</span></li>)}</ul>
              {(f.billingDocIds.length > 0 || f.jeIds.length > 0) && (
                <div className={cx('mt-2 text-[12px]', approved(f.id) ? 'text-green' : decisions[f.id] ? 'text-red' : 'text-amber')}>
                  {decisions[f.id] ? `${decisions[f.id].status === 'approved' ? 'Approved' : 'Rejected'} by ${decisions[f.id].by}, ${new Date(decisions[f.id].at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}${decisions[f.id].note ? ` — “${decisions[f.id].note}”` : ''}` : 'Awaiting Controller approval'}
                </div>
              )}
            </div>
          ))}
        </section>

        {!scopeTeam && corrections.length > 0 && (
          <section className="mt-8">
            <h2 className="text-[16px] font-semibold break-after-avoid">Actions by Team</h2>
            <div className="grid grid-cols-2 gap-x-8 gap-y-4 mt-3">
              {TEAMS.map((tm) => {
                const items = corrections.flatMap((f) => f.actions.filter((a) => a.team === tm).map((a) => ({ f, a })));
                if (!items.length) return null;
                return (
                  <div key={tm}>
                    <div className="font-semibold">{tm} <span className="text-ink-3 font-normal">({items.length})</span></div>
                    <ul className="mt-1 space-y-1 text-[13px]">{items.map(({ f, a }, i) => <li key={i} className="flex gap-2"><TaskBox d={decisions[`task:${f.id}:${f.actions.indexOf(a)}`]} /><span><span className="font-medium">{short(f.customer?.name)}:</span> {a.action}</span></li>)}</ul>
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
            <ul className="mt-2 space-y-1.5 text-[13px]">{valid.map((f) => <li key={f.id}><span className="font-medium">{short(f.customer?.name)}:</span> {f.title}. <span className="text-ink-2">{f.booksNote}</span></li>)}</ul>
          </section>
        )}

        {fus.length > 0 && (
          <section className="mt-8">
            <h2 className="text-[16px] font-semibold break-after-avoid">Follow-Ups for {r.month.nextLabel}</h2>
            <ul className="mt-2 space-y-1.5 text-[13px]">{fus.map((x) => <li key={x.id} className="flex gap-2"><span className="text-ink-3">☐</span><span><span className="font-medium">{x.customer.replace(/, Inc\.$/, '')} ({x.team}):</span> {x.title}. <span className="text-ink-2">{x.detail}</span></span></li>)}</ul>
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
