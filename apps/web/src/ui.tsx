import type { ComponentChildren } from 'preact';
import { CAIRO_TZ, ratingBand } from '@fpl/core';
import { goBack } from './router';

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

/* ───────────────────────── الأيقونات (مرسومة، بدل الإيموجي) ───────────────────────── */

const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  plan: 'M9 4h6M9 4a1 1 0 0 0-1 1v1h8V5a1 1 0 0 0-1-1M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 14l2 2 4-4',
  live: 'M22 12h-4l-3 9L9 3l-3 9H2',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 6h3v2a3 3 0 0 1-3 3M7 6H4v2a3 3 0 0 0 3 3',
  grid: 'M5 4h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM15 4h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM5 14h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1zM15 14h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z',
  refresh: 'M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5',
  back: 'M9 6l6 6-6 6',
  chev: 'M15 6l-6 6 6 6',
  down: 'M6 9l6 6 6-6',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0',
  medal: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.2 13.9 7 22l5-3 5 3-1.2-8.1',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  chart: 'M3 3v18h18M7 15l4-4 3 3 6-6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  pound: 'M16.5 6.5A3.5 3.5 0 0 0 9.5 7v13M6 13h8M6 20h12',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  target: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  server: 'M4 4h16a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 14h16a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1zM7 7h.01M7 17h.01',
  swap: 'M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z',
  check: 'M5 12l5 5L20 7',
  x: 'M6 6l12 12M18 6 6 18',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  alert: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
  up: 'M12 19V5M5 12l7-7 7 7',
  dn: 'M12 5v14M19 12l-7 7-7-7',
  trendUp: 'M22 7l-8.5 8.5-5-5L2 17M16 7h6v6',
  trendDown: 'M22 17l-8.5-8.5-5 5L2 7M16 17h6v-6',
  external: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  edit: 'M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  zap: 'M13 2 3 14h9l-1 8 10-12h-9z',
  cross: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  ticket: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4zM13 5v2M13 17v2M13 11v2',
  ban: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM4.9 4.9l14.2 14.2',
  card: 'M7.5 3h9A1.5 1.5 0 0 1 18 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19.5v-15A1.5 1.5 0 0 1 7.5 3z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  wallet: 'M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15V7M16 14h.01',
  shirt: 'M16 3l5 3-2 5-2-1v11H7V10l-2 1-2-5 5-3c0 2 2 3 4 3s4-1 4-3z',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8',
  trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  dot: 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
} as const;
export type IconName = keyof typeof ICONS;

export function Icon(p: { name: IconName; class?: string; fill?: boolean; stroke?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      class={p.class ?? 'h-5 w-5'}
      fill={p.fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width={p.stroke ?? 1.8}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[p.name]} />
    </svg>
  );
}

export function Spinner(p: { class?: string }) {
  return <span class={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${p.class ?? 'h-4 w-4'}`} aria-hidden="true" />;
}

/* ───────────────────────── الصفحة وراسها ───────────────────────── */

/** الصفحة: ظهور ناعم ومسافات ثابتة بين الأجزاء */
export function Page(p: { children: ComponentChildren; class?: string }) {
  return <main class={`page-in space-y-4 px-4 pb-6 ${p.class ?? ''}`}>{p.children}</main>;
}

/**
 * راس الصفحة الموحد: ثابت فوق وانت بتنزل (بخلفية مضببة)، فيه رجوع لو الصفحة فرعية،
 * والعنوان، وسطر صغير تحته، وأزرار على الطرف التاني.
 */
export function PageHeader(p: { title: ComponentChildren; sub?: ComponentChildren; back?: boolean | string; actions?: ComponentChildren }) {
  return (
    <header class="pt-safe sticky top-0 z-10 -mx-4 bg-bg/85 px-4 pb-2 backdrop-blur-xl">
      <div class="flex min-h-12 items-center gap-2.5 pt-1">
        {p.back && <IconBtn icon="back" label="رجوع" onClick={() => goBack(typeof p.back === 'string' ? p.back : '/more')} />}
        <div class="min-w-0 flex-1">
          <h1 class="truncate text-xl font-bold leading-tight">{p.title}</h1>
          {p.sub && <p class="truncate text-xs text-mute">{p.sub}</p>}
        </div>
        {p.actions && <div class="flex shrink-0 items-center gap-2">{p.actions}</div>}
      </div>
    </header>
  );
}

/** زرار أيقونة دايري (تحديث، رجوع، ...) */
export function IconBtn(p: { icon: IconName; label: string; onClick?: () => void; busy?: boolean; disabled?: boolean; class?: string }) {
  return (
    <button
      type="button"
      aria-label={p.label}
      title={p.label}
      onClick={p.onClick}
      disabled={p.disabled || p.busy}
      class={`press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-card text-ink disabled:opacity-60 ${p.class ?? ''}`}
    >
      {p.busy ? <Spinner class="h-4.5 w-4.5" /> : <Icon name={p.icon} class="h-5 w-5" />}
    </button>
  );
}

/** زرار صغير بكلمة في راس الصفحة ("المخطط"، "قارن") */
export function HeaderBtn(p: { icon?: IconName; onClick: () => void; children: ComponentChildren; on?: boolean }) {
  return (
    <button
      type="button"
      onClick={p.onClick}
      class={`press inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold ${p.on ? 'border-brand/40 bg-brand/12 text-brand' : 'border-line bg-card text-ink'}`}
    >
      {p.icon && <Icon name={p.icon} class="h-[18px] w-[18px]" />}
      {p.children}
    </button>
  );
}

/* ───────────────────────── الكروت والأقسام ───────────────────────── */

export function Card(p: { title?: ComponentChildren; sub?: ComponentChildren; id?: string; action?: ComponentChildren; children: ComponentChildren; class?: string; flush?: boolean }) {
  return (
    <section id={p.id} class={`card scroll-mt-24 rounded-2xl border border-line bg-card ${p.flush ? 'overflow-hidden' : 'p-4'} ${p.class ?? ''}`}>
      {(p.title || p.action) && (
        <header class={`flex items-start justify-between gap-3 ${p.flush ? 'px-4 pt-3.5 pb-2' : 'mb-3'}`}>
          <div class="min-w-0">
            <h2 class="text-base font-bold leading-snug text-ink">{p.title}</h2>
            {p.sub && <p class="text-xs text-mute">{p.sub}</p>}
          </div>
          {p.action && <div class="-my-2 shrink-0">{p.action}</div>}
        </header>
      )}
      {p.children}
    </section>
  );
}

/** لينك "التفاصيل" في راس الكارت */
export function CardLink(p: { onClick: () => void; children?: ComponentChildren }) {
  return (
    <button type="button" onClick={p.onClick} class="press inline-flex min-h-11 items-center gap-0.5 ps-2 text-sm font-semibold text-brand">
      {p.children ?? 'التفاصيل'}
      <Icon name="chev" class="h-4 w-4" stroke={2.2} />
    </button>
  );
}

/** عنوان صغير جوه الكارت (يفصل مجموعة عن التانية) */
export function SubHead(p: { children: ComponentChildren; class?: string; end?: ComponentChildren }) {
  return (
    <div class={`flex items-center justify-between gap-2 text-xs font-semibold text-mute ${p.class ?? ''}`}>
      <span>{p.children}</span>
      {p.end}
    </div>
  );
}

/** صف في قايمة: أيقونة، وعنوان وسطر تحته، وحاجة على الطرف التاني. بيتداس لو فيه onClick */
export function Row(p: {
  icon?: ComponentChildren;
  title: ComponentChildren;
  sub?: ComponentChildren;
  end?: ComponentChildren;
  onClick?: () => void;
  chevron?: boolean;
  class?: string;
}) {
  const body = (
    <>
      {p.icon}
      <span class="min-w-0 flex-1">
        <span class="block leading-snug">{p.title}</span>
        {p.sub && <span class="mt-0.5 block text-xs leading-snug text-mute">{p.sub}</span>}
      </span>
      {p.end && <span class="shrink-0">{p.end}</span>}
      {p.chevron && <Icon name="chev" class="h-4.5 w-4.5 shrink-0 text-faint" />}
    </>
  );
  const cls = `flex w-full min-h-14 items-center gap-3 px-4 py-2.5 text-start ${p.class ?? ''}`;
  return p.onClick ? (
    <button type="button" class={`row-press ${cls}`} onClick={p.onClick}>
      {body}
    </button>
  ) : (
    <div class={cls}>{body}</div>
  );
}

const TILE: Record<Tone, string> = {
  brand: 'bg-brand/12 text-brand',
  info: 'bg-info/12 text-info',
  warn: 'bg-warn/12 text-warn',
  bad: 'bg-bad/12 text-bad',
  mute: 'bg-card2 text-mute',
  cyan: 'bg-brand2/12 text-brand2',
};
/** مربع أيقونة ملوّن (للقوايم) */
export function IconTile(p: { icon: IconName; tone?: Tone; class?: string }) {
  return (
    <span class={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${TILE[p.tone ?? 'mute']} ${p.class ?? ''}`}>
      <Icon name={p.icon} class="h-[18px] w-[18px]" stroke={2} />
    </span>
  );
}

/* ───────────────────────── الأرقام ───────────────────────── */

/** شبكة أرقام بخطوط رفيعة بين الخانات */
export function Stats(p: { cols?: 2 | 3 | 4; children: ComponentChildren; class?: string }) {
  const c = p.cols ?? 2;
  const g = c === 2 ? 'grid-cols-2' : c === 3 ? 'grid-cols-3' : 'grid-cols-4';
  return <div class={`stats cols-${c} grid ${g} gap-px overflow-hidden rounded-xl border border-line bg-line ${p.class ?? ''}`}>{p.children}</div>;
}

export function Stat(p: { label: ComponentChildren; value: ComponentChildren; sub?: ComponentChildren; tone?: 'up' | 'down' | 'warn'; big?: boolean; center?: boolean }) {
  const tone = p.tone === 'up' ? 'text-brand' : p.tone === 'down' ? 'text-bad' : p.tone === 'warn' ? 'text-warn' : 'text-mute';
  return (
    <div class={`px-3 py-2.5 ${p.center ? 'text-center' : ''}`}>
      <div class="text-xs text-mute">{p.label}</div>
      <div class={`mt-0.5 font-bold leading-tight ${p.big ? 'text-2xl' : 'text-lg'}`}>{p.value}</div>
      {p.sub && <div class={`mt-0.5 text-xs ${tone}`}>{p.sub}</div>}
    </div>
  );
}

/** رقم بإشارة (+3.2 أو -1.5) في اتجاه صحيح جوه الكلام العربي */
export function Signed(p: { v: number; digits?: number; class?: string; tone?: boolean }) {
  const d = p.digits ?? 1;
  const s = `${p.v > 0 ? '+' : p.v < 0 ? '−' : ''}${Math.abs(p.v).toFixed(d)}`;
  const t = p.tone ? (p.v > 0 ? 'text-brand' : p.v < 0 ? 'text-bad' : 'text-mute') : '';
  return <bdi class={`ltr ${t} ${p.class ?? ''}`}>{s}</bdi>;
}

/** فلوس £5.7 */
export const Money = (p: { v: number; class?: string }) => <bdi class={`ltr ${p.class ?? ''}`}>£{(p.v / 10).toFixed(1)}</bdi>;

/* ───────────────────────── الشارات والفلاتر ───────────────────────── */

export type Tone = 'brand' | 'info' | 'warn' | 'bad' | 'mute' | 'cyan';
const BADGE: Record<Tone | 'solid', string> = {
  brand: 'bg-brand/12 text-brand',
  info: 'bg-info/12 text-info',
  warn: 'bg-warn/14 text-warn',
  bad: 'bg-bad/12 text-bad',
  mute: 'bg-card2 text-mute',
  cyan: 'bg-brand2/12 text-brand2',
  solid: 'bg-brand text-onbrand',
};
export function Badge(p: { tone?: Tone | 'solid'; children: ComponentChildren; class?: string; title?: string }) {
  return (
    <span title={p.title} class={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 text-[13px] font-semibold leading-6 ${BADGE[p.tone ?? 'mute']} ${p.class ?? ''}`}>
      {p.children}
    </span>
  );
}

/** كود الفريق (ARS) */
export function TeamTag(p: { children: ComponentChildren; class?: string }) {
  return <span class={`ltr inline-block rounded-md bg-card2 px-1.5 text-[12px] font-bold leading-5 tracking-wide text-mute ${p.class ?? ''}`}>{p.children}</span>;
}

/** C أو V */
export function CapBadge(p: { v: 'C' | 'V' | 'TC'; class?: string }) {
  return (
    <span class={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold leading-none ${p.v === 'V' ? 'bg-raise text-ink ring-1 ring-line2' : 'bg-brand text-onbrand'} ${p.class ?? ''}`}>
      {p.v}
    </span>
  );
}

/** اختيار من كذا حاجة (زي iOS) */
export function Segmented<T extends string | number>(p: {
  value: T;
  options: { value: T; label: ComponentChildren; sub?: ComponentChildren }[];
  onChange: (v: T) => void;
  class?: string;
}) {
  return (
    <div role="tablist" class={`flex gap-1 rounded-2xl border border-line bg-card2 p-1 ${p.class ?? ''}`}>
      {p.options.map((o) => {
        const on = o.value === p.value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => p.onChange(o.value)}
            class={`press min-h-11 flex-1 rounded-xl px-2 py-1 text-center transition ${on ? 'pop bg-raise text-ink' : 'text-mute'}`}
          >
            <span class={`block text-sm font-semibold leading-snug ${on ? 'text-ink' : ''}`}>{o.label}</span>
            {o.sub && <span class={`block text-xs leading-snug ${on ? 'text-brand' : 'text-faint'}`}>{o.sub}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** فلتر صغير (كبسولة) */
export function Pill(p: { on?: boolean; onClick?: () => void; children: ComponentChildren; class?: string }) {
  return (
    <button
      type="button"
      onClick={p.onClick}
      aria-pressed={!!p.on}
      class={`press min-h-10 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold ${p.on ? 'border-ink bg-ink text-bg' : 'border-line bg-card text-ink'} ${p.class ?? ''}`}
    >
      {p.children}
    </button>
  );
}

/** صف بيتسحب يمين وشمال، وأطرافه بتختفي بنعومة */
export function ScrollRow(p: { children: ComponentChildren; class?: string }) {
  return <div class={`no-scrollbar fade-x -mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 ${p.class ?? ''}`}>{p.children}</div>;
}

/* ───────────────────────── الأزرار والإدخال ───────────────────────── */

export function Btn(p: {
  onClick?: () => void;
  children: ComponentChildren;
  kind?: 'primary' | 'ghost' | 'danger' | 'soft';
  disabled?: boolean;
  busy?: boolean;
  class?: string;
  type?: 'button' | 'submit';
  icon?: IconName;
}) {
  const k = p.kind ?? 'primary';
  const cls =
    k === 'primary'
      ? 'bg-brand text-onbrand font-bold'
      : k === 'danger'
        ? 'bg-bad/10 text-bad border border-bad/30 font-semibold'
        : k === 'soft'
          ? 'bg-brand/12 text-brand font-semibold'
          : 'bg-card2 text-ink border border-line font-semibold';
  return (
    <button
      type={p.type ?? 'button'}
      onClick={p.onClick}
      disabled={p.disabled || p.busy}
      class={`press inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-base disabled:opacity-50 ${cls} ${p.class ?? ''}`}
    >
      {p.busy ? <Spinner /> : p.icon && <Icon name={p.icon} class="h-5 w-5" />}
      {p.children}
    </button>
  );
}

/** لينك برّه الأبلكيشن (الأبلكيشن الرسمي مثلًا) بشكل زرار */
export function LinkBtn(p: { href: string; children: ComponentChildren; kind?: 'primary' | 'ghost'; class?: string }) {
  const cls = p.kind === 'ghost' ? 'border border-line bg-card2 text-ink font-semibold' : 'bg-brand text-onbrand font-bold';
  return (
    <a class={`press inline-flex min-h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm ${cls} ${p.class ?? ''}`} href={p.href} target="_blank" rel="noopener">
      {p.children}
      <Icon name="external" class="h-4 w-4 opacity-80" />
    </a>
  );
}

export function Toggle(p: { checked: boolean; onChange: (v: boolean) => void; label: ComponentChildren; hint?: ComponentChildren; disabled?: boolean }) {
  return (
    <label class={`flex min-h-12 cursor-pointer items-center justify-between gap-3 py-2.5 ${p.disabled ? 'opacity-50' : ''}`}>
      <span class="flex-1">
        <span class="block leading-snug">{p.label}</span>
        {p.hint && <span class="mt-0.5 block text-xs leading-snug text-mute">{p.hint}</span>}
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
        class="relative h-[30px] w-[50px] shrink-0 rounded-full bg-line2 transition-colors peer-checked:bg-brand after:absolute after:top-[3px] after:start-[3px] after:h-6 after:w-6 after:rounded-full after:bg-white after:shadow after:transition-all peer-checked:after:start-[23px] peer-focus-visible:ring-2 peer-focus-visible:ring-brand2"
      />
    </label>
  );
}

/** خانة اختيار (checkbox) بشكل نضيف */
export function Check(p: { checked: boolean; onChange: () => void; children: ComponentChildren }) {
  return (
    <label class="row-press -mx-2 flex min-h-12 cursor-pointer items-start gap-3 rounded-xl px-2 py-2.5">
      <input type="checkbox" class="peer sr-only" checked={p.checked} onChange={p.onChange} />
      <span
        aria-hidden
        class={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg border-2 transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand2 ${p.checked ? 'border-brand bg-brand text-onbrand' : 'border-line2'}`}
      >
        {p.checked && <Icon name="check" class="h-4 w-4" stroke={3} />}
      </span>
      <span class={`flex-1 leading-snug ${p.checked ? 'text-mute line-through' : ''}`}>{p.children}</span>
    </label>
  );
}

/** قايمة منسدلة بشكل موحد */
export function Select(p: { value: string | number; onChange: (e: Event) => void; class?: string; 'aria-label'?: string; children: ComponentChildren }) {
  return (
    <span class={`relative block ${p.class ?? ''}`}>
      <select
        value={p.value}
        onChange={p.onChange}
        aria-label={p['aria-label']}
        class="press h-11 w-full appearance-none truncate rounded-xl border border-line bg-card pe-8 ps-3 text-sm font-semibold text-ink outline-none focus:border-brand"
      >
        {p.children}
      </select>
      <Icon name="down" class="pointer-events-none absolute end-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mute" />
    </span>
  );
}

/* ───────────────────────── الرسايل والحالات ───────────────────────── */

export function Updated(p: { at: number | null | undefined; offline?: boolean }) {
  return (
    <p class="flex items-center justify-center gap-2 pt-1 text-center text-xs text-faint">
      {p.offline && <Badge tone="warn">من غير نت</Badge>}
      <span>آخر تحديث: {p.at ? `${cairo(p.at, { hour: 'numeric', minute: '2-digit' })} (${ago(p.at)})` : '-'}</span>
    </p>
  );
}

export function Skeleton(p: { h?: string; class?: string }) {
  return <div class={`skeleton rounded-2xl ${p.h ?? 'h-24'} ${p.class ?? ''}`} />;
}

/** شكل الصفحة وهي بتحمّل */
export function PageSkeleton(p: { title?: ComponentChildren; back?: boolean; note?: ComponentChildren }) {
  return (
    <Page>
      <PageHeader title={p.title ?? <span class="skeleton inline-block h-6 w-32 rounded-lg align-middle" />} back={p.back} />
      {p.note && <Note>{p.note}</Note>}
      <Skeleton h="h-32" />
      <Skeleton h="h-56" />
      <Skeleton h="h-40" />
    </Page>
  );
}

export function ErrorBox(p: { children: ComponentChildren; onRetry?: () => void }) {
  return (
    <div role="alert" class="flex items-start gap-2.5 rounded-xl border border-bad/25 bg-bad/8 p-3 text-sm text-ink">
      <Icon name="alert" class="mt-0.5 h-5 w-5 shrink-0 text-bad" />
      <div class="flex-1">
        {p.children}
        {p.onRetry && (
          <button type="button" class="press mt-1 block font-semibold text-bad" onClick={p.onRetry}>
            جرّب تاني
          </button>
        )}
      </div>
    </div>
  );
}

const NOTE: Record<'ok' | 'warn' | 'info' | 'bad', [string, string, IconName]> = {
  ok: ['border-brand/25 bg-brand/8', 'text-brand', 'check'],
  warn: ['border-warn/30 bg-warn/8', 'text-warn', 'alert'],
  bad: ['border-bad/25 bg-bad/8', 'text-bad', 'alert'],
  info: ['border-line bg-card2', 'text-mute', 'info'],
};
export function Note(p: { children: ComponentChildren; kind?: 'ok' | 'warn' | 'info' | 'bad'; class?: string }) {
  const [box, ic, icon] = NOTE[p.kind ?? 'info'];
  return (
    <div class={`flex items-start gap-2.5 rounded-xl border p-3 text-sm ${p.kind === 'info' || !p.kind ? 'text-mute' : 'text-ink'} ${box} ${p.class ?? ''}`}>
      <Icon name={icon} class={`mt-0.5 h-[18px] w-[18px] shrink-0 ${ic}`} stroke={2} />
      <div class="min-w-0 flex-1">{p.children}</div>
    </div>
  );
}

/** شرح مطوي: "إزاي بنحسبها؟" بيفتح لما تدوس، بدل فقرات رمادي طويلة تحت كل كارت */
export function Help(p: { children: ComponentChildren; label?: ComponentChildren; class?: string }) {
  return (
    <details class={`group mt-3 ${p.class ?? ''}`}>
      <summary class="press inline-flex min-h-9 cursor-pointer items-center gap-1.5 text-xs font-semibold text-mute">
        <Icon name="info" class="h-4 w-4" />
        {p.label ?? 'الأرقام دي معناها إيه؟'}
        <Icon name="chev" class="rot-open h-3.5 w-3.5 transition-transform" />
      </summary>
      <div class="fade-in mt-1 space-y-1.5 rounded-xl bg-card2 p-3 text-xs leading-relaxed text-mute">{p.children}</div>
    </details>
  );
}

export function Empty(p: { icon?: IconName; title: ComponentChildren; sub?: ComponentChildren; class?: string }) {
  return (
    <div class={`flex flex-col items-center gap-2 py-6 text-center ${p.class ?? ''}`}>
      <span class="grid h-12 w-12 place-items-center rounded-full bg-card2 text-mute">
        <Icon name={p.icon ?? 'check'} class="h-6 w-6" />
      </span>
      <p class="font-semibold">{p.title}</p>
      {p.sub && <p class="max-w-xs text-xs text-mute">{p.sub}</p>}
    </div>
  );
}

/** اسم لاتيني جوه كلام عربي */
export const Name = (p: { children?: string | null }) => <bdi>{p.children ?? ""}</bdi>;

/** المدى الصادق (من الـ Monte Carlo) بكلام بسيط: "من 2 لـ 11" ومعاه "مضمون" أو "مقامرة" */
export function Range(p: { r: [number, number] | null | undefined; label?: (lo: number, hi: number) => 'safe' | 'gamble' | null }) {
  if (!p.r) return null;
  const [lo, hi] = p.r;
  const l = p.label?.(lo, hi) ?? null;
  return (
    <span class="inline-flex items-center gap-1.5 text-xs text-mute" title="80% من المرات النقط بتقع في المدى ده">
      <span>
        من {lo} لـ {hi}
      </span>
      {l && (
        <Badge tone={l === 'safe' ? 'brand' : 'warn'} class="!text-[12px] !leading-5">
          {l === 'safe' ? 'مضمون' : 'مقامرة'}
        </Badge>
      )}
    </span>
  );
}

/* ───────────────────────── الملعب ───────────────────────── */

export interface PitchPlayer {
  id: number;
  name: string;
  /** كود الفريق على التيشيرت */
  team?: string;
  /** السطر اللي تحت الاسم (النقط المتوقعة مثلًا) */
  sub?: ComponentChildren;
  cap?: 'C' | 'V' | 'TC';
  /** باهت (مش هيلعب / بنش) */
  dim?: boolean;
  /** علامة على التيشيرت (إصابة أو شك) */
  flag?: 'warn' | 'bad';
  onClick?: () => void;
}

function Shirt(p: { pl: PitchPlayer; light?: boolean }) {
  const pl = p.pl;
  const Tag = pl.onClick ? 'button' : 'div';
  return (
    <Tag
      type={pl.onClick ? 'button' : undefined}
      onClick={pl.onClick}
      class={`${pl.onClick ? 'press' : ''} flex min-w-0 max-w-[76px] flex-1 flex-col items-center ${pl.dim ? 'opacity-55' : ''}`}
    >
      <span class="relative">
        <svg viewBox="0 0 24 24" class="h-10 w-10 drop-shadow" aria-hidden="true">
          <path d={ICONS.shirt} fill={p.light ? '#e5e7eb' : '#f8fafc'} stroke="rgb(0 0 0 / .25)" stroke-width="0.6" stroke-linejoin="round" />
        </svg>
        {pl.team && <span class="ltr absolute inset-x-0 top-[15px] text-center text-[9px] font-bold tracking-tight text-slate-800">{pl.team}</span>}
        {pl.cap && <CapBadge v={pl.cap} class="absolute -end-2 -top-1 ring-2 ring-[#13704a]" />}
        {pl.flag && <span class={`absolute -start-1 top-0 h-3 w-3 rounded-full ring-2 ring-[#13704a] ${pl.flag === 'bad' ? 'bg-bad' : 'bg-warn'}`} />}
      </span>
      <span dir="ltr" class={`mt-0.5 w-full truncate rounded-t-md bg-[#0b1a12]/85 px-1 text-center font-semibold leading-5 text-white ${pl.name.length > 10 ? 'text-[11px]' : 'text-[12px]'}`}>
        {pl.name}
      </span>
      {pl.sub !== undefined && <span class="w-full truncate rounded-b-md bg-white/90 px-1 text-center text-[12px] font-bold leading-5 text-slate-900">{pl.sub}</span>}
    </Tag>
  );
}

/** تشكيلة على الملعب: صفوف (حارس، دفاع، وسط، هجوم)، والبنش تحت */
export function Pitch(p: { rows: PitchPlayer[][]; bench?: PitchPlayer[]; benchLabel?: ComponentChildren; class?: string }) {
  return (
    <div class={`overflow-hidden rounded-xl ${p.class ?? ''}`}>
      <div class="pitch space-y-3 px-1 py-4">
        {p.rows.map((r, i) => (
          <div key={i} class="flex justify-center gap-1">
            {r.map((pl) => (
              <Shirt key={pl.id} pl={pl} />
            ))}
          </div>
        ))}
      </div>
      {p.bench && p.bench.length > 0 && (
        <div class="bg-[#0d4f33] px-1 pt-2 pb-3">
          <p class="mb-1.5 text-center text-[12px] font-semibold text-white/70">{p.benchLabel ?? 'البنش'}</p>
          <div class="flex justify-center gap-1">
            {p.bench.map((pl) => (
              <Shirt key={pl.id} pl={pl} light />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── التقييم ───────────────────────── */

export const BAND_COLOR: Record<'great' | 'good' | 'ok' | 'poor', [string, string]> = {
  great: ['text-brand', 'var(--color-brand)'],
  good: ['text-brand2', 'var(--color-brand2)'],
  ok: ['text-warn', 'var(--color-warn)'],
  poor: ['text-bad', 'var(--color-bad)'],
};
export const bandText = (score: number) => BAND_COLOR[ratingBand(score)][0];

/** دايرة فيها الرقم من 100 */
export function ScoreRing(p: { score: number; size?: number; stroke?: number; children?: ComponentChildren }) {
  const size = p.size ?? 64;
  const sw = p.stroke ?? Math.max(5, Math.round(size / 14));
  const r = size / 2 - sw;
  const c = 2 * Math.PI * r;
  const [txt, col] = BAND_COLOR[ratingBand(p.score)];
  const big = size >= 100;
  return (
    <div class="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} class="-rotate-90" width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-line2)" stroke-width={sw} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} stroke-width={sw} stroke-linecap="round" stroke-dasharray={`${(c * Math.max(0, Math.min(100, p.score))) / 100} ${c}`} />
      </svg>
      <span class="absolute inset-0 grid place-items-center text-center">
        <span>
          <span class={`block font-bold leading-none ${big ? 'text-5xl' : 'text-xl'} ${txt}`}>{Math.round(p.score)}</span>
          {p.children}
        </span>
      </span>
    </div>
  );
}
