import { useState } from 'react';
import type { Ctx } from '../../App';
import { ACCT_NAME } from '../../engine/review';
import { fmtDate, fmtInt, fmtRate, fmtUSD } from '../../engine/util';
import { Avatar, Card, Check, DocLink, Money, PdfLink, Pill, Source, Tabs, classLabel, classTone, kindLabel, kindTone } from '../kit';

type Tab = 'summary' | 'contract' | 'usage' | 'platform' | 'ledger';

export default function CustomerDetail({ ctx, nsId }: { ctx: Ctx; nsId: string }) {
  const { r } = ctx;
  const [tab, setTab] = useState<Tab>('summary');
  const c = r.customers.find((x) => x.nsId === nsId);
  if (!c) return <div>Customer not found.</div>;
  const M = r.month.label;
  const u = c.usage, p = c.platform, rv = c.revenue;
  const fs = r.findings.filter((f) => f.customer?.nsId === nsId);
  const o = c.order;
  const platDiff = p.billingDiffCents;
  return (
    <div>
      <div className="text-[13px] text-ink-3">{o.billingFrequency.value === 'annual' ? 'Annual prepaid' : 'Monthly in advance'} · {c.contractId}</div>
      <h2 className="text-[24px] font-semibold tracking-tight mt-1 flex items-center gap-3"><Avatar name={c.name} size={38} />{c.name}</h2>
      <div className="mt-4">
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'summary', label: 'Summary' }, { id: 'contract', label: 'Contract' }, { id: 'usage', label: 'Usage' }, { id: 'platform', label: 'Platform' }, { id: 'ledger', label: 'Ledger' }]} />
      </div>

      {tab === 'summary' && (
        <div className="space-y-4">
          <Card>
            <Check ok={platDiff === 0} label={platDiff === 0 ? 'Platform billed as contracted' : `Platform ${platDiff > 0 ? 'underbilled' : 'overbilled'} ${fmtUSD(Math.abs(platDiff))}`} detail={`${p.comparisons.filter((x) => !x.expected.laterService).length} ${p.comparisons.filter((x) => !x.expected.laterService).length === 1 ? 'invoice covers' : 'invoices cover'} the period${p.additionalCharges.length ? ` + ${p.additionalCharges.map((x) => x.label).join(', ')}` : ''}`} />
            <Check ok={c.productAccounts.length === 0 ? null : u.billingDiffCents === 0} label={c.productAccounts.length === 0 ? 'No verified product account' : u.billingDiffCents === 0 ? 'Usage billed as contracted' : `Usage ${u.billingDiffCents > 0 ? 'underbilled' : 'overbilled'} ${fmtUSD(Math.abs(u.billingDiffCents))}`} detail={c.productAccounts.length ? `${fmtInt(u.units)} runs vs ${fmtInt(u.allowance.value)} allowance at ${fmtRate(u.rateMicros)} → ${fmtUSD(u.expectedNetCents)} owed, ${fmtUSD(u.actualNetCents)} billed` : 'Usage cannot be measured until Product Ops verifies this customer\'s workspaces — not treated as zero.'} />
            <Check ok={rv.adjCents + u.accrualDiffCents === 0} label={rv.adjCents + u.accrualDiffCents === 0 ? 'Revenue booked correctly' : `Revenue ${rv.adjCents + u.accrualDiffCents > 0 ? 'understated' : 'overstated'} ${fmtUSD(Math.abs(rv.adjCents + u.accrualDiffCents))}`} detail={`Platform ${fmtUSD(rv.expectedCents)} (days/365) · usage ${fmtUSD(u.expectedNetCents)}`} />
          </Card>
          {fs.length > 0 && (
            <Card title="Findings" pad={false}>
              <div className="pt-2">{fs.map((f) => (
                <a key={f.id} href={`#/findings/${f.id}`} className="flex items-center gap-3 px-5 py-3 border-t border-line hover:bg-surface-2">
                  <span className="mono text-[12px] text-ink-3">{f.id}</span>
                  <span className="flex-1">{f.label}</span>
                  <Pill t={f.classification === 'error' ? kindTone[f.kind] : classTone[f.classification]}>{f.classification === 'error' ? kindLabel[f.kind] : classLabel[f.classification]}</Pill>
                </a>
              ))}</div>
            </Card>
          )}
          <Card title="Key Terms" right={<PdfLink file={o.file}>Signed order form</PdfLink>}>
            <div className="grid grid-cols-3 gap-4 text-[13px] mt-1">
              <div><div className="text-ink-3">Platform Fee</div><div className="font-medium"><Money c={o.platformFeeCents.value} whole plainCents /> / {o.platformFeeUnit}</div></div>
              <div><div className="text-ink-3">Included Runs</div><div className="font-medium">{fmtInt(o.includedRuns.value)} / month</div></div>
              <div><div className="text-ink-3">Overage</div><div className="font-medium">{fmtRate(o.overageRateMicros.value)} / run</div></div>
            </div>
            {c.amendments.map((a) => <div key={a.doc.documentId.value} className="mt-3 text-[13px] flex items-center gap-2"><DocLink file={a.doc.file} id={a.doc.documentId.value} /> effective {fmtDate(a.doc.effectiveFrom.value)} {a.loadedToBilling ? <Pill t="green">Loaded to billing</Pill> : <Pill t="red">Not in billing</Pill>}</div>)}
          </Card>
          {c.messages.length > 0 && (
        <Card className="mt-4" title="Messages Mentioning This Customer" sub="billing_followups.pdf">
              {c.messages.map((m) => <div key={m.id} className="py-2 border-b border-line last:border-0 text-[13px]"><div className="font-medium flex items-center gap-2 flex-wrap"><PdfLink file={m.source.file} refId={m.source.ref} plain title="Open the message in the PDF">{m.id}</PdfLink> · {m.subject} </div><div className="text-[12px] text-ink-3 mt-0.5">{m.when.replace(/\s+America\/\w+$/, '')} · {m.from}</div><div className="text-ink-2 mt-1">{m.body}</div></div>)}
        </Card>
      )}
        </div>
      )}
      {tab === 'contract' && (
        <Card title="Contract Terms" sub="Extracted from the executed documents. Each value cites the line it came from." right={<PdfLink file={o.file}>Open signed order form</PdfLink>}>
          <table className="tbl text-[13px] mb-3">
            <tbody>
              <tr><td className="text-ink-2">Service term</td><td>{fmtDate(o.serviceStart.value)} – {fmtDate(o.serviceEndInclusive.value)} <span className="text-ink-3">(ends 00:00 {fmtDate(o.serviceEndExclusive.value)})</span></td></tr>
              <tr><td className="text-ink-2">Platform Fee</td><td><Money c={o.platformFeeCents.value} whole /> / {o.platformFeeUnit} · {o.billingFrequency.value} in advance from {fmtDate(o.firstPlatformInvoice.value)} <span className="text-ink-3">(annual <Money c={o.annualPlatformCents} whole plainCents />)</span></td></tr>
              <tr><td className="text-ink-2">Usage</td><td>{fmtInt(o.includedRuns.value)} runs / calendar month · {fmtRate(o.overageRateMicros.value)} per excess run</td></tr>
              <tr><td className="text-ink-2">Payment</td><td>{o.paymentTerms.value}</td></tr>
            </tbody>
          </table>
          <details className="text-[13px]"><summary className="cursor-pointer text-accent">Source lines ({o.documentId.value})</summary>
            <Source s={o.serviceStart.source} label="Service term" /><Source s={o.platformFeeCents.source} label="Platform fee" /><Source s={o.firstPlatformInvoice.source} label="Invoicing" /><Source s={o.overageRateMicros.source} label="Overage rate" /><Source s={o.includedRuns.source} label="Allowance" />
          </details>
          {c.amendments.map((a) => (
            <div key={a.doc.documentId.value} className="mt-4 pt-4 border-t border-line">
              <div className="flex items-center gap-2 mb-2"><DocLink file={a.doc.file} id={a.doc.documentId.value} className="font-semibold" /><span className="text-ink-3">effective {fmtDate(a.doc.effectiveFrom.value)}</span>{a.loadedToBilling ? <Pill t="green">Loaded to billing</Pill> : <Pill t="red">Not in billing</Pill>}</div>
              <table className="tbl text-[13px]"><thead><tr><th>Term</th><th>Previous</th><th>Amended</th></tr></thead>
                <tbody>{a.doc.changes.map((ch) => <tr key={ch.term}><td>{ch.term}</td><td>{ch.previous}</td><td className="font-medium">{ch.amended}</td></tr>)}</tbody></table>
              <details className="text-[13px] mt-2"><summary className="cursor-pointer text-accent">Amendment clauses</summary>{a.doc.clauses.map((cl, i) => <Source key={i} s={{ ...cl.source, text: cl.value }} />)}</details>
            </div>
          ))}
        </Card>
      )}
      {tab === 'usage' && (
        <Card title="Usage" sub="Verified product accounts aggregated before one calendar-month allowance">
          {c.productAccounts.length === 0 && <p className="text-blue text-[13px] mb-3">No verified product account, so this period's usage is not determinable (not zero). Unverified workspaces are reported separately and not matched to customers.</p>}
          <table className="tbl text-[13px]">
            <tbody>
              {u.byAccount.map((a) => <tr key={a.productAccountId}><td className="text-ink-2">{a.label} <span className="num text-[12px] text-ink-3">{a.productAccountId}</span></td><td className="r num">{fmtInt(a.units)} runs · {a.records} days</td></tr>)}
              <tr className="font-medium"><td>Validated runs</td><td className="r num">{fmtInt(u.units)}</td></tr>
              {u.allowance.segments.map((s, i) => <tr key={i}><td className="text-ink-2">Allowance {fmtInt(s.allowance)} × {s.days} days ({fmtDate(s.from)}–{fmtDate(s.toExcl)} excl.)</td><td className="r num">{fmtInt(s.allowance * s.days)}</td></tr>)}
              <tr><td className="text-ink-2">÷ {u.allowance.daysInMonth} days, rounded once half up <div className="text-ink-3 text-[12px]">{u.allowance.note}</div></td><td className="r num font-medium">{fmtInt(u.allowance.value)}</td></tr>
              <tr><td>Billable overage</td><td className="r num">{fmtInt(u.billableUnits)}</td></tr>
              <tr><td>× {fmtRate(u.rateMicros)} contract rate</td><td className="r"><Money c={u.expectedCents} /></td></tr>
              {u.approved.map((a) => <tr key={a.approval_id}><td className="text-ink-2">− approved concession {a.approval_reference}</td><td className="r"><Money c={-u.approvedCents} /></td></tr>)}
              <tr className="font-semibold"><td>Should have billed</td><td className="r"><Money c={u.expectedNetCents} /></td></tr>
              {u.invoiceLines.map((l) => <tr key={l.lineId}><td className="text-ink-2">Billed {l.number} · {fmtInt(l.quantity)} × {fmtRate(l.unitMicros)} <span className="text-ink-3">({l.status})</span></td><td className="r"><Money c={l.amountCents} /></td></tr>)}
              {!u.invoiceLines.length && <tr><td className="text-ink-2">Billed — no usage invoice issued</td><td className="r"><Money c={0} /></td></tr>}
              {u.credits.map((x) => <tr key={x.id}><td className="text-ink-2">Credit {x.number} <Pill t={x.counted ? 'green' : 'gray'}>{x.status}</Pill></td><td className="r">{x.counted ? <Money c={-x.amountCents} /> : <span className="text-ink-3 num">no effect</span>}</td></tr>)}
              <tr className="font-semibold"><td>Billing difference (+ under)</td><td className="r"><Money c={u.billingDiffCents} sign /></td></tr>
              <tr><td className="text-ink-2">Usage accrual booked (4010)</td><td className="r"><Money c={u.accrualCents} /></td></tr>
              <tr className="font-semibold"><td>Usage revenue adjustment</td><td className="r"><Money c={u.accrualDiffCents} sign /></td></tr>
            </tbody>
          </table>
          {u.lateRecords.length > 0 && <div className="mt-3 text-[13px] text-amber">Late records: {u.lateRecords.map((x) => `${x.record_id} (${x.service_date}, ${x.units} runs, ingested ${x.ingested_at})`).join('; ')}</div>}
          {u.duplicateRecordsExcluded > 0 && <div className="mt-2 text-[13px] text-ink-2">{u.duplicateRecordsExcluded} duplicate export row excluded before counting.</div>}
        </Card>
      )}
      {tab === 'platform' && (
        <div className="space-y-4">
        <Card title="Platform Billing" sub="Invoices whose billing period covers the period, plus later invoices issued by cutoff (follow-ups)">
          <table className="tbl text-[13px]">
            <thead><tr><th>Billing period</th><th className="r">Should bill</th><th className="r">Billed</th><th className="r">Δ</th></tr></thead>
            <tbody>
              {p.comparisons.map((x) => (
                <tr key={x.expected.periodStart} className={x.expected.laterService ? 'text-ink-3' : ''}>
                  <td>{fmtDate(x.expected.periodStart)} → {fmtDate(x.expected.periodEnd)}<div className="text-[12px] text-ink-3">{x.expected.basis}{x.actual ? ` · ${x.actual.number} (${x.actual.status})` : ' · not issued'}{x.expected.laterService ? ' · later service — follow-up only' : ''}</div></td>
                  <td className="r"><Money c={x.expected.cents} /></td><td className="r"><Money c={x.actual?.cents ?? 0} /></td><td className="r font-semibold"><Money c={x.diffCents} sign dim0 /></td>
                </tr>
              ))}
              {p.additionalCharges.map((x) => <tr key={x.label}><td>{x.label}<div className="text-[12px] text-ink-3">Additional charge for this period required by the amendment</div></td><td className="r"><Money c={x.cents} /></td><td className="r"><Money c={x.billedCents} /></td><td className="r font-semibold"><Money c={x.cents - x.billedCents} sign dim0 /></td></tr>)}
              {p.notYetDue.map((x) => <tr key={x.issueDate} className="text-ink-3"><td>{fmtDate(x.periodStart)} → {fmtDate(x.periodEnd)}<div className="text-[12px]">Issues {fmtDate(x.issueDate)}, after cutoff — not expected yet</div></td><td className="r"><Money c={x.cents} /></td><td className="r">—</td><td></td></tr>)}
            </tbody>
          </table>
          <p className="text-[12px] text-ink-3 mt-2">Reference only: day-based share of the covering invoices attributable to the period = {fmtUSD(p.octoberDaysShareCents)}. Not used for the comparison and not equal to revenue.</p>
        </Card>
        <Card title="Platform Revenue" sub="Actual service days / 365, base schedule preserved, increments separate">
          <table className="tbl text-[13px]">
            <tbody>
              {rv.components.map((x) => <tr key={x.label}><td>{x.label}<div className="text-[12px] text-ink-3 num">{x.formula} · {fmtDate(x.from)}–{fmtDate(x.toExcl)} excl.</div></td><td className="r"><Money c={x.cents} /></td></tr>)}
              <tr className="font-semibold"><td>Should be recognized</td><td className="r"><Money c={rv.expectedCents} /></td></tr>
              <tr><td className="text-ink-2">Booked (4000){rv.plan && <div className="text-[12px] text-ink-3 num">{rv.plan.planId} · {rv.plan.journal} · plan updated {rv.plan.updatedAt.slice(0, 10)}</div>}</td><td className="r"><Money c={rv.bookedCents} /></td></tr>
              <tr className="font-semibold"><td>Adjustment</td><td className="r"><Money c={rv.adjCents} sign dim0 /></td></tr>
              <tr><td className="text-ink-2">Contract asset: required − already reclassified</td><td className="r"><Money c={c.contractAsset.required1160} /> − <Money c={c.contractAsset.booked1160} /> = <Money c={c.contractAsset.reclassCents} sign dim0 /></td></tr>
            </tbody>
          </table>
          {rv.planNeedsUpdate && <p className="mt-2 text-[13px] text-amber">Plan update needed: {rv.planNeedsUpdate.reason}.</p>}
        </Card>
        </div>
      )}
      {tab === 'ledger' && (
      <Card title="Balance Roll-Forward" sub="Opening + period postings = booked close; + proposed entries = proposed close. This is where billing and revenue meet." pad={false}>
        <table className="tbl text-[13px]">
          <thead><tr><th>Account</th><th className="r">Opening</th><th>Activity</th><th className="r">Booked close</th><th className="r">Proposed</th><th className="r">Proposed close</th></tr></thead>
          <tbody>
            {c.roll.map((a) => (
              <tr key={a.account}>
                <td><span className="num">{a.account}</span> {ACCT_NAME[a.account]}</td>
                <td className="r"><Money c={a.opening} dim0 /></td>
                <td className="text-[12px]">{a.activity.length ? a.activity.map((x) => <div key={x.label} className="flex justify-between gap-4"><span className="text-ink-2">{x.label}</span><Money c={x.cents} /></div>) : <span className="text-ink-3">—</span>}</td>
                <td className="r"><Money c={a.bookedClose} dim0 /></td>
                <td className="r font-semibold"><Money c={a.proposedAdj} sign dim0 /></td>
                <td className="r font-semibold"><Money c={a.proposedClose} dim0 /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="px-5 py-3 text-[13px] text-ink-2 border-t border-line">Debit positive. After {r.month.nextLabel} invoicing through cutoff, unbilled usage (1150) would stand at <Money c={c.nextMonth1150.residualCents} />{c.nextMonth1150.residualCents !== 0 ? ' — cleared when the proposed billing document posts.' : '.'}</div>
      </Card>
      )}
    </div>
  );
}
