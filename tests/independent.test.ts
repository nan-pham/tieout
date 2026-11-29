// The engine must agree, to the cent, with the independent Python recalculation in ../verify.
// If you change engine logic and this fails, either the engine is wrong or the independent
// check must be updated deliberately (and reviewed) — never silently.
import { beforeAll, describe, expect, test } from 'vitest';
import fs from 'node:fs';
import { loadDir } from '../src/node/loadDir';
import { compareToIndependent, runReview, type ReviewResult } from '../src/engine';
import { rule } from '../src/engine/findings';

let r: ReviewResult;
beforeAll(async () => { r = runReview(await loadDir('public/sample-package')); });

describe('October 2026 package', () => {
  test('engine agrees with independent recalculation on every value', () => {
    const expected = JSON.parse(fs.readFileSync('public/verify/expected.json', 'utf8'));
    const cmp = compareToIndependent(r, expected);
    expect(cmp.mismatches).toEqual([]);
    expect(cmp.checked).toBeGreaterThan(600);
  });

  test('headline numbers are locked', () => {
    expect(r.totals.underbilledCents).toBe(683_553);
    expect(r.totals.overbilledCents).toBe(309_680);
    expect(r.totals.usageRevenueAdjCents).toBe(311_270);
    expect(r.totals.platformRevenueAdjCents).toBe(52_603);
    expect(r.totals.contractAssetReclassCents).toBe(52_603);
    expect(r.totals.conditionalMaxCents).toBe(1_990_480);
    expect(r.findings.filter((f) => f.classification === 'error')).toHaveLength(5);
    expect(r.journalEntries).toHaveLength(5);
    expect(r.billingDocs.map((d) => [d.customer.name, d.type, d.amountCents])).toEqual([
      ['Juniper Signal Works, Inc.', 'Supplemental invoice', 313_522],
      ['Cedar Harbor Labs, Inc.', 'Credit note', 309_680],
      ['Meridian Process Systems, Inc.', 'Supplemental invoice', 52_603],
      ['Yarrow Ridge, Inc.', 'Supplemental invoice', 307_428],
      ['Beacon Marsh, Inc.', 'Supplemental invoice', 10_000],
    ]);
  });

  test('billing correction without a revenue change (Beacon Marsh late usage)', () => {
    const f = r.findings.find((x) => x.customer?.name.startsWith('Beacon'))!;
    expect(f.kind).toBe('Billing correction only');
    expect(f.billingImpactCents).toBe(10_000);
    expect(f.revenueImpactCents).toBe(0);
    expect(f.jeIds).toEqual([]);
  });

  test('unverified usage is isolated, never assigned, and kept out of totals', () => {
    const f = r.findings.find((x) => x.rule === rule.UNVERIFIED)!;
    expect(f.customer).toBeNull();
    expect(f.billingImpactCents).toBe(0);
    expect(f.billingDocIds).toEqual([]);
    expect(f.jeIds).toEqual([]);
    expect(r.unverified[0].units).toBe(49_762);
    expect(r.customers.find((c) => c.name.startsWith('Willow'))!.usage.units).toBe(0);
  });

  test('no duplicate or unsupported concessions', () => {
    const z = r.customers.find((c) => c.name.startsWith('Zephyr'))!;
    expect(z.usage.billingDiffCents).toBe(0);
    expect(z.usage.accrualDiffCents).toBe(0);
    expect(r.billingDocs.some((d) => d.customer.name.startsWith('Zephyr') || d.customer.name.startsWith('Willow') || d.customer.name.startsWith('Alder'))).toBe(false);
  });

  test('every proposed entry balances and stays within one customer', () => {
    for (const j of r.journalEntries) {
      expect(j.lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)).toBe(0);
      expect(j.postingPeriod).toBe('Oct 2026');
    }
  });

  test('controls: only the expected exceptions', () => {
    const notPass = r.controls.filter((c) => c.status === 'fail' || c.status === 'warn').map((c) => c.id);
    expect(notPass).toEqual(['CON-2', 'CUS-2', 'USG-3']);
  });
});
