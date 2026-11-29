import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CalendarClock, CalendarDays, CheckCheck, FileSearch, FolderOpen, LayoutDashboard, Receipt, ScrollText, ShieldCheck } from 'lucide-react';
import { compareToIndependent, runReview, type Comparison, type IndependentExpected, type ReviewResult } from './engine';
import type { ReviewConfig } from './engine/types';
import { fmtDate, fmtDateTime } from './engine/util';
import { buildPackage, sampleFiles, type RawFile } from './ui/loadFiles';
import { clearStoredDecisions, useDecisions, useFindingDecisions } from './ui/decisions';
import { FileUrls, ToastProvider, cx } from './ui/kit';
import Overview from './ui/views/Overview';
import Controls from './ui/views/Controls';
import Reconciliation from './ui/views/Reconciliation';
import Findings from './ui/views/Findings';
import Close from './ui/views/Close';
import NextMonth from './ui/views/NextMonth';
import Contracts from './ui/views/Contracts';
import Load from './ui/views/Load';
import Report from './ui/views/Report';

const NO_FINDINGS: ReviewResult['findings'] = [];

export interface Ctx {
  r: ReviewResult;
  independent: Comparison | null;
  decisions: ReturnType<typeof useDecisions>['decisions'];
  setDecision: ReturnType<typeof useDecisions>['setDecision'];
  sourceLabel: string;
  /** Swap individual source files (by package path) and rerun the review. */
  replaceFiles: (swaps: { target: string; file: File }[]) => Promise<void>;
  resetPackage: () => void;
  loadedAt: Date | null;
  replaced: string[];
  runError: string | null;
}

const NAV: { group: string; items: { to: string; label: string; icon: typeof LayoutDashboard }[] }[] = [
  { group: 'Review', items: [
    { to: '/overview', label: 'Overview', icon: LayoutDashboard },
    { to: '/findings', label: 'Findings', icon: FileSearch },
    { to: '/billing', label: 'Customers', icon: Receipt },
  ] },
  { group: 'Close', items: [
    { to: '/close', label: 'Close & Entries', icon: BookOpen },
    { to: '/next', label: 'Next Month', icon: CalendarClock },
  ] },
  { group: 'Setup', items: [
    { to: '/contracts', label: 'Contract Terms', icon: ScrollText },
    { to: '/controls', label: 'Data & Controls', icon: ShieldCheck },
    { to: '/load', label: 'Run a Review', icon: FolderOpen },
  ] },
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
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<RawFile[]>([]);
  const [baseLabel, setBaseLabel] = useState('Supplied October 2026 package');
  const [cfg, setCfg] = useState<ReviewConfig | undefined>(undefined);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [replaced, setReplaced] = useState<string[]>([]);
  const { decisions, setDecision, clear: clearDecisions } = useFindingDecisions(r?.month.ym ?? 'none', r?.findings ?? NO_FINDINGS);

  const run = useCallback(async (files: RawFile[], label: string, config?: ReviewConfig, keepReplaced = false) => {
    setBusy('Reading files…'); setError(null);
    try {
      const t0 = performance.now();
      const { pkg, needsConfig, urls: u } = await buildPackage(files, config, (s) => setBusy(s));
      if (needsConfig || !pkg) { setBusy(null); return { needsConfig: true as const }; }
      setBusy('Running the review…');
      const res = runReview(pkg);
      (res as ReviewResult & { runMs?: number }).runMs = Math.round(performance.now() - t0);
      let cmp: Comparison | null = null;
      try {
        // independent recalculation for this month: verify/expected-<YYYY-MM>.json, else the supplied package's expected.json
        const tryJson = async (f: string) => { try { const x = await fetch(`${import.meta.env.BASE_URL}verify/${f}`); return x.ok ? ((await x.json()) as IndependentExpected) : null; } catch { return null; } };
        const exp = (await tryJson(`expected-${res.month.ym}.json`)) ?? (await tryJson('expected.json'));
        if (exp && exp.period === res.month.ym) { cmp = compareToIndependent(res, exp); if (cmp.mismatches.length && (keepReplaced || !label.startsWith('Supplied'))) cmp = null; }
      } catch { /* independent results only exist for the supplied package */ }
      setIndependent(cmp); setR(res); setSourceLabel(label); setUrls(u); setBusy(null);
      setFiles(files); setCfg(config); setLoadedAt(new Date());
      if (!keepReplaced) { setReplaced([]); setBaseLabel(label); }
      return { needsConfig: false as const };
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e)); setBusy(null);
      return { needsConfig: false as const };
    }
  }, []);

  useEffect(() => { sampleFiles().then((f) => run(f, 'Supplied October 2026 package')); }, [run]);

  const replaceFiles = useCallback(async (swaps: { target: string; file: File }[]) => {
    const parts = files.map((f) => f.path.replace(/^\/+/, '').split('/'));
    const prefix = parts.length && parts.every((p) => p.length > 1 && p[0] === parts[0][0]) ? `${parts[0][0]}/` : '';
    let next = [...files];
    for (const { target, file } of swaps) {
      const rf: RawFile = { path: prefix + target, read: () => file.arrayBuffer() };
      const i = next.findIndex((f) => f.path.replace(/^\/+/, '') === prefix + target);
      if (i >= 0) next[i] = rf; else next = [...next, rf];
    }
    const names = [...new Set([...replaced, ...swaps.map((s) => s.target)])];
    setReplaced(names);
    await run(next, `${baseLabel} · ${names.length} file${names.length === 1 ? '' : 's'} replaced`, cfg, true);
  }, [files, replaced, baseLabel, cfg, run]);
  const resetPackage = useCallback(() => { sampleFiles().then((f) => run(f, 'Supplied October 2026 package')); }, [run]);
  // Reset demo: back to the supplied package with no sign-offs for its month. Data and calculations are untouched.
  const resetDemo = useCallback(async () => {
    let demoMonth: string | null = null;
    try { demoMonth = ((await (await fetch(`${import.meta.env.BASE_URL}sample-package/review_inputs/review_config.json`)).json()) as ReviewConfig).reviewMonth; } catch { /* fall back to the month on screen */ }
    if (!demoMonth || demoMonth === r?.month.ym) clearDecisions(); else clearStoredDecisions(demoMonth);
    await run(await sampleFiles(), 'Supplied October 2026 package');
  }, [r, run, clearDecisions]);


  const ctx = useMemo<Ctx | null>(() => (r ? { r, independent, decisions, setDecision, sourceLabel, replaceFiles, resetPackage, loadedAt, replaced, runError: error } : null), [error, r, independent, decisions, setDecision, sourceLabel, replaceFiles, resetPackage, loadedAt, replaced]);
  const [route, query] = hash.split('?');
  const params = new URLSearchParams(query ?? '');
  const [path, arg] = (() => { const p = route.split('/').filter(Boolean); return [`/${p[0] ?? 'overview'}`, p[1] ? decodeURIComponent(p[1]) : undefined]; })();

  let view: React.ReactNode = null;
  if (!ctx && path !== '/load' && !error) view = (
    <div className="max-w-xl mt-16 mx-auto bg-surface border border-line rounded-card p-8 text-center shadow-sh1">
      <div className="w-8 h-8 mx-auto border-[3px] border-accent-line border-t-accent rounded-full animate-spin" />
      <div className="font-semibold mt-4">Running the October 2026 Review</div>
      <div className="text-ink-2 mt-1 text-[13px]">{busy ?? 'Starting…'}</div>
      <div className="text-ink-3 mt-3 text-[12px]">Reading 12 extracts and 32 contracts, validating usage, recalculating billing and revenue — all in your browser.</div>
    </div>);
  else if (path === '/load' || !ctx) view = <Load onRun={run} busy={busy} error={error} hasResult={!!ctx} onResetDemo={resetDemo} signOffs={Object.keys(decisions).length} />;
  else if (path === '/controls') view = <Controls ctx={ctx} />;
  else if (path === '/billing' || path === '/customer') view = <Reconciliation ctx={ctx} selected={arg} />;
  else if (path === '/findings') view = <Findings ctx={ctx} id={arg} filter={params.get('filter') ?? undefined} />;
  else if (path === '/close') view = <Close ctx={ctx} />;
  else if (path === '/next') view = <NextMonth ctx={ctx} />;
  else if (path === '/contracts') view = <Contracts ctx={ctx} />;
  else view = <Overview ctx={ctx} />;

  if (ctx && path === '/report') return <FileUrls.Provider value={urls}><Report ctx={ctx} team={params.get('team') ?? undefined} filter={params.get('filter') ?? undefined} /></FileUrls.Provider>;
  // corrections awaiting a Controller decision: matches the Overview headline and its Review button
  const openCount = ctx ? ctx.r.findings.filter((f) => (f.billingDocIds.length > 0 || f.jeIds.length > 0) && decisions[f.id]?.status !== 'approved' && decisions[f.id]?.status !== 'rejected').length : 0;
  return (
    <FileUrls.Provider value={urls}><ToastProvider>
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 w-[220px] bg-surface border-r border-line flex flex-col">
        <div className="px-5 py-5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[9px] bg-accent text-white grid place-items-center"><CheckCheck size={17} /></div>
            <div>
              <div className="font-semibold leading-tight text-[15px] tracking-tight">Tieout</div>
              <div className="text-ink-3 text-[12px]">RelayCloud</div>
            </div>
          </div>
        </div>
        <nav className="px-3 flex-1">
          {NAV.map((g) => (
            <div key={g.group} className="mb-4">
              <div className="px-3 pb-1 text-[12px] font-medium text-ink-3">{g.group}</div>
              {g.items.map((n) => {
                const active = path === n.to || (n.to === '/billing' && path === '/customer');
                return (
                  <a key={n.to} href={`#${n.to}`} className={cx('flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[14px] mb-0.5', active ? 'bg-surface-3 text-accent font-medium' : 'text-ink-2 hover:bg-surface-3')}>
                    <n.icon size={16} className={active ? 'text-accent' : 'text-ink-3'} />
                    <span className="flex-1">{n.label}</span>
                    {n.to === '/findings' && ctx && openCount > 0 && <span className="num text-[12px] font-semibold text-white bg-[#F2622E] rounded-[5px] px-1.5 py-[1px]">{openCount}</span>}
                  </a>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
      <main className="ml-[220px] px-10 pb-8 max-w-[1440px]">
        {ctx && <PeriodBar ctx={ctx} />}
        {busy && ctx && path !== '/load' && <div className="mb-4 text-ink-2">{busy}</div>}
        {view}
      </main>
    </div>
    </ToastProvider></FileUrls.Provider>
  );
}

function PeriodBar({ ctx }: { ctx: Ctx }) {
  const { r } = ctx;
  const last = new Date(Date.parse(r.month.end) - 86_400_000).toISOString().slice(0, 10);
  const cutoff = `${fmtDateTime(r.config.closeCutoff)} MT`;
  return (
    <div className="no-print sticky top-0 z-30 -mx-10 px-10 py-2.5 mb-6 bg-surface-2/85 backdrop-blur border-b border-line flex items-center gap-3 text-[13px]">
      <span className="inline-flex items-center gap-2 rounded-full bg-surface shadow-sh1 pl-2.5 pr-3 py-1 whitespace-nowrap shrink-0">
        <CalendarDays size={14} className="text-accent" />
        <span className="text-ink-3">Period</span>
        <span className="font-semibold text-ink">{r.month.longLabel}</span>
      </span>
      <span className="text-ink-2 whitespace-nowrap hidden xl:inline">{fmtDate(r.month.start).replace(/, \d{4}$/, '')} – {fmtDate(last)}</span>
      <span className="text-ink-3 hidden xl:inline">·</span>
      <span className="text-ink-2 whitespace-nowrap">Close cutoff {cutoff}</span>
      <a href="#/load" className="ml-auto min-w-0 max-w-[340px] flex text-ink-3 hover:text-accent" title="Run a review on another month's files"><span className="truncate">{ctx.sourceLabel}</span><span className="shrink-0 whitespace-pre"> · Change</span></a>
    </div>
  );
}
