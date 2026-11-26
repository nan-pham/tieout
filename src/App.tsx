import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CalendarClock, ClipboardCheck, FileSearch, FolderOpen, LayoutDashboard, Receipt, ScrollText, ShieldCheck } from 'lucide-react';
import { compareToIndependent, runReview, type Comparison, type IndependentExpected, type ReviewResult } from './engine';
import type { ReviewConfig } from './engine/types';
import { buildPackage, sampleFiles, type RawFile } from './ui/loadFiles';
import { useDecisions } from './ui/decisions';
import { cx } from './ui/kit';
import Overview from './ui/views/Overview';
import Controls from './ui/views/Controls';
import Reconciliation from './ui/views/Reconciliation';
import CustomerDetail from './ui/views/CustomerDetail';
import Findings from './ui/views/Findings';
import Close from './ui/views/Close';
import NextMonth from './ui/views/NextMonth';
import Contracts from './ui/views/Contracts';
import Load from './ui/views/Load';

export interface Ctx {
  r: ReviewResult;
  independent: Comparison | null;
  decisions: ReturnType<typeof useDecisions>['decisions'];
  setDecision: ReturnType<typeof useDecisions>['setDecision'];
  sourceLabel: string;
}

const NAV = [
  { to: '/overview', label: 'Overview', icon: LayoutDashboard },
  { to: '/controls', label: 'Data & controls', icon: ShieldCheck },
  { to: '/billing', label: 'Expected vs billed', icon: Receipt, q: 'Q1' },
  { to: '/findings', label: 'Findings', icon: FileSearch, q: 'Q2' },
  { to: '/close', label: 'October close', icon: BookOpen, q: 'Q2' },
  { to: '/next', label: 'Next month', icon: CalendarClock, q: 'Q3' },
  { to: '/contracts', label: 'Contract terms', icon: ScrollText },
  { to: '/load', label: 'Run a review', icon: FolderOpen },
];

function useHash() {
  const [h, setH] = useState(() => window.location.hash.slice(1) || '/overview');
  useEffect(() => {
    const f = () => { setH(window.location.hash.slice(1) || '/overview'); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return h;
}

export default function App() {
  const hash = useHash();
  const [r, setR] = useState<ReviewResult | null>(null);
  const [busy, setBusy] = useState<string | null>('Loading the October 2026 package…');
  const [error, setError] = useState<string | null>(null);
  const [independent, setIndependent] = useState<Comparison | null>(null);
  const [sourceLabel, setSourceLabel] = useState('Supplied October 2026 package');
  const { decisions, setDecision } = useDecisions(r?.month.ym ?? 'none');

  const run = useCallback(async (files: RawFile[], label: string, config?: ReviewConfig) => {
    setBusy('Reading files…'); setError(null);
    try {
      const t0 = performance.now();
      const { pkg, needsConfig } = await buildPackage(files, config, (s) => setBusy(s));
      if (needsConfig || !pkg) { setBusy(null); return { needsConfig: true as const }; }
      setBusy('Running the review…');
      const res = runReview(pkg);
      (res as ReviewResult & { runMs?: number }).runMs = Math.round(performance.now() - t0);
      let cmp: Comparison | null = null;
      try {
        const exp = (await (await fetch(`${import.meta.env.BASE_URL}verify/expected.json`)).json()) as IndependentExpected;
        if (exp.period === res.month.ym) { cmp = compareToIndependent(res, exp); if (cmp.mismatches.length && !label.startsWith('Supplied')) cmp = null; }
      } catch { /* independent results only exist for the supplied package */ }
      setIndependent(cmp); setR(res); setSourceLabel(label); setBusy(null);
      return { needsConfig: false as const };
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e)); setBusy(null);
      return { needsConfig: false as const };
    }
  }, []);

  useEffect(() => { sampleFiles().then((f) => run(f, 'Supplied October 2026 package')); }, [run]);

  const ctx = useMemo<Ctx | null>(() => (r ? { r, independent, decisions, setDecision, sourceLabel } : null), [r, independent, decisions, setDecision, sourceLabel]);
  const [path, arg] = (() => { const p = hash.split('/').filter(Boolean); return [`/${p[0] ?? 'overview'}`, p[1] ? decodeURIComponent(p[1]) : undefined]; })();

  let view: React.ReactNode = null;
  if (!ctx && path !== '/load' && !error) view = (
    <div className="max-w-xl mt-16 mx-auto bg-surface border border-line rounded-card p-8 text-center shadow-sh1">
      <div className="w-8 h-8 mx-auto border-[3px] border-accent-line border-t-accent rounded-full animate-spin" />
      <div className="font-semibold mt-4">Running the October 2026 review</div>
      <div className="text-ink-2 mt-1 text-[13px]">{busy ?? 'Starting…'}</div>
      <div className="text-ink-3 mt-3 text-[12px]">Reading 12 extracts and 32 contracts, validating usage, recalculating billing and revenue — all in your browser.</div>
    </div>);
  else if (path === '/load' || !ctx) view = <Load onRun={run} busy={busy} error={error} hasResult={!!ctx} />;
  else if (path === '/controls') view = <Controls ctx={ctx} />;
  else if (path === '/billing') view = <Reconciliation ctx={ctx} />;
  else if (path === '/customer' && arg) view = <CustomerDetail ctx={ctx} nsId={arg} />;
  else if (path === '/findings') view = <Findings ctx={ctx} id={arg} />;
  else if (path === '/close') view = <Close ctx={ctx} />;
  else if (path === '/next') view = <NextMonth ctx={ctx} />;
  else if (path === '/contracts') view = <Contracts ctx={ctx} />;
  else view = <Overview ctx={ctx} />;

  const openCount = ctx ? ctx.r.findings.filter((f) => f.classification !== 'valid').length : 0;
  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 w-[212px] bg-surface border-r border-line flex flex-col">
        <div className="px-5 py-4 border-b border-line">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[7px] bg-accent text-white grid place-items-center"><ClipboardCheck size={17} /></div>
            <div>
              <div className="font-semibold leading-tight">Billing Review</div>
              <div className="text-ink-3 text-[12px]">RelayCloud · contract → usage → billing → GL</div>
            </div>
          </div>
        </div>
        <nav className="p-2 flex-1">
          {NAV.map((n) => {
            const active = path === n.to || (n.to === '/billing' && path === '/customer');
            return (
              <a key={n.to} href={`#${n.to}`} className={cx('flex items-center gap-2.5 px-3 py-2 rounded-ctl text-[13.5px] mb-0.5', active ? 'bg-accent-wash text-accent-ink font-semibold' : 'text-ink-2 hover:bg-surface-3')}>
                <n.icon size={16} />
                <span className="flex-1">{n.label}</span>
                {n.to === '/findings' && ctx && <span className="num text-[11px] bg-red-wash text-red rounded-chip px-1.5">{openCount}</span>}
                {n.q && n.to !== '/findings' && <span className="text-[10.5px] text-ink-3 font-semibold">{n.q}</span>}
              </a>
            );
          })}
        </nav>
        {ctx && (
          <div className="p-4 border-t border-line text-[12px] text-ink-3 space-y-1">
            <div><span className="font-semibold text-ink-2">{ctx.r.month.longLabel}</span> review</div>
            <div>Cutoff {ctx.r.config.closeCutoff.replace('T', ' ').slice(0, 16)} MT</div>
            <div className="truncate" title={ctx.sourceLabel}>{ctx.sourceLabel}</div>
          </div>
        )}
      </aside>
      <main className="ml-[212px] px-7 py-6 max-w-[1400px]">
        {busy && ctx && path !== '/load' && <div className="mb-4 text-ink-2">{busy}</div>}
        {view}
      </main>
    </div>
  );
}
