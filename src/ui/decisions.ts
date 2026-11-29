// Reviewer decisions (Controller approval of findings, confirmation of extracted contract terms).
// Stored per review month in this browser; exported with the workpaper.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Finding } from '../engine/findings';

export interface Decision { status: 'approved' | 'rejected' | 'confirmed' | 'flagged' | 'done'; by: string; at: string; note?: string }
export type Decisions = Record<string, Decision>;

const key = (month: string) => `billing-review:${month}:decisions`;

export function useDecisions(month: string) {
  const [d, setD] = useState<Decisions>({});
  useEffect(() => {
    try { setD(JSON.parse(localStorage.getItem(key(month)) || '{}')); } catch { setD({}); }
  }, [month]);
  const set = useCallback((id: string, v: Decision | null) => {
    setD((prev) => {
      const next = { ...prev };
      if (v) next[id] = v; else delete next[id];
      try { localStorage.setItem(key(month), JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }, [month]);
  /** Remove every sign-off saved for this month (approvals, task check-offs, term confirmations, export flag). */
  const clear = useCallback(() => { setD({}); try { localStorage.removeItem(key(month)); } catch { /* private mode */ } }, [month]);
  return { decisions: d, setDecision: set, clear };
}

/** Storage-only clear for a month that is not on screen (the hook re-reads it when that month loads). */
export function clearStoredDecisions(month: string) { try { localStorage.removeItem(key(month)); } catch { /* private mode */ } }

/**
 * Display IDs (F-01, F-02…) are renumbered on every run, so approvals are stored under a stable fingerprint
 * of the finding instead: rule, customer, service period and amounts. A rerun keeps an approval only for the
 * same correction at the same amount; if the amount changes, the finding needs approval again.
 */
export function findingKey(f: Pick<Finding, 'rule' | 'customer' | 'servicePeriod' | 'billingImpactCents' | 'revenueImpactCents'>): string {
  return `finding:${f.rule}|${f.customer?.nsId ?? 'none'}|${f.servicePeriod}|${f.billingImpactCents}|${f.revenueImpactCents}`;
}

/** Presents stored decisions under this run's display IDs, and writes them back under stable keys. */
export function useFindingDecisions(month: string, findings: Finding[]) {
  const { decisions: stored, setDecision: store, clear } = useDecisions(month);
  const keys = useMemo(() => new Map(findings.map((f) => [f.id, findingKey(f)])), [findings]);
  const toKey = useCallback((id: string) => {
    const k = keys.get(id);
    if (k) return k;
    const m = /^task:(F-\d+):(\d+)$/.exec(id);
    return m && keys.has(m[1]) ? `task:${keys.get(m[1])}:${m[2]}` : id;
  }, [keys]);
  const decisions = useMemo(() => {
    const out: Decisions = {};
    for (const [k, v] of Object.entries(stored)) if (!/^(task:)?(F-\d+|finding:)/.test(k)) out[k] = v; // terms, exports
    for (const f of findings) {
      const k = keys.get(f.id)!;
      if (stored[k]) out[f.id] = stored[k];
      f.actions.forEach((_, i) => { const t = stored[`task:${k}:${i}`]; if (t) out[`task:${f.id}:${i}`] = t; });
    }
    return out;
  }, [stored, findings, keys]);
  const setDecision = useCallback((id: string, v: Decision | null) => store(toKey(id), v), [store, toKey]);
  return { decisions, setDecision, clear };
}

export function reviewerName(): string {
  try { return localStorage.getItem('billing-review:reviewer') || 'Priya Shah (Controller)'; } catch { return 'Priya Shah (Controller)'; }
}
export function setReviewerName(n: string) { try { localStorage.setItem('billing-review:reviewer', n); } catch { /* ignore */ } }
