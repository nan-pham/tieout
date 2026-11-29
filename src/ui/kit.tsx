import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowUpRight, Check as CheckIcon, CheckCircle2, ChevronDown, ChevronRight, ExternalLink, FileText, X } from 'lucide-react';
import type { SourceRef, Status } from '../engine/types';
import { fmtUSD } from '../engine/util';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Card({ title, sub, right, children, className, pad = true }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx('bg-surface rounded-card shadow-sh1', className)}>
      {(title || right) && (
        <header className={cx('flex items-start justify-between gap-4 px-5 pt-4', pad ? 'pb-0' : 'pb-3')}>
          <div>
            <h3 className="font-semibold text-[15px] text-ink">{title}</h3>
            {sub && <p className="text-ink-3 text-[13px] mt-0.5 leading-snug">{sub}</p>}
          </div>
          {right}
        </header>
      )}
      <div className={pad ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

/** Money with lighter cents (every cent kept, read at a glance). Negative = minus sign, no alarm color. */
/** whole: drop ".00" when the amount is whole dollars (contract prices, not computed amounts). */
export function Money({ c, sign, className, dim0, plainCents, whole }: { c: number; sign?: boolean; className?: string; dim0?: boolean; plainCents?: boolean; whole?: boolean }) {
  if (dim0 && c === 0) return <span className={cx('num text-ink-3', className)}>—</span>;
  let s = fmtUSD(c, { sign });
  if (whole && c % 100 === 0) s = s.replace(/\.00$/, '');
  const i = s.lastIndexOf('.');
  if (plainCents || i < 0) return <span className={cx('num whitespace-nowrap', className)}>{s}</span>;
  return <span className={cx('num whitespace-nowrap', className)}>{s.slice(0, i)}<span className="cents">{s.slice(i)}</span></span>;
}

const tone = {
  teal: 'bg-teal-wash text-teal',
  green: 'bg-green-wash text-green',
  amber: 'bg-amber-wash text-amber',
  red: 'bg-red-wash text-red',
  blue: 'bg-blue-wash text-blue',
  purple: 'bg-accent-wash text-accent-ink',
  gray: 'bg-surface-3 text-ink-2',
};
const dot = { teal: 'bg-teal', green: 'bg-green', amber: 'bg-amber', red: 'bg-red', blue: 'bg-blue', purple: 'bg-accent', gray: 'bg-ink-3' };
export type Tone = keyof typeof tone;
export function Pill({ t = 'gray', children, className }: { t?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-[2px] text-[12px] font-medium whitespace-nowrap', tone[t], className)}>{children}</span>;
}
/** Quiet status: colored dot + text, no fill. */
export function Dot({ t = 'gray', children, className }: { t?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1.5 text-[13px] text-ink-2 whitespace-nowrap', className)}><span className={cx('w-1.5 h-1.5 rounded-full shrink-0', dot[t])} />{children}</span>;
}
export const statusTone: Record<Status, Tone> = { pass: 'green', warn: 'amber', fail: 'red', info: 'blue' };
export const statusLabel: Record<Status, string> = { pass: 'Pass', warn: 'Review', fail: 'Exception', info: 'Info' };

export const kindTone: Record<string, Tone> = {
  'Billing correction + October adjustment': 'purple',
  'Billing correction only': 'teal',
  'October adjustment only': 'purple',
  Investigate: 'blue',
  'No action': 'green',
};
export const classLabel = { error: 'Error', valid: 'Valid explanation', needs_info: 'Needs information' } as const;
export const kindLabel: Record<string, string> = {
  'Billing correction + October adjustment': 'Billing + books',
  'Billing correction only': 'Billing only',
  'October adjustment only': 'Books only',
  Investigate: 'Investigate',
  'No action': 'No action',
};
export const classTone: Record<string, Tone> = { error: 'red', valid: 'green', needs_info: 'blue' };

export function Source({ s, label }: { s: SourceRef; label?: string }) {
  const isPdf = s.file.toLowerCase().endsWith('.pdf');
  return (
    <div className="flex gap-2 items-start text-[13px] py-1.5">
      <FileText size={14} className="text-ink-3 mt-0.5 shrink-0" />
      <div className="min-w-0">
        {label && <div className="font-medium text-ink">{label}</div>}
        <div className="text-ink-3 text-[12px]">{isPdf ? <PdfLink file={s.file} refId={s.ref} plain title="Open the signed PDF at this page">{s.file.split('/').pop()} · {fmtRef(s.ref)}</PdfLink> : <span>{s.file} · {s.ref}</span>}</div>
        {s.text && <div className="text-ink-2 mt-0.5 break-words">“{s.text}”</div>}
      </div>
    </div>
  );
}

/** "p1:L18" → "p. 1, line 18" */
export function fmtRef(ref: string) {
  const m = /^p(\d+):L(\d+)/.exec(ref);
  return m ? `p. ${m[1]}, line ${m[2]}` : ref;
}

export function Stat({ label, value, sub, t, to, onClick }: { label: string; value: ReactNode; sub?: ReactNode; t?: Tone; to?: string; onClick?: () => void }) {
  const clickable = !!(to || onClick);
  const body = (
    <>
      {clickable && <ArrowUpRight size={16} className="absolute top-4 right-4 text-ink-3 group-hover:text-accent transition-colors" />}
      <div className="text-[13px] text-ink-2 flex items-center gap-1.5">{t && <span className={cx('w-1.5 h-1.5 rounded-full', dot[t])} />}{label}</div>
      <div className="text-[28px] font-semibold mt-1 leading-tight tracking-tight num">{value}</div>
      {sub && <div className="text-[13px] mt-1 text-ink-3">{sub}</div>}
    </>
  );
  const cls = cx('relative block text-left rounded-card px-5 py-4 bg-surface shadow-sh1', clickable && 'group cursor-pointer transition hover:-translate-y-px hover:shadow-[0_4px_14px_rgba(16,16,24,0.08),0_0_0_1px_rgba(85,56,217,0.25)]');
  if (to) return <a href={`#${to}`} className={cls}>{body}</a>;
  if (onClick) return <button onClick={onClick} className={cx(cls, 'w-full flex flex-col')}>{body}</button>;
  return <div className={cls}>{body}</div>;
}

export function PageHead({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-5">
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight">{title}</h1>
        {sub && <p className="text-ink-2 mt-1.5 max-w-3xl leading-relaxed">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return <a href={`#${to}`} className={cx('text-accent hover:underline', className)}>{children}</a>;
}

export function Btn({ children, onClick, kind = 'secondary', className, title, disabled }: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'secondary' | 'ghost'; className?: string; title?: string; disabled?: boolean }) {
  return (
    <button title={title} onClick={onClick} disabled={disabled} className={cx('inline-flex items-center gap-1.5 rounded-ctl px-3 py-1.5 text-[13px] font-medium border transition disabled:opacity-40 disabled:pointer-events-none',
      kind === 'primary' && 'bg-accent text-white border-accent hover:bg-accent-ink',
      kind === 'secondary' && 'bg-surface text-ink border-line-2 shadow-sh1 hover:bg-surface-2',
      kind === 'ghost' && 'bg-transparent text-ink-2 border-transparent hover:bg-surface-3', className)}>{children}</button>
  );
}

/** Collapsible section: summary line always visible, detail on demand. */
const InGroup = createContext(false);
/** One card holding several collapsible rows separated by hairlines (instead of a stack of cards). */
export function CollapseGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('bg-surface rounded-card shadow-sh1 divide-y divide-line overflow-hidden', className)}><InGroup.Provider value={true}>{children}</InGroup.Provider></div>;
}

export function Collapse({ title, meta, children, defaultOpen = false, className, bare, open: openProp, onToggle, id }: { title: ReactNode; meta?: ReactNode; children: ReactNode; defaultOpen?: boolean; className?: string; bare?: boolean; open?: boolean; onToggle?: (o: boolean) => void; id?: string }) {
  const [openState, setOpenState] = useState(defaultOpen);
  const open = openProp ?? openState;
  const setOpen = (o: boolean) => { setOpenState(o); onToggle?.(o); };
  const grouped = useContext(InGroup) && !bare;
  return (
    <div id={id} className={cx(grouped ? '' : bare ? '' : 'bg-surface rounded-card shadow-sh1', 'scroll-mt-6', !grouped && className)}>
      <button onClick={() => setOpen(!open)} className={cx('w-full flex items-center gap-2 text-left', bare ? 'py-2' : 'px-5 py-3.5', 'hover:text-accent-ink')}>
        <ChevronRight size={15} className={cx('text-ink-3 transition-transform shrink-0', open && 'rotate-90')} />
        <span className="font-medium flex-1">{title}</span>
        {meta && <span className="text-[13px] text-ink-3">{meta}</span>}
      </button>
      {open && <div className={bare ? 'pb-2 pl-6' : 'px-5 pb-4'}>{children}</div>}
    </div>
  );
}

/** Right-hand side panel; closing returns to the list underneath. */
export function Drawer({ children, onClose, width = 760 }: { children: ReactNode; onClose: () => void; width?: number }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-ink/20" onClick={onClose} />
      <div className="absolute right-0 top-0 bottom-0 bg-surface-2 shadow-2xl overflow-y-auto" style={{ width: `min(${width}px, 92vw)` }}>
        <button onClick={onClose} aria-label="Close panel" className="sticky top-3 float-right mr-3 z-10 w-8 h-8 grid place-items-center rounded-full bg-surface shadow-sh1 text-ink-2 hover:text-ink"><X size={16} /></button>
        <div className="p-7 pt-6">{children}</div>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 border-b border-line mb-5">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)} className={cx('px-3 py-2 text-[14px] -mb-px border-b-2', value === t.id ? 'border-accent text-ink font-medium' : 'border-transparent text-ink-2 hover:text-ink')}>{t.label}</button>
      ))}
    </div>
  );
}

export function Check({ ok, label, detail }: { ok: boolean | null; label: ReactNode; detail?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      {ok === null ? <span className="w-5 h-5 rounded-full bg-blue-wash text-blue grid place-items-center text-[12px] font-semibold shrink-0">?</span>
        : ok ? <CheckCircle2 size={20} className="text-green shrink-0" /> : <AlertCircle size={20} className="text-amber shrink-0" />}
      <div><div className="font-medium">{label}</div>{detail && <div className="text-[13px] text-ink-2 mt-0.5">{detail}</div>}</div>
    </div>
  );
}

export function reveal(id: string) { setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); }

export function Avatar({ name, size = 30, font }: { name: string; size?: number; font?: number }) {
  const clean = name.replace(/, Inc\.$/, '');
  const ini = clean.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  return <span className="inline-grid place-items-center rounded-full font-medium shrink-0 bg-surface-3 text-ink-2" style={{ width: size, height: size, fontSize: font ?? size * 0.37 }}>{ini}</span>;
}

/** Largest first, keeping rows for the same key (customer) together, ordered by that key's total. */
export function largestFirst<T>(rows: T[], amount: (r: T) => number, key: (r: T) => string = () => Math.random().toString()): T[] {
  const tot = new Map<string, number>();
  for (const r of rows) tot.set(key(r), (tot.get(key(r)) ?? 0) + Math.abs(amount(r)));
  const idx = new Map(rows.map((r, i) => [r, i]));
  return [...rows].sort((a, b) => (tot.get(key(b))! - tot.get(key(a))!) || key(a).localeCompare(key(b)) || idx.get(a)! - idx.get(b)!);
}

export type SortState<K extends string> = { key: K; dir: 'asc' | 'desc' };
/** Clickable column header: first click uses the column's natural direction, second click reverses. */
export function SortHeader<K extends string>({ k, sort, setSort, first = 'desc', right, children, className }: { k: K; sort: SortState<K>; setSort: (s: SortState<K>) => void; first?: 'asc' | 'desc'; right?: boolean; children: ReactNode; className?: string }) {
  const active = sort.key === k;
  return (
    <button onClick={() => setSort({ key: k, dir: active ? (sort.dir === 'asc' ? 'desc' : 'asc') : first })}
      className={cx('inline-flex items-center gap-1 hover:text-ink select-none', right && 'justify-end w-full', active && 'text-ink font-medium', className)}>
      {children}<span className={cx('text-[10px] w-2', active ? 'opacity-100' : 'opacity-0 group-hover:opacity-40')}>{active ? (sort.dir === 'asc' ? '▲' : '▼') : '▼'}</span>
    </button>
  );
}

/** Maps a package path (e.g. contracts/OF-2026-118.pdf) to a URL the browser can open. */
export const FileUrls = createContext<Record<string, string>>({});
export function pdfHref(urls: Record<string, string>, file: string, ref?: string): string | undefined {
  const u = urls[file];
  if (!u) return undefined;
  const page = ref && /^p(\d+):/.exec(ref)?.[1];
  return page ? `${u}#page=${page}` : u;
}
export function PdfLink({ file, refId, children, className, plain, title }: { file: string; refId?: string; children?: ReactNode; className?: string; plain?: boolean; title?: string }) {
  const urls = useContext(FileUrls);
  const href = pdfHref(urls, file, refId);
  if (!href) return plain ? <span className={className}>{children}</span> : null;
  if (plain) return <a href={href} target="_blank" rel="noreferrer" title={title} onClick={(e) => e.stopPropagation()} className={cx('hover:text-accent hover:underline underline-offset-2', className)}>{children}</a>;
  return <a href={href} target="_blank" rel="noreferrer" title={title} onClick={(e) => e.stopPropagation()} className={cx('inline-flex items-center gap-1 text-accent hover:underline text-[12px] whitespace-nowrap', className)}><ExternalLink size={12} />{children ?? 'Open PDF'}</a>;
}

/** A document ID that opens its signed PDF (icon appears on hover). */
export function DocLink({ file, id, className }: { file: string; id: string; className?: string }) {
  const urls = useContext(FileUrls);
  const href = pdfHref(urls, file);
  if (!href) return <span className={className}>{id}</span>;
  return <a href={href} target="_blank" rel="noreferrer" title="Open signed PDF" onClick={(e) => e.stopPropagation()} className={cx('group/doc inline-flex items-center gap-1 text-accent hover:underline underline-offset-2 whitespace-nowrap', className)}>{id}<ExternalLink size={11} className="opacity-0 group-hover/doc:opacity-100 transition-opacity" /></a>;
}

/** Ramp-style filter chip: "Type ▾" opens a menu; once set it reads "Type: Underbilled ×". */
export function FilterChip<V extends string>({ label, value, options, onChange, empty }: { label: string; value: V; options: { value: V; label: string }[]; onChange: (v: V) => void; empty: V }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  const active = value !== empty;
  const cur = options.find((o) => o.value === value);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}
        className={cx('inline-flex items-center gap-1.5 rounded-full pl-3 pr-2.5 py-1.5 text-[13px] border transition-colors',
          active ? 'bg-accent-wash border-accent-line text-accent-ink' : 'bg-surface border-line-2 text-ink-2 hover:border-ink-3')}>
        {active ? <><span className="text-accent-ink/70">{label}:</span> <span className="font-medium">{cur?.label}</span></> : label}
        {active
          ? <span role="button" aria-label={`Clear ${label}`} onClick={(e) => { e.stopPropagation(); onChange(empty); setOpen(false); }} className="ml-0.5 -mr-0.5 rounded-full hover:bg-accent/15 p-0.5"><X size={12} /></span>
          : <ChevronDown size={13} className="text-ink-3" />}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-1.5 z-30 min-w-[200px] bg-surface rounded-ctl shadow-lg border border-line py-1">
          {options.map((o) => (
            <button key={o.value} role="menuitemradio" aria-checked={o.value === value} onClick={() => { onChange(o.value); setOpen(false); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-left hover:bg-surface-2">
              <span className="flex-1">{o.label}</span>{o.value === value && <CheckIcon size={14} className="text-accent" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type ToastMsg = { id: number; text: ReactNode; undo?: () => void };
const ToastCtx = createContext<(t: Omit<ToastMsg, 'id'>) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
/** Bottom-center toast with an optional Undo (one at a time, auto-dismiss). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<ToastMsg | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = (m: Omit<ToastMsg, 'id'>) => { window.clearTimeout(timer.current); setT({ ...m, id: Date.now() }); timer.current = window.setTimeout(() => setT(null), 5000); };
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && (
        <div key={t.id} role="status" className="toast-in fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-4 bg-ink text-white rounded-full pl-4 pr-2 py-2 shadow-lg text-[13px] no-print">
          <span className="flex items-center gap-2"><CheckCircle2 size={15} className="text-green-300" />{t.text}</span>
          {t.undo && <button onClick={() => { t.undo!(); setT(null); }} className="font-medium rounded-full px-3 py-1 hover:bg-white/15">Undo</button>}
          <button onClick={() => setT(null)} aria-label="Dismiss" className="rounded-full p-1 text-white/60 hover:text-white hover:bg-white/15"><X size={14} /></button>
        </div>
      )}
    </ToastCtx.Provider>
  );
}

type SignDecision = { status: string; by: string; at: string };
/** Reviewer sign-off checkbox with the signer's initials; click again to undo. `lockedTip` disables it. */
export function SignOff({ d, onDo, onUndo, verb = 'Reviewed', doLabel = 'Mark reviewed', lockedTip }: { d?: SignDecision; onDo: () => void; onUndo: () => void; verb?: string; doLabel?: string; lockedTip?: string }) {
  const who = d?.by.replace(/\s*\(.*\)$/, '') ?? '';
  const when = d ? new Date(d.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const locked = !d && !!lockedTip;
  const tip = d ? `${verb} by ${d.by} · ${when} — click to undo` : locked ? lockedTip : doLabel;
  return (
    <span className="inline-flex items-center gap-2 justify-end" onClick={(e) => e.stopPropagation()}>
      <button role="checkbox" aria-checked={!!d} aria-disabled={locked} aria-label={tip} title={tip} onClick={locked ? undefined : d ? onUndo : onDo}
        className={cx('w-[18px] h-[18px] rounded-[5px] grid place-items-center transition-colors shrink-0',
          d ? 'bg-green text-white hover:bg-green/80' : locked ? 'bg-surface-3 border-[1.5px] border-line-2 text-transparent cursor-not-allowed' : 'bg-surface border-[1.5px] border-ink-3/70 hover:border-accent text-transparent hover:text-accent/40')}>
        <CheckIcon size={13} strokeWidth={3} />
      </button>
      <span title={d ? `${verb} by ${d.by} · ${when}` : undefined} className={cx(!d && 'invisible')}><Avatar name={who || 'X'} size={22} font={10} /></span>
    </span>
  );
}
