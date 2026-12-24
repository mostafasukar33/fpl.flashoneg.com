/**
 * رسمة الملعب الوحيدة في الأبلكيشن: الملعب الأخضر، وتيشيرت بلون كل نادي، والاسم وسطر تحته، والعلامات (الكابتن، والنايب، والتريبل كابتن، ونقطة ضعف، ودخل في التجربة، ومصاب أو مشكوك فيه).
 * بتتستخدم في "تقييمي" (التجربة، D58)، والخطة (D59)، والرئيسية، ولايف (D61: ملعب واحد في كل حتة).
 * التيشيرتات مرسومة عندنا لأن صور FPL ممنوعة بقاعدة الأمان (img-src 'self').
 */
import type { ComponentChildren } from 'preact';

/** لون تيشيرت كل نادي (تقريبي، عشان الملعب يتقري بسرعة). أي نادي مش هنا: رمادي */
const KIT: Record<string, string> = {
  ARS: '#e2231a', AVL: '#7a1e48', BOU: '#d71920', BRE: '#e30613', BHA: '#0057b8', BUR: '#6c1d45', CHE: '#034694', CRY: '#1b458f',
  EVE: '#003399', FUL: '#f5f5f5', IPS: '#3a64a3', LEE: '#f5f5f5', LEI: '#003090', LIV: '#c8102e', MCI: '#6cabdd', MUN: '#da291c',
  NEW: '#241f20', NFO: '#dd0000', SOU: '#d71920', SUN: '#eb172b', TOT: '#f5f5f5', WHU: '#7a263a', WOL: '#fdb913', NOR: '#fff200',
  SHU: '#ee2737', WAT: '#fbee23', MID: '#e11b22', COV: '#5bb6e8', HUL: '#f5a12d', SWA: '#f5f5f5', WBA: '#122f67', STK: '#e03a3e',
};
const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 170;
};

export type Ring = 'warn' | 'brand' | 'sel' | null;

export function Shirt(p: { club: string; ring?: Ring }) {
  const fill = KIT[p.club] ?? '#9aa5b1';
  const stroke = light(fill) ? '#334155' : 'rgba(255,255,255,.55)';
  const ring = p.ring === 'warn' ? 'ring-[3px] ring-warn' : p.ring === 'brand' ? 'ring-[3px] ring-brand' : p.ring === 'sel' ? 'ring-[3px] ring-white animate-pulse' : '';
  return (
    <span class={`grid h-11 w-11 place-items-center rounded-full ${ring}`}>
      <svg viewBox="0 0 40 36" class="h-9 w-10" aria-hidden>
        <path d="M13 2 L5 6 L1 14 L7 17 L9 14 L9 34 L31 34 L31 14 L33 17 L39 14 L35 6 L27 2 C25 6 15 6 13 2 Z" fill={fill} stroke={stroke} stroke-width="1.5" stroke-linejoin="round" />
        <path d="M13 2Q20 13 27 2M2 13l6 3m24 0 6-3" stroke={light(fill) ? '#273046' : '#fff'} stroke-width="2" fill="none"/>
        <path d="M10 14v19h20v-3H13V12Z" fill="#000" opacity=".14"/>
        <path d="M24 10h4v4l-2 1-2-1Z" fill={light(fill) ? '#273046' : '#fff'}/>
        <path d="M12 6 6 9m22-3 6 3" stroke="white" stroke-width="1.5" opacity=".65"/>
      </svg>
    </span>
  );
}

/**
 * لاعب على الملعب. sub: السطر اللي تحت الاسم (النادي والنقط مثلًا)، وsub2: سطر تالت اختياري (السعر).
 * onTap: لو موجود اللاعب زرار (التجربة بتبدّل، والرئيسية بتفتح صفحة اللاعب)، ولو مش موجود عرض بس (الخطة).
 * العلامات: weak (! أصفر) نقطة ضعف، moved (↑ أخضر) داخل، gone (↓ أحمر) خارج،
 * flag: bad (! أحمر) مصاب أو مش هيلعب، warn (? أصفر) مشكوك فيه. triple: الكابتن تريبل (TC). dim: باهت (مالعبش أو مش هيلعب).
 */
export function Spot(p: {
  name: string; club: string; sub: string; sub2?: string; captain?: boolean; vice?: boolean; triple?: boolean; weak?: boolean; moved?: boolean; gone?: boolean; swap?: boolean; sel?: boolean;
  flag?: 'warn' | 'bad'; dim?: boolean; label?: string; onTap?: () => void; tapLabel?: string;
}) {
  const mark = p.sel
    ? null
    : p.weak
      ? ['bg-warn text-black', '!']
      : p.moved
        ? ['bg-brand text-black', '↑']
        : p.gone
          ? ['bg-bad text-white', '↓']
          : p.swap
            ? ['bg-info text-white', '⇄']
            : p.flag === 'bad'
              ? ['bg-bad text-white', '!']
              : p.flag === 'warn'
                ? ['bg-warn text-black', '?']
                : null;
  const body = (
    <>
      <Shirt club={p.club} ring={p.sel ? 'sel' : p.weak ? 'warn' : p.moved ? 'brand' : null} />
      {(p.captain || p.vice) && (
        <span
          class={`absolute top-0 start-[calc(50%+10px)] grid h-5 min-w-5 place-items-center rounded-full px-0.5 font-bold ${p.triple && p.captain ? 'text-[10px]' : 'text-[11px]'} ${p.captain ? 'bg-black text-white' : 'bg-white text-black ring-1 ring-black/40'}`}
        >
          {p.captain ? (p.triple ? 'TC' : 'C') : 'V'}
        </span>
      )}
      {mark && <span class={`absolute top-0 end-[calc(50%+10px)] grid h-5 w-5 place-items-center rounded-full text-[12px] font-bold ${mark[0]}`}>{mark[1]}</span>}
      <span
        dir="ltr"
        class={`mt-0.5 block w-full truncate rounded-t bg-black/75 px-0.5 text-center leading-[18px] text-white ${p.name.length > 11 ? 'text-[10px] tracking-tight' : p.name.length > 9 ? 'text-[11px] tracking-tight' : 'text-[12px]'}`}
      >
        {p.name}
      </span>
      <span class={`block w-full bg-white/90 text-center text-[11px] leading-4 text-black ${p.sub2 ? '' : 'rounded-b'}`}>
        <bdi dir="ltr">{p.sub}</bdi>
      </span>
      {p.sub2 && (
        <span class="block w-full rounded-b bg-white/75 text-center text-[11px] leading-4 text-black">
          <bdi dir={/[\u0600-\u06FF]/.test(p.sub2) ? 'rtl' : 'ltr'}>{p.sub2}</bdi>
        </span>
      )}
    </>
  );
  const cls = `relative flex w-[19%] max-w-[76px] min-w-0 flex-col items-center ${p.dim ? 'opacity-55' : ''}`;
  const top = p.label ? <span class="mb-0.5 text-[11px] leading-4 text-mute">{p.label}</span> : null;
  if (p.onTap)
    return (
      <button type="button" class={`${cls} press`} aria-label={p.tapLabel ?? `بدّل ${p.name}`} onClick={p.onTap}>
        {top}
        {body}
      </button>
    );
  return (
    <div class={cls} role="listitem" aria-label={p.name}>
      {top}
      {body}
    </div>
  );
}

/** الملعب نفسه: صفوف الأساسيين (حارس فوق، وبعده دفاع ووسط وهجوم)، والبنش تحته لو موجود */
export function Pitch(p: { rows: ComponentChildren[][]; bench?: ComponentChildren[]; benchTitle?: string }) {
  return (
    <>
      <div
        class="turf relative mt-3 overflow-hidden rounded-2xl px-1 py-3"
        role="list"
        aria-label="الملعب"
      >
        <div class="pointer-events-none absolute inset-x-[22%] top-[9px] h-14 rounded-b-md border-2 border-t-0 border-white/35" />
        <div class="pointer-events-none absolute inset-x-[22%] bottom-[9px] h-14 rounded-t-md border-2 border-b-0 border-white/35" />
        <div class="pointer-events-none absolute inset-x-[9px] top-1/2 border-t-2 border-white/25" />
        <div class="pointer-events-none absolute h-20 w-20 rounded-full border-2 border-white/25" style={{ left: '50%', top: '50%', transform: 'translate(-50%,-50%)' }} />
        <div class="relative space-y-3">
          {p.rows.map((row, k) => (
            <div key={k} class="flex justify-center gap-1">
              {row}
            </div>
          ))}
        </div>
      </div>
      {p.bench && p.bench.length > 0 && (
        <div class="mt-2 rounded-2xl bg-card2 px-1 pb-2 pt-1" role="list" aria-label="البنش">
          <div class="mb-1 text-center text-xs text-mute">{p.benchTitle ?? 'البنش'}</div>
          <div class="flex items-end justify-center gap-1">{p.bench}</div>
        </div>
      )}
    </>
  );
}
