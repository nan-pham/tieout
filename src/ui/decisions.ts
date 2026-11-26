// Reviewer decisions (Controller approval of findings, confirmation of extracted contract terms).
// Stored per review month in this browser; exported with the workpaper.
import { useCallback, useEffect, useState } from 'react';

export interface Decision { status: 'approved' | 'rejected' | 'confirmed' | 'flagged'; by: string; at: string; note?: string }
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
  return { decisions: d, setDecision: set };
}

export function reviewerName(): string {
  try { return localStorage.getItem('billing-review:reviewer') || 'Priya Shah (Controller)'; } catch { return 'Priya Shah (Controller)'; }
}
export function setReviewerName(n: string) { try { localStorage.setItem('billing-review:reviewer', n); } catch { /* ignore */ } }
