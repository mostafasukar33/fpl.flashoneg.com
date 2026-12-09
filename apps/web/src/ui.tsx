import type { ComponentChildren } from 'preact';
import { CAIRO_TZ } from '@fpl/core';

export const fmt = (n: number | null | undefined) => (n === null || n === undefined ? '-' : n.toLocaleString('en-US'));

export function cairo(ts: number | string, opts: Intl.DateTimeFormatOptions = { weekday: 'long', hour: 'numeric', minute: '2-digit' }) {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: CAIRO_TZ, ...opts }).format(new Date(ts));
}

export function ago(ts: number | null | undefined, now = Date.now()): string {
  if (!ts) return 'لسه';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return 'دلوقتي';
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? 'من دقيقة' : m === 2 ? 'من دقيقتين' : m <= 10 ? `من ${m} دقايق` : `من ${m} دقيقة`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? 'من ساعة' : h === 2 ? 'من ساعتين' : h <= 10 ? `من ${h} ساعات` : `من ${h} ساعة`;
  const d = Math.round(h / 24);
  return d === 1 ? 'من يوم' : d === 2 ? 'من يومين' : `من ${d} أيام`;
}

export function Card(p: { title?: ComponentChildren; id?: string; action?: ComponentChildren; children: ComponentChildren; class?: string }) {
  return (
    <section id={p.id} class={`rounded-2xl bg-card border border-line p-4 scroll-mt-20 ${p.class ?? ''}`}>
      {(p.title || p.action) && (
        <header class="mb-3 flex items-center justify-between gap-2">
          <h2 class="text-[17px] font-semibold text-ink">{p.title}</h2>
          {p.action}
        </header>
      )}
      {p.children}
    </section>
  );
}

export function Btn(p: {
  onClick?: () => void;
  children: ComponentChildren;
  kind?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  class?: string;
  type?: 'button' | 'submit';
}) {
  const k = p.kind ?? 'primary';
  const cls =
    k === 'primary'
      ? 'bg-gradient-to-l from-brand to-brand2 text-bg font-semibold'
      : k === 'danger'
        ? 'bg-bad/15 text-bad border border-bad/30'
        : 'bg-card2 text-ink border border-line';
  return (
    <button
      type={p.type ?? 'button'}
      onClick={p.onClick}
      disabled={p.disabled || p.busy}
      class={`min-h-11 rounded-xl px-4 text-[17px] transition active:scale-[.98] disabled:opacity-50 ${cls} ${p.class ?? ''}`}
    >
      {p.busy ? '...' : p.children}
    </button>
  );
}

export function Toggle(p: { checked: boolean; onChange: (v: boolean) => void; label: ComponentChildren; hint?: ComponentChildren; disabled?: boolean }) {
  return (
    <label class={`flex min-h-11 items-center justify-between gap-3 py-2 ${p.disabled ? 'opacity-50' : ''}`}>
      <span class="flex-1">
        <span class="block text-[17px]">{p.label}</span>
        {p.hint && <span class="block text-xs text-mute">{p.hint}</span>}
      </span>
      <input
        type="checkbox"
        role="switch"
        class="peer sr-only"
        checked={p.checked}
        disabled={p.disabled}
        onChange={(e) => p.onChange((e.target as HTMLInputElement).checked)}
      />
      <span
        aria-hidden
        class="relative h-7 w-12 shrink-0 rounded-full bg-line transition peer-checked:bg-brand after:absolute after:top-1 after:start-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all peer-checked:after:start-6 peer-focus-visible:ring-2 peer-focus-visible:ring-brand2"
      />
    </label>
  );
}

export function Updated(p: { at: number | null | undefined; offline?: boolean }) {
  return (
    <p class="mt-2 text-center text-xs text-mute">
      {p.offline && <span class="me-2 rounded-full bg-warn/15 px-2 py-0.5 text-warn">من غير نت</span>}
      آخر تحديث: {p.at ? `${cairo(p.at, { hour: 'numeric', minute: '2-digit' })} (${ago(p.at)})` : '-'}
    </p>
  );
}

export function Skeleton(p: { h?: string }) {
  return <div class={`skeleton rounded-2xl ${p.h ?? 'h-24'}`} />;
}

export function ErrorBox(p: { children: ComponentChildren }) {
  return <div class="rounded-xl border border-bad/30 bg-bad/10 p-3 text-sm text-bad">{p.children}</div>;
}

export function Note(p: { children: ComponentChildren; kind?: 'ok' | 'warn' | 'info' }) {
  const c = p.kind === 'ok' ? 'border-brand/30 bg-brand/10 text-brand' : p.kind === 'warn' ? 'border-warn/30 bg-warn/10 text-warn' : 'border-line bg-card2 text-mute';
  return <div class={`rounded-xl border p-3 text-sm ${c}`}>{p.children}</div>;
}

/** اسم لاتيني جوه كلام عربي */
export const Name = (p: { children: string }) => <bdi>{p.children}</bdi>;

/** المدى الصادق (من الـ Monte Carlo) بكلام بسيط: "من 2 لـ 11" ومعاه "مضمون" أو "مقامرة" */
export function Range(p: { r: [number, number] | null | undefined; label?: (lo: number, hi: number) => 'safe' | 'gamble' | null }) {
  if (!p.r) return null;
  const [lo, hi] = p.r;
  const l = p.label?.(lo, hi) ?? null;
  return (
    <span class="inline-flex items-center gap-1 text-xs text-mute" title="80% من المرات النقط بتقع في المدى ده">
      <span>
        من {lo} لـ {hi}
      </span>
      {l && <span class={`rounded-full px-1.5 py-0.5 ${l === 'safe' ? 'bg-brand/15 text-brand' : 'bg-warn/15 text-warn'}`}>{l === 'safe' ? 'مضمون' : 'مقامرة'}</span>}
    </span>
  );
}
