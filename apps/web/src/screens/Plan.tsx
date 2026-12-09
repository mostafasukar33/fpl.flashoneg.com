import { useEffect, useMemo, useState } from 'preact/hooks';
import { money, rangeLabel, type ChipAdvice, type PlanPlayer } from '@fpl/core';
import { sendPlan, usePlan } from '../brain';
import type { OptionView } from '../brainTypes';
import { navigate } from '../router';
import { Btn, cairo, Card, ErrorBox, Name, Note, Range, Skeleton, Updated } from '../ui';

const KIND_AR = { safe: 'آمن', bold: 'جريء', roll: 'خزّن' } as const;
const CHIP_AR: Record<string, string> = { freehit: 'الفري هيت', '3xc': 'التريبل كابتن' };
const x1 = (n: number) => n.toFixed(1);
const pct = (n: number | null) => (n === null ? '-' : `${Math.round(n * 100)}%`);

function useChecklist(gw: number | undefined) {
  const key = `fpl.check.${gw ?? 0}`;
  const [done, setDone] = useState<Record<string, boolean>>(() => JSON.parse(localStorage.getItem(key) ?? '{}'));
  useEffect(() => setDone(JSON.parse(localStorage.getItem(key) ?? '{}')), [key]);
  const toggle = (k: string) => {
    const n = { ...done, [k]: !done[k] };
    setDone(n);
    localStorage.setItem(key, JSON.stringify(n));
  };
  return { done, toggle };
}

function PlayerLine(p: { pl: PlanPlayer | undefined; teams: Record<string, string>; right?: string }) {
  if (!p.pl) return <span>-</span>;
  return (
    <span class="min-w-0">
      <Name>{p.pl.name}</Name> <span class="text-xs text-mute">{p.teams[p.pl.team] ?? ''}</span>
      {p.right && <span class="ms-1 text-xs text-mute">{p.right}</span>}
    </span>
  );
}

export function Plan() {
  const [force, setForce] = useState(0);
  const st = usePlan(force);
  const r = st.result;
  const teams = st.team?.teams ?? {};
  const [kind, setKind] = useState<OptionView['kind'] | null>(null);
  const opt = r ? r.options.find((o) => o.kind === (kind ?? r.recommended)) ?? r.options[0]! : null;
  const pm = useMemo(() => new Map((r?.players ?? []).map((p) => [p.id, p])), [r]);
  const gw = r?.gws[0];
  const { done, toggle } = useChecklist(gw);
  const [sent, setSent] = useState('');

  // الخطة المختارة تتبعت للسيرفر عشان التذكير يمشي عليها
  useEffect(() => {
    if (!opt) return;
    const k = `${gw}:${opt.kind}:${opt.summary.captain.id}:${opt.moves.map((m) => m.in).join(',')}`;
    if (sessionStorage.getItem('fpl.sentPlan') === k) return;
    sendPlan(opt.summary).then((ok) => {
      if (ok) {
        sessionStorage.setItem('fpl.sentPlan', k);
        setSent('اتبعتت للتذكير ✓');
      }
    });
  }, [opt?.kind, r]);

  if (st.error === 'pending')
    return (
      <main class="pt-safe space-y-3 px-4">
        <h1 class="mt-2 text-lg font-bold">خطة الجولة</h1>
        <Note>الموديل بيتجهز لأول مرة (بيقرا كل جولات الموسم). جرّب كمان كام دقيقة.</Note>
      </main>
    );
  if (!r || !opt)
    return (
      <main class="pt-safe space-y-3 px-4">
        <h1 class="mt-2 text-lg font-bold">خطة الجولة</h1>
        {st.error ? <ErrorBox>مش قادر أحسب الخطة: {st.error}</ErrorBox> : <><Note>بحسب الخطة على موبايلك…</Note><Skeleton h="h-40" /><Skeleton h="h-56" /></>}
      </main>
    );

  const next = st.team?.next;
  const cap = opt.lineup.captain;
  const vice = opt.lineup.vice;
  const chipNow = opt.chips.find((c) => c.best?.gw === gw && (c.best?.gain ?? 0) >= (c.chip === '3xc' ? 7 : 8));
  const checklist: { k: string; text: string }[] = [
    ...opt.moves.map((m) => ({ k: `mv:${m.out}:${m.in}`, text: `بيع ${pm.get(m.out)?.name} واشتري ${pm.get(m.in)?.name}` })),
    { k: `c:${cap}`, text: `الكابتن: ${pm.get(cap)?.name}` },
    { k: `v:${vice}`, text: `النايب: ${pm.get(vice)?.name}` },
    { k: `b:${opt.lineup.bench.join(',')}`, text: `البنش بالترتيب: ${opt.lineup.bench.map((id) => pm.get(id)?.name).join('، ')}` },
    ...(chipNow ? [{ k: `chip:${chipNow.chip}`, text: `فعّل ${CHIP_AR[chipNow.chip]}` }] : []),
  ];
  const rows: [string, number[]][] = [
    ['حارس', opt.lineup.xi.filter((id) => pm.get(id)?.pos === 'GKP')],
    ['دفاع', opt.lineup.xi.filter((id) => pm.get(id)?.pos === 'DEF')],
    ['وسط', opt.lineup.xi.filter((id) => pm.get(id)?.pos === 'MID')],
    ['هجوم', opt.lineup.xi.filter((id) => pm.get(id)?.pos === 'FWD')],
  ];

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2 flex items-center justify-between">
        <div>
          <h1 class="text-lg font-bold">خطة الجولة {gw}</h1>
          {next && <p class="text-xs text-mute">الديدلاين {cairo(next.deadline_time)}</p>}
        </div>
        <button class="min-h-11 rounded-xl border border-line bg-card2 px-3 text-sm" onClick={() => navigate('/planner')}>
          المخطط ✏️
        </button>
      </header>

      <div role="tablist" class="grid grid-cols-3 gap-2">
        {r.options.map((o) => {
          const on = o.kind === opt.kind;
          return (
            <button
              key={o.kind}
              role="tab"
              aria-selected={on}
              onClick={() => setKind(o.kind)}
              class={`min-h-14 rounded-2xl border px-2 text-center ${on ? 'border-brand bg-brand/15' : 'border-line bg-card'}`}
            >
              <span class={`block text-[17px] font-semibold ${on ? 'text-brand' : ''}`}>
                {KIND_AR[o.kind]}
                {o.kind === r.recommended && ' ⭐'}
              </span>
              <span class="block text-xs text-mute">{o.kind === 'roll' ? `${o.ftAfter} تبديلات الجاية` : `${o.gain >= 0 ? '+' : ''}${x1(o.gain)} نقطة`}</span>
            </button>
          );
        })}
      </div>

      <Card title={opt.moves.length ? `التبديلات (${opt.moves.length}${opt.hits ? ` · -${opt.hits * 4}` : ' مجانًا'})` : 'التبديلات'}>
        {opt.moves.length ? (
          <ul class="divide-y divide-line">
            {opt.moves.map((m) => {
              const o = pm.get(m.out);
              const i = pm.get(m.in);
              const sum = (p?: PlanPlayer) => (p ? p.xp.reduce((a, b) => a + b, 0) : 0);
              return (
                <li key={`${m.out}-${m.in}`} class="flex items-center justify-between gap-2 py-2.5">
                  <div class="min-w-0 text-[17px]">
                    <div class="text-bad">
                      ⬆️ <PlayerLine pl={o} teams={teams} right={money(st.team?.team.squad.find((s) => s.id === m.out)?.sell ?? o?.price ?? 0)} />
                    </div>
                    <div class="text-brand">
                      ⬇️ <PlayerLine pl={i} teams={teams} right={money(i?.price ?? 0)} />
                    </div>
                    {r.ranges?.[m.in] && (
                      <div class="ps-6">
                        <Range r={r.ranges[m.in]} label={rangeLabel} />
                      </div>
                    )}
                  </div>
                  <span class="shrink-0 rounded-lg bg-brand/10 px-2 py-1 text-sm text-brand">+{x1(sum(i) - sum(o))}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p class="text-sm text-mute">💾 خزّن التبديلة: مفيش تبديل يستاهل أكتر من قيمة التبديلة المجانية الجاية.</p>
        )}
        <p class="mt-2 text-xs text-mute">
          المكسب على 6 جولات (بوزن بيقل) · هيفضلك {opt.ftAfter} {opt.ftAfter === 1 ? 'تبديلة' : 'تبديلات'} الجولة الجاية · البنك بعدها {money(opt.bank)}
        </p>
      </Card>

      <Card title="الكابتن">
        <ul class="divide-y divide-line">
          {opt.captains.map((c, i) => (
            <li key={c.id} class="flex items-center justify-between gap-2 py-2">
              <span class="flex min-w-0 items-center gap-2">
                <span class={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${i === 0 ? 'bg-brand text-bg' : 'bg-card2'}`}>{i === 0 ? 'C' : i === 1 ? 'V' : i + 1}</span>
                <span class="min-w-0">
                  <PlayerLine pl={pm.get(c.id)} teams={teams} />
                  <span class="block">
                    <Range r={c.range} label={rangeLabel} />
                  </span>
                </span>
              </span>
              <span class="flex shrink-0 items-center gap-2 text-sm">
                <span>{x1(c.xp)}</span>
                <span class="text-xs text-mute" title="احتمال 10 نقط أو أكتر">🎯 {pct(c.pHaul)}</span>
                <span class={`rounded-full px-2 py-0.5 text-xs ${c.style === 'safe' ? 'bg-card2 text-mute' : 'bg-warn/15 text-warn'}`}>{c.style === 'safe' ? 'آمن' : 'جريء'}</span>
              </span>
            </li>
          ))}
        </ul>
        <p class="mt-2 text-xs text-mute">
          🎯 = احتمال 10 نقط أو أكتر (قبل ما تتضاعف). "جريء" = ملكيته أقل من 20%. "من كذا لـ كذا" = في 80% من المرات نقطه بتقع في المدى ده
          (اتأكدنا منها على المواسم اللي فاتت). "مضمون" = مدى ضيق، و"مقامرة" = مدى واسع وسقفه عالي.
        </p>
      </Card>

      <Card title={`التشكيلة (${x1(opt.nextPoints)} نقطة متوقعة)`}>
        <div class="space-y-2">
          {rows.map(([label, ids]) => (
            <div key={label} class="flex flex-wrap justify-center gap-1.5">
              {ids.map((id) => {
                const p = pm.get(id);
                return (
                  <span key={id} class="relative rounded-xl bg-card2 px-2.5 py-1.5 text-center text-sm">
                    {(id === cap || id === vice) && (
                      <span class={`absolute -top-2 -end-1.5 grid h-5 w-5 place-items-center rounded-full text-[12px] font-bold ${id === cap ? 'bg-brand text-bg' : 'bg-line'}`}>{id === cap ? 'C' : 'V'}</span>
                    )}
                    <Name>{p?.name ?? ''}</Name>
                    <span class="block text-xs text-mute">{x1(p?.xp[0] ?? 0)}</span>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <p class="mt-3 text-sm text-mute">
          البنش: {opt.lineup.bench.map((id, i) => (
            <span key={id} class="me-2 inline-block">
              {i === 0 ? '🧤' : `${i}.`} <Name>{pm.get(id)?.name ?? ''}</Name>
            </span>
          ))}
        </p>
      </Card>

      <Chips chips={opt.chips} gw={gw!} />

      <Card title="اللي هتعمله في الرسمي">
        <ul class="space-y-1">
          {checklist.map((c) => (
            <li key={c.k}>
              <label class="flex min-h-11 items-center gap-3">
                <input type="checkbox" class="h-5 w-5 accent-[var(--color-brand)]" checked={!!done[c.k]} onChange={() => toggle(c.k)} />
                <span class={done[c.k] ? 'text-mute line-through' : ''}>{c.text}</span>
              </label>
            </li>
          ))}
        </ul>
        <div class="mt-3 grid grid-cols-2 gap-2">
          <a class="grid min-h-11 place-items-center rounded-xl bg-gradient-to-l from-brand to-brand2 font-semibold text-bg" href="https://fantasy.premierleague.com/transfers" target="_blank" rel="noopener">
            نفّذ في الرسمي ↗
          </a>
          <a class="grid min-h-11 place-items-center rounded-xl border border-line bg-card2" href="https://fantasy.premierleague.com/my-team" target="_blank" rel="noopener">
            الكابتن والبنش ↗
          </a>
        </div>
        {sent && <p class="mt-2 text-center text-xs text-brand">{sent}</p>}
      </Card>

      <p class="text-center text-xs text-mute">
        اتحسبت على موبايلك في {r.ms}ms{r.solver?.kind === 'milp' ? ' بالحل الدقيق (MILP)' : ''} · الموديل متعلم لحد الجولة {r.upTo} ·{' '}
        <button class="underline" onClick={() => navigate('/model')}>
          دقة الموديل
        </button>
      </p>
      <Btn kind="ghost" class="w-full" onClick={() => setForce((x) => x + 1)}>
        احسبها تاني
      </Btn>
      <Updated at={st.at} offline={st.offline} />
    </main>
  );
}

function Chips(p: { chips: ChipAdvice[]; gw: number }) {
  if (!p.chips.length) return null;
  const stop = p.chips[0]!.stopEvent;
  return (
    <Card title="الشيبس">
      <div class="space-y-3">
        {p.chips.map((c) => {
          const max = Math.max(1, ...c.perGw.map((x) => x.gain));
          return (
            <div key={c.chip}>
              <div class="flex items-center justify-between">
                <span class="font-semibold">{CHIP_AR[c.chip]}</span>
                <span class="text-sm text-brand">{c.best ? `أحسن جولة: ${c.best.gw} (+${x1(c.best.gain)})` : '-'}</span>
              </div>
              <div class="mt-2 flex items-end gap-1.5" aria-hidden>
                {c.perGw.map((x) => (
                  <div key={x.gw} class="flex flex-1 flex-col items-center gap-1">
                    <div class={`w-full rounded-md ${x.gw === c.best?.gw ? 'bg-brand' : 'bg-line'}`} style={{ height: `${8 + (x.gain / max) * 40}px` }} />
                    <span class="text-[13px] text-mute">{x.gw}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <Note kind="warn">
        الشيبس دي بتضيع بعد ديدلاين الجولة {stop}: {stop - p.gw + 1} {stop - p.gw + 1 === 1 ? 'جولة' : 'جولات'} فاضلين.
      </Note>
    </Card>
  );
}
