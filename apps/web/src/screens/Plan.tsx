import { useEffect, useMemo, useState } from 'preact/hooks';
import { bestLineup, CHIP_AR, chipToPlay, ownLineup, pitchRows, leagueCaptain, leagueInsight, leagueStance, money, standingsPages, rangeLabel, transferLeagueLabel, unpackPicks, type ChipAdvice, type ChipPlanItem, type PickRow, type PlanPlayer, type Rival, type SeasonChipPlan } from '@fpl/core';
import { api, cachedGet } from '../api';
import { sendPlan, usePlan } from '../brain';
import type { OptionView } from '../brainTypes';
import { navigate } from '../router';
import { Pitch, Spot } from '../pitch';
import { RecordButton, RecordedBanner } from '../recorded';
import { Btn, cairo, Card, ErrorBox, Name, Note, Range, Skeleton, Updated } from '../ui';

const KIND_AR = { safe: 'آمن', bold: 'جريء', roll: 'خزّن' } as const;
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
  // كارت التشكيلة: تشكيلتك الحقيقية ولا المقترح (D59). بيفتح على تشكيلتك
  const [lineView, setLineView] = useState<'mine' | 'plan'>('mine');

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
  // خطة الموسم (المرحلة 8) هي اللي بتقرر، ولو مش موجودة: الطريقة القديمة (أحسن جولة في الأفق ومكسب كبير)
  // (الشيبة اللي مكسبها صغير ولسه فيه وقت: "استنى"، متتقالش "فعّلها")
  const seasonNow = r.season ? chipToPlay(r.season, gw!) : null;
  const chipNow = r.season ? (seasonNow ? { chip: seasonNow.chip } : null) : opt.chips.find((c) => c.best?.gw === gw && (c.best?.gain ?? 0) >= (c.chip === '3xc' ? 7 : 8));
  // الفري هيت أو الوايلد كارد الجولة دي: الـ 15 بتوعه بدل التبديلات (الفري هيت بيرجّع فريقك بعدها، فتبديلات الجولة دي هتضيع)
  const squadChip = seasonNow && (seasonNow.chip === 'freehit' || seasonNow.chip === 'wildcard') && seasonNow.squad ? seasonNow : null;
  const chipLineup = squadChip ? bestLineup(squadChip.squad!, 0, (id, g) => pm.get(id)?.xp[g] ?? 0, (id) => pm.get(id)?.pos ?? 'MID') : null;
  const checklist: { k: string; text: string }[] = squadChip && chipLineup ? [
    { k: `chip:${squadChip.chip}`, text: `في صفحة التبديلات في الرسمي: دوس "${CHIP_AR[squadChip.chip]}" وحط الـ 15 اللي في كارت "فريق ${CHIP_AR[squadChip.chip]}" فوق` },
    { k: `xi:${chipLineup.xi.join(',')}`, text: `الأساسيين: ${chipLineup.xi.map((id) => pm.get(id)?.name).join('، ')}` },
    { k: `c:${chipLineup.captain}`, text: `الكابتن: ${pm.get(chipLineup.captain)?.name}` },
    { k: `v:${chipLineup.vice}`, text: `النايب: ${pm.get(chipLineup.vice)?.name}` },
    { k: `b:${chipLineup.bench.join(',')}`, text: `الدكة بالترتيب: ${chipLineup.bench.map((id, i) => `${i === 0 ? 'حارس' : i}: ${pm.get(id)?.name}`).join('، ')}` },
    ...(squadChip.chip === 'freehit' && opt.moves.length ? [{ k: 'defer', text: 'متعملش تبديلات الخطة الجولة دي: الفري هيت بيرجّع فريقك بعد الجولة، وتبديلاتك المجانية بتفضل للجولة الجاية' }] : []),
  ] : [
    ...opt.moves.map((m) => ({ k: `mv:${m.out}:${m.in}`, text: `بيع ${pm.get(m.out)?.name} واشتري ${pm.get(m.in)?.name}` })),
    { k: `c:${cap}`, text: `الكابتن: ${pm.get(cap)?.name}` },
    { k: `v:${vice}`, text: `النايب: ${pm.get(vice)?.name}` },
    { k: `b:${opt.lineup.bench.join(',')}`, text: `البنش بالترتيب: ${opt.lineup.bench.map((id) => pm.get(id)?.name).join('، ')}` },
    ...(chipNow ? [{ k: `chip:${chipNow.chip}`, text: `فعّل ${CHIP_AR[chipNow.chip]}` }] : []),
  ];
  // التشكيلة على الملعب (للعرض بس، D58): المقترح بترتيب الفريق بعد التبديلات
  const posOf = (id: number) => pm.get(id)?.pos ?? 'MID';
  const layout = pitchRows([...new Set([...opt.squadAfter, ...opt.lineup.xi, ...opt.lineup.bench])], opt.lineup.xi, opt.lineup.bench, posOf);
  // تشكيلتي (D59): الـ 15 بتوعك بأماكنهم من آخر ديدلاين، والتبديلات المسجلة في نفس مكان اللي خرج
  const me = st.team?.team;
  const own = me ? ownLineup(me.squad) : null;
  const showOwn = lineView === 'mine' && !!own;
  const ownLayout = own ? pitchRows([...own.xi, ...own.bench], own.xi, own.bench, posOf) : null;
  const ownPts = own ? own.xi.reduce((a, id) => a + (pm.get(id)?.xp[0] ?? 0), 0) + (pm.get(own.captain)?.xp[0] ?? 0) : 0;
  const sold = new Set(opt.moves.map((m) => m.out));
  const bought = new Set(opt.moves.map((m) => m.in));
  const mine = (id: number) => me?.squad.find((s) => s.id === id);
  const club = (id: number) => teams[pm.get(id)?.team ?? mine(id)?.team ?? 0] ?? '';
  const spot = (id: number, lu: { captain: number; vice: number }, label?: string) => (
    <Spot
      key={id}
      name={pm.get(id)?.name ?? mine(id)?.name ?? ''}
      club={club(id)}
      sub={`${club(id)} ${x1(pm.get(id)?.xp[0] ?? 0)}`}
      captain={id === lu.captain}
      vice={id === lu.vice}
      moved={!showOwn && bought.has(id)}
      gone={showOwn && sold.has(id)}
      label={label}
    />
  );
  const shown = showOwn && own && ownLayout ? { lu: own, layout: ownLayout } : { lu: opt.lineup, layout };
  const planPts = (
    <>
      {x1(opt.nextPoints)}
      {opt.hits > 0 && (
        <span class="text-xs text-mute">
          {' '}(قبل خصم الـ <bdi dir="ltr">-{opt.hits * 4}</bdi>)
        </span>
      )}
    </>
  );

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

      <RecordedBanner recorded={st.recorded} onChange={() => setForce((f) => f + 1)} />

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

      {squadChip && chipLineup && (
        <SquadChipCard
          chip={squadChip}
          lineup={chipLineup}
          gw={gw!}
          pm={pm}
          teams={teams}
          rec={r.options.find((o) => o.kind === r.recommended) ?? opt}
          budget={(st.team?.team.bank ?? 0) + (st.team?.team.squad ?? []).reduce((a, x) => a + x.sell, 0)}
        />
      )}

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
        <RecordButton team={st.team?.team} moves={opt.moves} onDone={() => setForce((f) => f + 1)} />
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

      <LeaguePlay opt={opt} pm={pm} gw={gw!} teamId={st.team?.team.teamId ?? 0} leagues={leaguesOf(st.team)} />

      <Card title={squadChip?.chip === 'freehit' ? 'التشكيلة لو مش هتعمل فري هيت' : 'التشكيلة'}>
        {own && (
          <div role="tablist" aria-label="التشكيلة" class="mb-2 grid grid-cols-2 gap-2">
            {(['mine', 'plan'] as const).map((k) => {
              const on = (k === 'mine') === showOwn;
              return (
                <button
                  key={k}
                  role="tab"
                  aria-selected={on}
                  onClick={() => setLineView(k)}
                  class={`min-h-11 rounded-xl border text-[15px] font-semibold ${on ? 'border-brand bg-brand/15 text-brand' : 'border-line bg-card2'}`}
                >
                  {k === 'mine' ? 'تشكيلتي' : 'المقترح'}
                </button>
              );
            })}
          </div>
        )}
        <p class="mb-2 text-center text-sm">
          {showOwn ? (
            <>
              تشكيلتك: <span class="font-bold">{x1(ownPts)}</span> نقطة متوقعة <span class="text-mute">· المقترح: {planPts}</span>
            </>
          ) : (
            <>
              المقترح: <span class="font-bold">{planPts}</span> نقطة متوقعة
            </>
          )}
        </p>
        <Pitch
          rows={shown.layout.rows.map((row) => row.map((id) => spot(id, shown.lu)))}
          bench={shown.layout.bench.map((id, i) => spot(id, shown.lu, i === 0 ? '🧤' : String(i)))}
          benchTitle="البنش بالترتيب"
        />
        <p class="mt-2 text-xs text-mute">
          الخطة {shown.layout.formation} · الرقم تحت الاسم = متوقعه في الجولة {gw} · C = الكابتن · V = النايب
          {showOwn && sold.size > 0 && (
            <>
              {' '}· <span class="text-bad">↓</span> = الخطة بتبيعه
            </>
          )}
          {!showOwn && bought.size > 0 && (
            <>
              {' '}· <span class="text-brand">↑</span> = هتشتريه
            </>
          )}
        </p>
        {showOwn && me && (
          <p class="mt-1 text-xs text-mute">
            دي تشكيلتك زي ما كانت في ديدلاين الجولة {me.event}
            {st.recorded ? '، ومعاها تبديلاتك المسجلة في أماكن اللي خرجوا' : ''}. لو غيّرت الكابتن أو البنش في الرسمي بعدها، FPL مش هيورّيهولنا غير بعد ديدلاين الجولة {gw}.
          </p>
        )}
      </Card>

      {r.season ? <SeasonChips plan={r.season} values={r.seasonValues ?? {}} gw={gw!} name={(id) => pm.get(id)?.name ?? String(id)} used={st.team?.team?.chipsUsed ?? []} /> : <Chips chips={opt.chips} gw={gw!} />}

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

function leaguesOf(tv: { team: { leagues: { id: number; name: string; size: number | null; rank: number | null }[] }; followed?: number[] } | null) {
  const ls = tv?.team.leagues ?? [];
  return ls.filter((l) => (tv?.followed?.length ? tv.followed.includes(l.id) : (l.size ?? 0) <= 100));
}

interface LeagueResp {
  gw: number;
  ready: boolean;
  rivals: (Omit<Rival, 'picks'> & { picks: PickRow[] })[];
}

const MODE_AR = { lead: 'انت متقدم: المساعد بيميل للأمان', chase: 'انت بتطارد: المساعد بيميل للديفرنشال', mid: 'انت قريب من الأول: المساعد بيمشي على المتوقع' } as const;

/**
 * اللعب على الدوري (المرحلة 8، D38): ترتيبك من جدول الدوري دلوقتي، والملكية الفعلية (EO) من تشكيلات منافسينك في آخر ديدلاين.
 * الكابتن: متقدم ← اللي معظمهم ماسكينه، بتطارد ← اللي سقفه عالي ومحدش ماسكه. ومعاه الحسبة.
 */
function LeaguePlay(p: { opt: OptionView; pm: Map<number, PlanPlayer>; gw: number; teamId: number; leagues: { id: number; name: string; size: number | null; rank: number | null }[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const id = sel ?? p.leagues[0]?.id ?? null;
  const [data, setData] = useState<{ rows: { entry: number; total: number; rank: number }[]; league: LeagueResp | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    setData(null);
    Promise.all([
      // الصفحة الأولى، وصفحتك لو ترتيبك بعد الـ 50 (المرحلة 9)
      Promise.all(
        standingsPages(p.leagues.find((l) => l.id === id)?.rank).map((pg) =>
          cachedGet<{ standings: { results: { entry: number; total: number; rank: number }[] } }>(`/api/fpl/leagues-classic/${id}/standings/${pg > 1 ? `?page_standings=${pg}` : ''}`),
        ),
      ).then((rs) => {
        const seen = new Set<number>();
        return rs.flatMap((r) => r.data.standings.results).filter((x) => !seen.has(x.entry) && seen.add(x.entry)).map((x) => ({ entry: x.entry, total: x.total, rank: x.rank }));
      }),
      api<LeagueResp>('GET', `/api/league?id=${id}`).catch(() => null),
    ])
      .then(([rows, league]) => setData({ rows, league }))
      .catch(() => setData({ rows: [], league: null }));
  }, [id]);
  const calc = useMemo(() => {
    if (!data) return null;
    const stance = leagueStance(data.rows, p.teamId, p.gw);
    if (!stance) return null;
    const rivals = (data.league?.ready ? data.league.rivals : []).map((r) => ({ ...r, picks: unpackPicks(r.picks) }));
    const me = rivals.find((r) => r.entry === p.teamId) ?? null;
    const others = rivals.filter((r) => r.entry !== p.teamId);
    if (!others.length) return { stance, cap: null, ins: null };
    const ins = leagueInsight(others, me, data.league!.gw);
    const myMult = new Map(p.opt.lineup.xi.map((x) => [x, 1]));
    const cap = leagueCaptain(p.opt.captains.map((c) => ({ id: c.id, xp: c.xp, hi: c.range?.[1] ?? null })), ins.eo, stance.mode, myMult);
    return { stance, cap, ins };
  }, [data, p.opt, p.teamId, p.gw]);
  if (!p.leagues.length) return null;
  const nm = (x: number) => p.pm.get(x)?.name ?? `#${x}`;
  const squad = new Set(p.opt.squadAfter);
  return (
    <Card title="اللعب على الدوري">
      {p.leagues.length > 1 && (
        <div class="mb-2 flex gap-1.5 overflow-x-auto pb-1">
          {p.leagues.map((l) => (
            <button key={l.id} onClick={() => setSel(l.id)} class={`min-h-11 shrink-0 rounded-xl border px-3 text-sm ${l.id === id ? 'border-brand bg-brand/15 text-brand' : 'border-line bg-card'}`}>
              <Name>{l.name}</Name>
            </button>
          ))}
        </div>
      )}
      {!data && <Skeleton h="h-24" />}
      {data && !calc && <p class="text-sm text-mute">مش لاقي ترتيبك في الدوري ده.</p>}
      {calc && (
        <div class="space-y-2">
          <p class="font-semibold">{MODE_AR[calc.stance.mode]}</p>
          <p class="text-sm text-mute">
            ترتيبك {calc.stance.rank} من {p.leagues.find((l) => l.id === id)?.size ?? calc.stance.members}
            {calc.stance.ahead !== null ? ` · متقدم على التاني بـ ${calc.stance.ahead} نقطة` : ` · متأخر عن الأول بـ ${calc.stance.behind} نقطة`} · فاضل {calc.stance.gwsLeft} جولة
          </p>
          {!calc.cap && <Note>تشكيلات منافسينك بتتحمل بعد الديدلاين بحوالي 45 دقيقة. الحسبة هتظهر بعدها.</Note>}
          {calc.cap && (
            <>
              <div class="rounded-xl bg-card2 p-3 text-sm">
                <p>
                  الكابتن للدوري: <span class="font-semibold">{nm(calc.cap.pick.id)}</span>{' '}
                  {calc.cap.pick.label === 'protect' ? '🛡️ ده بيحميك' : calc.cap.pick.label === 'close' ? '🚀 ده بيقرّبك' : ''}
                </p>
                <p class="mt-1 text-mute">
                  منافسينك ماسكينه بـ EO {x1(calc.cap.pick.eo)}. لو جاب {calc.cap.pick.hi} وانت كابتنه، بتكسب على متوسطهم {x1(calc.cap.pick.swingIfCaptain)} نقطة.
                </p>
                {calc.cap.pick.id === calc.cap.best.id && calc.stance.mode === 'chase' && (
                  <p class="mt-1 text-mute">مفيش ديفرنشال قريب منه في المتوقع (لحد 0.8 نقطة) وفي السقف، فالأعلى في المتوقع هو الأحسن حتى وانت بتطارد.</p>
                )}
                {calc.cap.pick.id === calc.cap.best.id && calc.stance.mode === 'lead' && calc.cap.pick.label !== 'protect' && (
                  <p class="mt-1 text-mute">مفيش كابتن منافسينك ماسكينه أكتر وقريب منه في المتوقع (لحد 0.6 نقطة).</p>
                )}
                {calc.cap.pick.id !== calc.cap.best.id && (
                  <p class="mt-1 text-mute">
                    بدل {nm(calc.cap.best.id)} (الأعلى في المتوقع): بتتنازل عن {x1(calc.cap.cost)} نقطة متوقعة.
                    {calc.cap.best.swingIfNot < 0 ? ` ولو ${nm(calc.cap.best.id)} جاب ${calc.cap.best.hi}، بتخسر ${x1(-calc.cap.best.swingIfNot)} على متوسطهم.` : ''}
                  </p>
                )}
              </div>
              {p.opt.moves.length > 0 && (
                <ul class="text-sm">
                  {p.opt.moves.map((m) => {
                    const t = transferLeagueLabel(m.in, calc.ins!.eo);
                    return (
                      <li key={m.in}>
                        {nm(m.in)}: {t.label === 'protect' ? '🛡️ بيحميك' : t.label === 'close' ? '🚀 بيقرّبك' : 'عادي'} <span class="text-mute">(EO عندهم {x1(t.eo)})</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {calc.ins!.threats.filter((x) => !squad.has(x.id)).length > 0 && (
                <p class="text-sm text-mute">
                  ⚠️ عندهم ومش عندك: {calc.ins!.threats.filter((x) => !squad.has(x.id)).slice(0, 3).map((x) => `${nm(x.id)} (${x1(x.eo)})`).join('، ')}
                </p>
              )}
            </>
          )}
        </div>
      )}
      <p class="mt-2 text-xs text-mute">EO = متوسط مضاعف اللاعب عند منافسينك (الكابتن 2). لو جاب نقط: انت بتكسب (مضاعفك − EO) × نقطه.</p>
    </Card>
  );
}

/** خطة الشيبس للموسم كله (المرحلة 8): كل شيبة في أنهي جولة، وبكام، وقدام أحسن جولة تانية */
function SeasonChips(p: { plan: SeasonChipPlan; values: Record<string, { gw: number; gain: number; exact: boolean }[]>; gw: number; name: (id: number) => string; used: { name: string; event: number }[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!p.plan.items.length) return null;
  const firstHalf = p.plan.items.filter((it) => it.stopEvent < 20);
  const lastStop = firstHalf.length ? Math.min(...firstHalf.map((it) => it.stopEvent)) : null;
  const halves: [string, ChipPlanItem[], { name: string; event: number }[]][] = [
    ['النص الأول (لحد الجولة 19)', firstHalf, p.used.filter((u) => u.event < 20)],
    ['النص التاني (من الجولة 20): FPL بتديك الأربع شيبس من جديد', p.plan.items.filter((it) => it.stopEvent >= 20), p.used.filter((u) => u.event >= 20)],
  ];
  return (
    <Card title="خطة الشيبس للموسم">
      {halves.map(([title, items, used]) => (items.length > 0 || used.length > 0) && (
      <div key={title} class="mb-3 last:mb-0">
      <h3 class="mb-2 text-sm font-bold text-mute">{title}</h3>
      {used.length > 0 && (
        <p class="mb-2 text-sm">
          ✅ لعبت: {used.map((u) => `${CHIP_AR[u.name] ?? u.name} (الجولة ${u.event})`).join('، ')}
        </p>
      )}
      {items.length === 0 && <p class="text-sm text-mute">مفيش شيبس فاضلة في النص ده.</p>}
      <ul class="space-y-3">
        {items.map((it) => {
          const key = `${it.chip}:${it.stopEvent}`;
          const vals = p.values[it.chip]?.filter((v) => v.gw <= it.stopEvent && v.gw >= it.startEvent) ?? [];
          const max = Math.max(1, ...vals.map((v) => v.gain));
          const diff = it.alt ? it.gain - it.alt.gain : null;
          return (
            <li key={key}>
              <button class="flex w-full min-h-11 items-center justify-between text-start" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}>
                <span>
                  <span class="font-semibold">{CHIP_AR[it.chip]}</span>
                </span>
                <span class={`text-sm ${it.gw === p.gw && !it.wait && !it.open ? 'font-bold text-brand' : ''}`}>
                  {it.open ? 'لسه بدري' : it.wait ? 'استنى' : it.gw === p.gw ? 'الجولة دي' : `الجولة ${it.gw}`}
                  {!it.open && !it.wait && ` · +${x1(it.gain)}`}
                  {!it.exact && !it.open && !it.wait && <span class="ms-1 text-xs text-mute">(تقدير)</span>}
                </span>
              </button>
              {it.wait && (
                <p class="text-xs text-mute">
                  أحسن جولة ليها لحد دلوقتي ({it.gw}) هتجيب +{x1(it.gain)} بس، وده قليل. استناها لجولة فيها دبل أو بلانك، ولو مجاش هقولك تلعبها قبل الجولة {it.stopEvent} ما تخلص.
                </p>
              )}
              {it.chip === '3xc' && it.captain && !it.open && !it.wait && (
                <p class="text-sm text-mute">
                  على {p.name(it.captain.id)} ({x1(it.captain.xp)})
                  {it.captain.p15 !== null && ` · احتمال 15 نقطة أو أكتر ${Math.round(it.captain.p15 * 100)}%`}
                  {it.captain.range && ` · المدى ${it.captain.range[0]}–${it.captain.range[1]}`}
                </p>
              )}
              {it.afterWc && !it.open && !it.wait && <p class="text-xs text-mute">على فريق الوايلد كارد: الوايلد كارد بيجيب بنش قوي عشان البنش بوست ده.</p>}
              {it.open && <p class="text-xs text-mute">مفيش دبل أو بلانك معروف لسه في مداها، فالجولات شبه بعض. هتتحدد لما الماتشات تتعرف.</p>}
              {!it.open && !it.wait && diff !== null && it.alt && (
                <p class="text-xs text-mute">
                  {diff >= 0.05 ? `أحسن من الجولة ${it.alt.gw} بـ ${x1(diff)} نقطة` : `زي الجولة ${it.alt.gw} تقريبًا`}
                </p>
              )}
              {open === key && (
                <div class="mt-2">
                  <div class="flex items-end gap-1" aria-hidden>
                    {vals.map((v) => (
                      <div key={v.gw} class="flex flex-1 flex-col items-center gap-1">
                        <div class={`w-full rounded-md ${v.gw === it.gw ? 'bg-brand' : v.exact ? 'bg-line' : 'bg-line/50'}`} style={{ height: `${6 + (Math.max(0, v.gain) / max) * 40}px` }} />
                        <span class="text-[11px] text-mute">{v.gw}</span>
                      </div>
                    ))}
                  </div>
                  {it.squad && it.gw === p.gw && <p class="mt-2 text-sm">الـ 15: {it.squad.map(p.name).join('، ')}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      </div>
      ))}
      <p class="mt-2 text-xs text-mute">الجولات الـ 6 الجاية من التوقعات نفسها، والأبعد تقدير من الدبل والبلانك. اتحسبت على فريقك الحالي.</p>
      {lastStop !== null && lastStop - p.gw <= 4 && (
        <Note kind="warn">
          شيبس النص الأول بتضيع بعد ديدلاين الجولة {lastStop}: {lastStop - p.gw + 1} {lastStop - p.gw + 1 === 1 ? 'جولة' : 'جولات'} فاضلين.
        </Note>
      )}
    </Card>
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

/** فريق الفري هيت (أو الوايلد كارد) على الملعب (D58)، والدكة بالترتيب، ومقارنته بالتبديلات العادية بالأرقام */
function SquadChipCard(p: {
  chip: ChipPlanItem;
  lineup: { xi: number[]; bench: number[]; captain: number; vice: number; points: number };
  gw: number;
  pm: Map<number, PlanPlayer>;
  teams: Record<string, string>;
  rec: OptionView;
  budget: number;
}) {
  const { chip, lineup, pm, teams } = p;
  const name = CHIP_AR[chip.chip];
  const xp = (id: number) => pm.get(id)?.xp[0] ?? 0;
  const cost = chip.squad!.reduce((a, id) => a + (pm.get(id)?.price ?? 0), 0);
  // المقارنة على الجولة دي: نفس الحسبة اللي خطة الموسم اختارت بيها
  const viaMoves = p.rec.nextPoints - 4 * p.rec.hits;
  const viaChip = lineup.points;
  const diff = viaChip - viaMoves;
  const alt = chip.alt;
  const fh = chip.chip === 'freehit';
  const better = alt ? diff - alt.gain : diff;
  return (
    <>
      <Card title={`فريق ${name} (الجولة ${p.gw})`}>
        <Pitch
          rows={pitchRows(chip.squad!, lineup.xi, lineup.bench, (id) => pm.get(id)?.pos ?? 'MID').rows.map((row) =>
            row.map((id) => {
              const pl = pm.get(id);
              const c = teams[pl?.team ?? 0] ?? '';
              return <Spot key={id} name={pl?.name ?? ''} club={c} sub={`${c} ${x1(xp(id))}`} sub2={`£${money(pl?.price ?? 0)}`} captain={id === lineup.captain} vice={id === lineup.vice} />;
            }),
          )}
        />
        <div class="mt-3 rounded-xl border border-line p-2.5">
          <p class="mb-1 text-sm font-semibold">الدكة (بالترتيب ده بالظبط)</p>
          <ol class="space-y-1 text-sm">
            {lineup.bench.map((id, i) => {
              const pl = pm.get(id);
              return (
                <li key={id} class="flex justify-between gap-2">
                  <span>
                    {i === 0 ? '🧤 حارس الدكة' : `${i}. البديل ${['الأول', 'التاني', 'التالت'][i - 1]}`}: <Name>{pl?.name ?? ''}</Name>{' '}
                    <span class="text-xs text-mute">{teams[pl?.team ?? 0] ?? ''} · {money(pl?.price ?? 0)}</span>
                  </span>
                  <span class="text-xs text-mute">{x1(xp(id))}</span>
                </li>
              );
            })}
          </ol>
        </div>
        <p class="mt-2 text-xs text-mute">
          تمن الـ 15: {money(cost)} من فلوسك {money(p.budget)} (فلوس بيع فريقك + البنك). الكابتن C والنايب V.
        </p>
      </Card>

      <Card title={`${name} ولا التبديلات المجانية؟`}>
        <table class="w-full text-sm">
          <tbody>
            <tr class="border-b border-line">
              <td class="py-2">بالتبديلات المجانية ({p.rec.moves.length ? `${p.rec.moves.length === 1 ? 'تبديلة واحدة' : p.rec.moves.length === 2 ? 'تبديلتين' : `${p.rec.moves.length} تبديلات`}${p.rec.hits ? ` و-${p.rec.hits * 4}` : ''}` : 'من غير تبديل'})</td>
              <td class="py-2 text-end font-semibold">{x1(viaMoves)} نقطة</td>
            </tr>
            <tr class="border-b border-line">
              <td class="py-2">ب{name}</td>
              <td class="py-2 text-end font-semibold">{x1(viaChip)} نقطة</td>
            </tr>
            <tr>
              <td class="py-2">الفرق الجولة دي</td>
              <td class={`py-2 text-end font-bold ${diff > 0 ? 'text-brand' : ''}`}>{diff >= 0 ? '+' : ''}{x1(diff)}</td>
            </tr>
          </tbody>
        </table>
        <ul class="mt-2 space-y-1.5 text-sm">
          {fh && (
            <li>
              • الفري هيت للجولة دي بس. بعدها فريقك بيرجع زي ما هو، وتبديلاتك المجانية مش بتضيع. يعني التبديلات المقترحة مش هتروح عليك: هتعملها الجولة الجاية بدل دي.
            </li>
          )}
          {alt ? (
            <li>
              • لو أجّلته، أحسن جولة تانية ليه هي الجولة {alt.gw}، ومكسبه هناك حوالي +{x1(alt.gain)} بس.
            </li>
          ) : (
            <li>• مفيش جولة تانية قبل ما يضيع (الجولة {chip.stopEvent}) هيجيب فيها أكتر من كده.</li>
          )}
          <li class="font-semibold">
            {better > 0
              ? `👈 الأحسن تلعب ${name} الجولة دي: هتكسب حوالي +${x1(diff)} نقطة متوقعة، وده أكتر من أي جولة تانية بـ ${x1(better)}.`
              : `👈 الفرق قريب من الصفر، فتلعبه الجولة دي أو تستنى مش هيفرق كتير.`}
          </li>
          {fh && better > 0 && diff < 3 && (
            <li class="text-mute">
              • الفرق مش كبير (أقل من 3 نقط). لو عاوز تستناه لجولة فيها بلانك أو دبل، المساعد مش شايف واحدة قبل الجولة {chip.stopEvent}، وهو بيضيع بعد ديدلاينها.
            </li>
          )}
        </ul>
      </Card>
    </>
  );
}
