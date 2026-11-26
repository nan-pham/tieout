import type { Ctx } from '../../App';
import { ACCT_NAME } from '../../engine/review';
import { fmtDate, fmtInt, fmtRate, fmtUSD } from '../../engine/util';
import { Card, Link, Money, PageHead, Pill, Source, classLabel, classTone, kindTone } from '../kit';

export default function CustomerDetail({ ctx, nsId }: { ctx: Ctx; nsId: string }) {
  const { r } = ctx;
  const c = r.customers.find((x) => x.nsId === nsId);
  if (!c) return <div>Customer not found. <Link to="/billing">Back</Link></div>;
  const M = r.month.label;
  const u = c.usage, p = c.platform, rv = c.revenue;
  const fs = r.findings.filter((f) => f.customer?.nsId === nsId);
  const o = c.order;
  return (
    <div>
      <div className="text-[13px] mb-2"><Link to="/billing">← Expected vs billed</Link></div>
      <PageHead title={c.name} sub={<span className="num text-[12.5px]">Salesforce {c.sfId} · Stripe {c.stripeId} · NetSuite {c.nsId} · {c.contractId}</span>} />

      {fs.length > 0 && (
        <div className="mb-5 space-y-2">
          {fs.map((f) => (
            <a key={f.id} href={`#/findings/${f.id}`} className="flex items-center gap-3 bg-surface border border-line rounded-card px-4 py-2.5 hover:bg-surface-3">
              <span className="num text-ink-3 text-[12px]">{f.id}</span>
              <Pill t={classTone[f.classification]}>{classLabel[f.classification]}</Pill>
              <span className="flex-1 font-medium">{f.title}</span>
              <Pill t={kindTone[f.kind]}>{f.kind}</Pill>
            </a>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-5">
        <Card title="Contract terms" sub="Extracted from the executed documents. Each value cites the line it came from.">
          <table className="tbl text-[13px] mb-3">
            <tbody>
              <tr><td className="text-ink-2">Service term</td><td>{fmtDate(o.serviceStart.value)} – {fmtDate(o.serviceEndInclusive.value)} <span className="text-ink-3">(ends 00:00 {fmtDate(o.serviceEndExclusive.value)})</span></td></tr>
              <tr><td className="text-ink-2">Platform</td><td><Money c={o.platformFeeCents.value} /> / {o.platformFeeUnit} · {o.billingFrequency.value} in advance from {fmtDate(o.firstPlatformInvoice.value)} <span className="text-ink-3">(annual {fmtUSD(o.annualPlatformCents)})</span></td></tr>
              <tr><td className="text-ink-2">Usage</td><td>{fmtInt(o.includedRuns.value)} runs / calendar month · {fmtRate(o.overageRateMicros.value)} per excess run</td></tr>
              <tr><td className="text-ink-2">Payment</td><td>{o.paymentTerms.value}</td></tr>
            </tbody>
          </table>
          <details className="text-[12.5px]"><summary className="cursor-pointer text-accent">Source lines ({o.documentId.value})</summary>
            <Source s={o.serviceStart.source} label="Service term" /><Source s={o.platformFeeCents.source} label="Platform fee" /><Source s={o.firstPlatformInvoice.source} label="Invoicing" /><Source s={o.overageRateMicros.source} label="Overage rate" /><Source s={o.includedRuns.source} label="Allowance" />
          </details>
          {c.amendments.map((a) => (
            <div key={a.doc.documentId.value} className="mt-4 pt-4 border-t border-line">
              <div className="flex items-center gap-2 mb-2"><span className="font-semibold">{a.doc.documentId.value}</span><span className="text-ink-3">effective {fmtDate(a.doc.effectiveFrom.value)}</span>{a.loadedToBilling ? <Pill t="green">loaded to billing</Pill> : <Pill t="red">not loaded to billing</Pill>}</div>
              <table className="tbl text-[12.5px]"><thead><tr><th>Term</th><th>Previous</th><th>Amended</th></tr></thead>
                <tbody>{a.doc.changes.map((ch) => <tr key={ch.term}><td>{ch.term}</td><td>{ch.previous}</td><td className="font-medium">{ch.amended}</td></tr>)}</tbody></table>
              <details className="text-[12.5px] mt-2"><summary className="cursor-pointer text-accent">Amendment clauses</summary>{a.doc.clauses.map((cl, i) => <Source key={i} s={{ ...cl.source, text: cl.value }} />)}</details>
            </div>
          ))}
        </Card>

        <Card title={`Usage — ${M}`} sub="Verified product accounts aggregated before one calendar-month allowance">
          {c.productAccounts.length === 0 && <p className="text-blue text-[13px] mb-3">No verified product account. Any unverified workspace is held separately — see the unverified-usage finding.</p>}
          <table className="tbl text-[13px]">
            <tbody>
              {u.byAccount.map((a) => <tr key={a.productAccountId}><td className="text-ink-2">{a.label} <span className="num text-[11px] text-ink-3">{a.productAccountId}</span></td><td className="r num">{fmtInt(a.units)} runs · {a.records} days</td></tr>)}
              <tr className="font-medium"><td>Validated runs</td><td className="r num">{fmtInt(u.units)}</td></tr>
              {u.allowance.segments.map((s, i) => <tr key={i}><td className="text-ink-2">Allowance {fmtInt(s.allowance)} × {s.days} days ({fmtDate(s.from)}–{fmtDate(s.toExcl)} excl.)</td><td className="r num">{fmtInt(s.allowance * s.days)}</td></tr>)}
              <tr><td className="text-ink-2">÷ {u.allowance.daysInMonth} days, rounded once half up <div className="text-ink-3 text-[11.5px]">{u.allowance.note}</div></td><td className="r num font-medium">{fmtInt(u.allowance.value)}</td></tr>
              <tr><td>Billable overage</td><td className="r num">{fmtInt(u.billableUnits)}</td></tr>
              <tr><td>× {fmtRate(u.rateMicros)} contract rate</td><td className="r"><Money c={u.expectedCents} /></td></tr>
              {u.approved.map((a) => <tr key={a.approval_id}><td className="text-ink-2">− approved concession {a.approval_reference}</td><td className="r"><Money c={-u.approvedCents} /></td></tr>)}
              <tr className="font-semibold"><td>Should have billed</td><td className="r"><Money c={u.expectedNetCents} /></td></tr>
              {u.invoiceLines.map((l) => <tr key={l.lineId}><td className="text-ink-2">Billed {l.number} · {fmtInt(l.quantity)} × {fmtRate(l.unitMicros)} <span className="text-ink-3">({l.status})</span></td><td className="r"><Money c={l.amountCents} /></td></tr>)}
              {!u.invoiceLines.length && <tr><td className="text-ink-2">Billed — no usage invoice issued</td><td className="r"><Money c={0} /></td></tr>}
              {u.credits.map((x) => <tr key={x.id}><td className="text-ink-2">Credit {x.number} <Pill t={x.counted ? 'green' : 'gray'}>{x.status}</Pill></td><td className="r">{x.counted ? <Money c={-x.amountCents} /> : <span className="text-ink-3 num">no effect</span>}</td></tr>)}
              <tr className="font-semibold"><td>Billing difference (+ under)</td><td className="r"><Money c={u.billingDiffCents} sign /></td></tr>
              <tr><td className="text-ink-2">{M} usage accrual booked (4010)</td><td className="r"><Money c={u.accrualCents} /></td></tr>
              <tr className="font-semibold"><td>Usage revenue adjustment</td><td className="r"><Money c={u.accrualDiffCents} sign /></td></tr>
            </tbody>
          </table>
          {u.lateRecords.length > 0 && <div className="mt-3 text-[12.5px] text-amber">Late records: {u.lateRecords.map((x) => `${x.record_id} (${x.service_date}, ${x.units} runs, ingested ${x.ingested_at})`).join('; ')}</div>}
          {u.duplicateRecordsExcluded > 0 && <div className="mt-2 text-[12.5px] text-ink-2">{u.duplicateRecordsExcluded} duplicate export row excluded before counting.</div>}
        </Card>

        <Card title="Platform billing" sub={`Invoices whose billing period covers ${M}, plus later invoices issued by cutoff (follow-ups)`}>
          <table className="tbl text-[13px]">
            <thead><tr><th>Billing period</th><th className="r">Should bill</th><th className="r">Billed</th><th className="r">Δ</th></tr></thead>
            <tbody>
              {p.comparisons.map((x) => (
                <tr key={x.expected.periodStart} className={x.expected.laterService ? 'text-ink-3' : ''}>
                  <td>{fmtDate(x.expected.periodStart)} → {fmtDate(x.expected.periodEnd)}<div className="text-[11.5px] text-ink-3">{x.expected.basis}{x.actual ? ` · ${x.actual.number} (${x.actual.status})` : ' · not issued'}{x.expected.laterService ? ' · later service — follow-up only' : ''}</div></td>
                  <td className="r"><Money c={x.expected.cents} /></td><td className="r"><Money c={x.actual?.cents ?? 0} /></td><td className="r font-semibold"><Money c={x.diffCents} sign dim0 /></td>
                </tr>
              ))}
              {p.additionalCharges.map((x) => <tr key={x.label}><td>{x.label}<div className="text-[11.5px] text-ink-3">Additional {M}-service charge required by the amendment</div></td><td className="r"><Money c={x.cents} /></td><td className="r"><Money c={x.billedCents} /></td><td className="r font-semibold"><Money c={x.cents - x.billedCents} sign dim0 /></td></tr>)}
              {p.notYetDue.map((x) => <tr key={x.issueDate} className="text-ink-3"><td>{fmtDate(x.periodStart)} → {fmtDate(x.periodEnd)}<div className="text-[11.5px]">Issues {fmtDate(x.issueDate)}, after cutoff — not expected yet</div></td><td className="r"><Money c={x.cents} /></td><td className="r">—</td><td></td></tr>)}
            </tbody>
          </table>
          <p className="text-[12px] text-ink-3 mt-2">Reference only: day-based share of the covering invoices attributable to {M} = {fmtUSD(p.octoberDaysShareCents)}. Not used for the comparison and not equal to revenue.</p>
        </Card>

        <Card title={`Platform revenue — ${M}`} sub="Actual service days / 365, base schedule preserved, increments separate">
          <table className="tbl text-[13px]">
            <tbody>
              {rv.components.map((x) => <tr key={x.label}><td>{x.label}<div className="text-[11.5px] text-ink-3 num">{x.formula} · {fmtDate(x.from)}–{fmtDate(x.toExcl)} excl.</div></td><td className="r"><Money c={x.cents} /></td></tr>)}
              <tr className="font-semibold"><td>Should be recognized</td><td className="r"><Money c={rv.expectedCents} /></td></tr>
              <tr><td className="text-ink-2">Booked (4000){rv.plan && <div className="text-[11.5px] text-ink-3 num">{rv.plan.planId} · {rv.plan.journal} · plan updated {rv.plan.updatedAt.slice(0, 10)}</div>}</td><td className="r"><Money c={rv.bookedCents} /></td></tr>
              <tr className="font-semibold"><td>Adjustment</td><td className="r"><Money c={rv.adjCents} sign dim0 /></td></tr>
              <tr><td className="text-ink-2">Contract asset: required − already reclassified</td><td className="r"><Money c={c.contractAsset.required1160} /> − <Money c={c.contractAsset.booked1160} /> = <Money c={c.contractAsset.reclassCents} sign dim0 /></td></tr>
            </tbody>
          </table>
          {rv.planNeedsUpdate && <p className="mt-2 text-[12.5px] text-amber">Plan update needed: {rv.planNeedsUpdate.reason}.</p>}
        </Card>
      </div>

      <Card className="mt-5" title="Balance roll-forward" sub={`Opening (Sep 30) + ${M} postings = booked close; + proposed ${M} entries = proposed close. This is where billing and revenue meet.`} pad={false}>
        <table className="tbl text-[13px]">
          <thead><tr><th>Account</th><th className="r">Opening</th><th>{M} activity</th><th className="r">Booked close</th><th className="r">Proposed</th><th className="r">Proposed close</th></tr></thead>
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
        <div className="px-5 py-3 text-[12.5px] text-ink-2 border-t border-line">Debit positive. After {r.month.nextGlPeriod} invoicing through cutoff, unbilled usage (1150) would stand at <Money c={c.nextMonth1150.residualCents} />{c.nextMonth1150.residualCents !== 0 ? ' — cleared when the proposed billing document posts.' : '.'}</div>
      </Card>

      {c.messages.length > 0 && (
        <Card className="mt-5" title="Messages mentioning this customer" sub="billing_followups.pdf">
          {c.messages.map((m) => <div key={m.id} className="py-2 border-b border-line last:border-0 text-[13px]"><div className="font-medium">{m.id} · {m.subject} <span className="text-ink-3 font-normal">— {m.when} · {m.from}</span></div><div className="text-ink-2 mt-1">{m.body}</div></div>)}
        </Card>
      )}
    </div>
  );
}
