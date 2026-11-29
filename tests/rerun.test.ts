// Rerun robustness and judgment guards: the review must work on another month's files and must not
// infer ownership of unverified usage by elimination.
import { describe, expect, test } from 'vitest';
import { loadDir } from '../src/node/loadDir';
import { runReview } from '../src/engine';
import { rule } from '../src/engine/findings';

const PKG = 'public/sample-package';

describe('rerun on a month where a customer starts mid-month (September 2026)', () => {
  test('a first partial-month usage invoice is matched, not reported as missing', async () => {
    const pkg = await loadDir(PKG);
    const r = runReview({ ...pkg, config: { ...pkg.config, reviewMonth: '2026-09' } });
    const crescent = r.customers.find((c) => c.name.startsWith('Crescent'))!;
    expect(crescent.usage.allowance.value).toBe(21_333); // 40,000 × 16 / 30, rounded once
    expect(crescent.usage.invoiceLines.map((l) => l.number)).toEqual(['RC-261001-260381-U']); // period starts Sep 15
    expect(crescent.usage.billedCents).toBe(12_800);
    expect(crescent.usage.billingDiffCents).toBe(0);
    expect(r.findings.some((f) => f.rule === rule.USAGE_MISSING && f.customer?.nsId === crescent.nsId)).toBe(false);
  });
});

describe('product-account mapping windows apply per service date', () => {
  test('usage after a mapping ends is not attributed and is surfaced', async () => {
    const pkg = await loadDir(PKG);
    const base = runReview(pkg);
    const silverBase = base.customers.find((c) => c.name.startsWith('Silver'))!;
    const west = 'pa_f870ed4e1b3515';
    const csv = pkg.csv['product_account_mapping.csv'].split('\n').map((line) =>
      line.startsWith(`${west},`) ? line.replace(',2026-09-01,,', ',2026-09-01,2026-10-16,') : line).join('\n');
    const r = runReview({ ...pkg, csv: { ...pkg.csv, 'product_account_mapping.csv': csv } });
    const silver = r.customers.find((c) => c.name.startsWith('Silver'))!;
    const westLate = r.usageValidation.outsideMappingWindow.filter((x) => x.product_account_id === west);
    expect(westLate).toHaveLength(16); // Oct 16–31
    const lateUnits = westLate.reduce((s, x) => s + Number(x.units), 0);
    expect(silver.usage.units).toBe(silverBase.usage.units - lateUnits);
    expect(r.controls.find((c) => c.id === 'CUS-2')!.items!.some((i) => i.includes('outside every mapping window'))).toBe(true);
  });
});

describe('unverified usage is never assigned by elimination (MSG-2026-131)', () => {
  test('the unverified-workspace finding names no customer', async () => {
    const r = runReview(await loadDir(PKG));
    const f = r.findings.find((x) => x.rule === rule.UNVERIFIED)!;
    const text = [f.title, f.summary, f.rootCause, f.booksNote, f.conditional?.note ?? '', ...f.actions.map((a) => a.action), ...f.calc.map((c) => c.label)].join(' ');
    for (const c of r.customers) expect(text).not.toContain(c.name.replace(/, Inc\.$/, ''));
    expect(f.customer).toBeNull();
    expect(f.conditional).toEqual(expect.objectContaining({ minCents: 0, maxCents: 1_990_480 }));
  });

  test('a customer with no verified product account is "not determinable", not zero, and not linked to the workspace', async () => {
    const r = runReview(await loadDir(PKG));
    const willow = r.customers.find((c) => c.name.startsWith('Willow'))!;
    expect(willow.usage.determinable).toBe(false);
    const f = r.findings.find((x) => x.rule === rule.NO_PRODUCT_ACCOUNT)!;
    expect(f.customer?.nsId).toBe(willow.nsId);
    expect(f.classification).toBe('needs_info');
    expect(f.billingDocIds).toEqual([]);
    expect(f.jeIds).toEqual([]);
    expect([f.summary, f.booksNote, ...f.actions.map((a) => a.action)].join(' ')).not.toContain('pa_676b6b455e0887');
    expect(r.findings.filter((x) => x.rule === rule.NO_PRODUCT_ACCOUNT)).toHaveLength(1);
  });
});

describe('follow-ups and notes', () => {
  test('a skipped usage invoice gets a next-run check', async () => {
    const r = runReview(await loadDir(PKG));
    const yarrow = r.findings.find((x) => x.rule === rule.USAGE_MISSING)!;
    expect(yarrow.followUpIds).toHaveLength(1);
    expect(r.nextRun.some((n) => n.customer.startsWith('Yarrow') && n.status === 'Configuration fix — verify in next run')).toBe(true);
  });

  test('underbilling revenue entries state they depend on the supplemental invoice being approved', async () => {
    const r = runReview(await loadDir(PKG));
    for (const f of r.findings.filter((x) => x.classification === 'error' && x.revenueImpactCents > 0)) {
      expect(f.booksNote).toMatch(/price concession/);
    }
  });
});

describe('totals always agree with the proposed entries', () => {
  test('without an approvals register the credit is held and kept out of revenue totals', async () => {
    const pkg = await loadDir(PKG);
    const csv = { ...pkg.csv }; delete csv['review_inputs/approvals.csv'];
    const r = runReview({ ...pkg, csv });
    const held = r.findings.find((f) => f.rule === rule.CREDIT_UNAPPROVED)!;
    expect(held.customer?.name).toMatch(/^Zephyr/);
    expect(r.journalEntries.some((j) => j.customer.nsId === held.customer!.nsId)).toBe(false);
    const net = (acct: string) => r.journalEntries.flatMap((j) => j.lines).filter((l) => l.account === acct).reduce((s, l) => s + l.creditCents - l.debitCents, 0);
    expect(r.totals.usageRevenueAdjCents).toBe(net('4010'));
    expect(r.totals.platformRevenueAdjCents).toBe(net('4000'));
    expect(r.totals.usageRevenueAdjCents).toBe(311_270);
  });
});

describe('independent check works for any month', () => {
  test('engine and the Python recalculation agree on September 2026, value by value', async () => {
    // fixture: python3 verify/independent_check.py public/sample-package --month 2026-09 --cutoff 2026-11-11T18:00:00-07:00
    const { compareToIndependent } = await import('../src/engine');
    const fs = await import('node:fs');
    const pkg = await loadDir(PKG);
    const r = runReview({ ...pkg, config: { ...pkg.config, reviewMonth: '2026-09' } });
    const cmp = compareToIndependent(r, JSON.parse(fs.readFileSync('tests/fixtures/expected-2026-09.json', 'utf8')));
    expect(cmp.mismatches).toEqual([]);
    expect(cmp.checked).toBeGreaterThan(700);
  });
});

describe('amended terms the review cannot apply are flagged (CON-3)', () => {
  const amendment = 'contracts/AM-OF-2026-157.pdf';
  const editLines = (pkg: Awaited<ReturnType<typeof loadDir>>, f: (lines: string[]) => string[]) =>
    ({ ...pkg, pdf: { ...pkg.pdf, [amendment]: { pages: pkg.pdf[amendment].pages.map((p, i) => (i === 0 ? f(p) : p)) } } });

  test('passes on the supplied package', async () => {
    const r = runReview(await loadDir(PKG));
    expect(r.controls.find((c) => c.id === 'CON-3')!.status).toBe('pass');
  });

  test('an unrecognised changed term fails the control and names it', async () => {
    const pkg = await loadDir(PKG);
    const r = runReview(editLines(pkg, (lines) => {
      const at = lines.findIndex((l) => /^\s*Overage rate\s{3,}/.test(l));
      return [...lines.slice(0, at), '  Billing anchor day          1st of each month          15th of each month', ...lines.slice(at)];
    }));
    const c = r.controls.find((x) => x.id === 'CON-3')!;
    expect(c.status).toBe('fail');
    expect(c.items!.join(' ')).toContain('Billing anchor day');
  });

  test('a mid-month overage-rate change fails the control', async () => {
    const pkg = await loadDir(PKG);
    const r = runReview(editLines(pkg, (lines) => lines.map((l) => (/^\s*Overage rate\s{3,}/.test(l) ? '  Overage rate          $0.40 / run          $0.45 / run' : l))));
    const c = r.controls.find((x) => x.id === 'CON-3')!;
    expect(c.status).toBe('fail');
    expect(c.items!.join(' ')).toMatch(/overage rate mid-month/);
  });
});
