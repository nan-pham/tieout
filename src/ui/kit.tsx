import type { ReactNode } from 'react';
import { FileText } from 'lucide-react';
import type { SourceRef, Status } from '../engine/types';
import { fmtUSD } from '../engine/util';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Card({ title, sub, right, children, className, pad = true }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx('bg-surface border border-line rounded-card shadow-sh1', className)}>
      {(title || right) && (
        <header className="flex items-start justify-between gap-4 px-5 pt-4 pb-3 border-b border-line">
          <div>
            <h3 className="font-semibold text-[15px] text-ink">{title}</h3>
            {sub && <p className="text-ink-3 text-[12.5px] mt-0.5">{sub}</p>}
          </div>
          {right}
        </header>
      )}
      <div className={pad ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

export function Money({ c, sign, className, dim0 }: { c: number; sign?: boolean; className?: string; dim0?: boolean }) {
  if (dim0 && c === 0) return <span className={cx('num text-ink-3', className)}>—</span>;
  return <span className={cx('num whitespace-nowrap', c < 0 && 'text-red', className)}>{fmtUSD(c, { sign })}</span>;
}

const tone = {
  green: 'bg-green-wash text-green border-green-line',
  amber: 'bg-amber-wash text-amber border-amber-line',
  red: 'bg-red-wash text-red border-red-line',
  blue: 'bg-blue-wash text-blue border-blue-line',
  purple: 'bg-accent-wash text-accent-ink border-accent-line',
  gray: 'bg-surface-3 text-ink-2 border-line',
};
export type Tone = keyof typeof tone;
export function Pill({ t = 'gray', children, className }: { t?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 border rounded-chip px-1.5 py-[1px] text-[11.5px] font-medium whitespace-nowrap', tone[t], className)}>{children}</span>;
}
export const statusTone: Record<Status, Tone> = { pass: 'green', warn: 'amber', fail: 'red', info: 'blue' };
export const statusLabel: Record<Status, string> = { pass: 'Pass', warn: 'Review', fail: 'Exception', info: 'Info' };

export const kindTone: Record<string, Tone> = {
  'Billing correction + October adjustment': 'red',
  'Billing correction only': 'amber',
  'October adjustment only': 'purple',
  Investigate: 'blue',
  'No action': 'green',
};
export const classLabel = { error: 'Error', valid: 'Valid explanation', needs_info: 'Needs information' } as const;
export const classTone: Record<string, Tone> = { error: 'red', valid: 'green', needs_info: 'blue' };

export function Source({ s, label }: { s: SourceRef; label?: string }) {
  return (
    <div className="flex gap-2 items-start text-[12.5px] py-1.5">
      <FileText size={14} className="text-ink-3 mt-0.5 shrink-0" />
      <div className="min-w-0">
        {label && <div className="font-medium text-ink">{label}</div>}
        <div className="text-ink-3"><span className="num text-[11.5px]">{s.file}</span> · <span className="num text-[11.5px]">{s.ref}</span></div>
        {s.text && <div className="text-ink-2 mt-0.5 break-words">“{s.text}”</div>}
      </div>
    </div>
  );
}

export function Stat({ label, value, sub, t }: { label: string; value: ReactNode; sub?: ReactNode; t?: Tone }) {
  return (
    <div className={cx('rounded-card border px-4 py-3 bg-surface', t ? tone[t] : 'border-line')}>
      <div className="text-[11px] uppercase tracking-wide font-semibold opacity-80">{label}</div>
      <div className="text-[22px] font-semibold mt-1 leading-tight">{value}</div>
      {sub && <div className="text-[12px] mt-1 opacity-80">{sub}</div>}
    </div>
  );
}

export function PageHead({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-5">
      <div>
        <h1 className="text-[22px] font-semibold">{title}</h1>
        {sub && <p className="text-ink-2 mt-1 max-w-3xl">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return <a href={`#${to}`} className={cx('text-accent hover:underline', className)}>{children}</a>;
}

export function Btn({ children, onClick, kind = 'secondary', className, title }: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'secondary' | 'ghost'; className?: string; title?: string }) {
  return (
    <button title={title} onClick={onClick} className={cx('inline-flex items-center gap-1.5 rounded-ctl px-3 py-1.5 text-[13px] font-medium border transition',
      kind === 'primary' && 'bg-accent text-white border-accent hover:bg-accent-ink',
      kind === 'secondary' && 'bg-surface text-ink border-line-2 hover:bg-surface-3',
      kind === 'ghost' && 'bg-transparent text-ink-2 border-transparent hover:bg-surface-3', className)}>{children}</button>
  );
}
