import { Deadline } from './Deadline';
import { CaptainOdds, PlanReview, SaleCheck } from './PlanReview';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { bestLineup, CHIP_AR, chipToPlay, lineupDiff, ownLineup, pitchRows, leagueCaptain, leagueInsight, leagueStance, money, standingsPages, rangeLabel, transferLeagueLabel, unpackPicks, type ChipAdvice, type ChipPlanItem, type PickRow, type PlanPlayer, type Rival, type SeasonChipPlan } from '@fpl/core';
import { api, cachedGet } from '../api';
import { sendPlan, usePlan } from '../brain';
import type { OptionView } from '../brainTypes';
import { navigate } from '../router';
import { Pitch, Spot } from '../pitch';
import { RecordButton, RecordedBanner } from '../recorded';
import { Badge, Btn, cairo, CapBadge, Card, Check, ErrorBox, Fold, HeaderBtn, Help, Icon, IconTile, LinkBtn, Money, Name, Note, Page, PageHeader, PageSkeleton, Pill, Range, Row, ScrollRow, Segmented, Signed, Skeleton, Stat, Stats, SubHead, TeamTag, Updated } from '../ui';

const KIND_AR = { safe: 'بدون خصم', bold: 'جريء', roll: 'خزّن' } as const;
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

function PlayerLine(p: { pl: PlanPlayer | undefined; teams: Record<string, string>; strike?: boolean }) {
  if (!p.pl) return <span>-</span>;
  return (
    <span class="flex min-w-0 items-center gap-1.5">
      <span class={`truncate font-semibold ${p.strike ? 'text-mute' : ''}`}>
        <Name>{p.pl.name}</Name>
      </span>
      <TeamTag>{p.teams[p.pl.team] ?? ''}</TeamTag>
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
  // كارت التشكيلة: تشكيلتك الحقيقية ولا المقترح (D60). بيفتح على تشكيلتك
  const [lineView, setLineView] = useState<'mine' | 'plan'>('mine');
  const [capAll, setCapAll] = useState(false);

  // الخطة المختارة تتبعت للسيرفر عشان التذكير يمشي عليها
  // ومعاها التبديلات اللي سجلتها: لو فيه، الخطة محسوبة بعدها، فما تمسحش الخطة اللي قبلها في السجل (D66)
  // وبتستنى الحساب يخلص: الخطة اللي بتظهر الأول من ذاكرة الموبايل لسه ما اتربطتش بتبديلاتك المتسجلة
  useEffect(() => {
    if (!opt || st.loading || st.error) return;
    const done = (st.recorded?.moves ?? []).map((m) => ({ out: m.out, in: m.in }));
    const k = `${gw}:${opt.kind}:${opt.summary.captain.id}:${opt.moves.map((m) => m.in).join(',')}:${done.map((m) => m.in).join(',')}`;
    if (sessionStorage.getItem('fpl.sentPlan') === k) return;
    sendPlan({ ...opt.summary, done }).then((ok) => {
      if (ok) {
        sessionStorage.setItem('fpl.sentPlan', k);
        setSent('اتسجلت عشان التذكير');
      }
    });
  }, [opt?.kind, r, st.loading]);

  if (st.error === 'pending')
    return (
      <Page>
        <PageHeader title="خطة الجولة" />
        <Note>الموديل بيتجهز لأول مرة (بيقرأ كل جولات الموسم). جرّب تاني بعد دقايق.</Note>
      </Page>
    );
  if (!r || !opt)
    return st.error ? (
      <Page>
        <PageHeader title="خطة الجولة" />
        <ErrorBox onRetry={() => setForce((f) => f + 1)}>حصلت مشكلة في حساب الخطة: {st.error}</ErrorBox>
      </Page>
    ) : (
      <PageSkeleton title="خطة الجولة" note="جاري حساب الخطة على موبايلك…" />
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
  // الفرق بين تشكيلتك والمقترح (D65): مين يدخل أساسي مكان مين، بعد التبديلات المقترحة (كل داخل مكان اللي خرج)
  const myTeam = st.team?.team;
  const ownAfter = myTeam ? ownLineup(myTeam.squad, new Map(opt.moves.map((m) => [m.out, m.in]))) : null;
  const ldiff = ownAfter ? lineupDiff(ownAfter, opt.lineup, (id) => pm.get(id)?.pos ?? 'MID') : null;
  const nm = (id: number) => pm.get(id)?.name ?? myTeam?.squad.find((s) => s.id === id)?.name ?? '';
  const swapIds = new Set((ldiff?.swaps ?? []).flatMap((s) => [s.start, s.sit]));
  const checklist: { k: string; text: string }[] = squadChip && chipLineup ? [
    { k: `chip:${squadChip.chip}`, text: `في صفحة التبديلات في FPL: اضغط "${CHIP_AR[squadChip.chip]}" واختار الـ 15 لاعب اللي في كارت "فريق ${CHIP_AR[squadChip.chip]}"` },
    { k: `xi:${chipLineup.xi.join(',')}`, text: `الأساسيين: ${chipLineup.xi.map((id) => pm.get(id)?.name).join('، ')}` },
    { k: `c:${chipLineup.captain}`, text: `الكابتن: ${pm.get(chipLineup.captain)?.name}` },
    { k: `v:${chipLineup.vice}`, text: `النايب: ${pm.get(chipLineup.vice)?.name}` },
    { k: `b:${chipLineup.bench.join(',')}`, text: `البنش بالترتيب: ${chipLineup.bench.map((id, i) => `${i === 0 ? 'حارس' : i}: ${pm.get(id)?.name}`).join('، ')}` },
    ...(squadChip.chip === 'freehit' && opt.moves.length ? [{ k: 'defer', text: 'متعملش تبديلات الخطة الجولة دي: الفري هيت بيرجّع فريقك بعد الجولة، وتبديلاتك المجانية بتفضل للجولة الجاية' }] : []),
  ] : [
    ...opt.moves.map((m) => ({ k: `mv:${m.out}:${m.in}`, text: `بيع ${pm.get(m.out)?.name} واشتري ${pm.get(m.in)?.name}` })),
    ...(ldiff?.swaps ?? []).map((s) => ({ k: `sw:${s.start}:${s.sit}`, text: `دخّل ${nm(s.start)} أساسي مكان ${nm(s.sit)} (يقعد على الدكة)` })),
    { k: `c:${cap}`, text: `الكابتن: ${pm.get(cap)?.name}` },
    { k: `v:${vice}`, text: `النايب: ${pm.get(vice)?.name}` },
    { k: `b:${opt.lineup.bench.join(',')}`, text: `البنش بالترتيب: ${opt.lineup.bench.map((id) => pm.get(id)?.name).join('، ')}` },
    ...(chipNow ? [{ k: `chip:${chipNow.chip}`, text: `فعّل ${CHIP_AR[chipNow.chip]}` }] : []),
  ];
  // التشكيلة على الملعب (للعرض بس، D59): المقترح بترتيب الفريق بعد التبديلات
  const posOf = (id: number) => pm.get(id)?.pos ?? 'MID';
  const layout = pitchRows([...new Set([...opt.squadAfter, ...opt.lineup.xi, ...opt.lineup.bench])], opt.lineup.xi, opt.lineup.bench, posOf);
  // تشكيلتي (D60): الـ 15 بتوعك بأماكنهم من آخر ديدلاين، والتبديلات المسجلة في نفس مكان اللي خرج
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
      swap={swapIds.has(id)}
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
  const nextXp = (p?: PlanPlayer) => p?.xp[0] ?? 0;

  return (
    <Page>
      <PageHeader
        title={`خطة الجولة ${gw}`}
        sub={next ? `الديدلاين ${cairo(next.deadline_time)}` : undefined}
        actions={
          <HeaderBtn icon="sliders" onClick={() => navigate('/planner')}>
            المخطط
          </HeaderBtn>
        }
      />

      <RecordedBanner recorded={st.recorded} onChange={() => setForce((f) => f + 1)} />

      <Segmented
        value={opt.kind}
        onChange={(k) => setKind(k)}
        options={r.options.map((o) => ({
          value: o.kind,
          label: (
            <span class="inline-flex items-center gap-1">
              {KIND_AR[o.kind]}
              {o.kind === r.recommended && <Icon name="star" class="h-3.5 w-3.5 text-warn" fill stroke={0} />}
            </span>
          ),
          sub: o.kind === 'roll' ? `${o.ftAfter} للجولة الجاية` : <bdi class="ltr">{`${o.gain >= 0 ? '+' : '−'}${x1(Math.abs(o.gain))}`}</bdi>,
        }))}
      />

      {!squadChip && !st.loading && myTeam && next && next.id === gw && <Deadline r={r} opt={opt} team={myTeam} deadline={Date.parse(next.deadline_time)} />}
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


      <Card
        title="التبديلات"
        sub={opt.moves.length ? `${opt.moves.length === 1 ? 'تبديلة واحدة' : `${opt.moves.length} تبديلات`}${opt.hits ? ` · خصم -${opt.hits * 4}` : ' · مجانًا'}` : undefined}
      >
        {opt.moves.length ? (
          <ul class="-mt-1 divide-y divide-line">
            {opt.moves.map((m) => {
              const o = pm.get(m.out);
              const i = pm.get(m.in);
              return (
                <li key={`${m.out}-${m.in}`} class="flex items-center gap-3 py-3">
                  <div class="min-w-0 flex-1 space-y-1.5">
                    <div class="flex items-center gap-2">
                      <span class="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-bad/12 text-bad">
                        <Icon name="up" class="h-3.5 w-3.5" stroke={2.6} />
                      </span>
                      <PlayerLine pl={o} teams={teams} strike />
                      <Money v={st.team?.team.squad.find((s) => s.id === m.out)?.sell ?? o?.price ?? 0} class="ms-auto shrink-0 text-xs text-mute" />
                    </div>
                    <div class="flex items-center gap-2">
                      <span class="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/12 text-brand">
                        <Icon name="dn" class="h-3.5 w-3.5" stroke={2.6} />
                      </span>
                      <PlayerLine pl={i} teams={teams} />
                      <Money v={i?.price ?? 0} class="ms-auto shrink-0 text-xs text-mute" />
                    </div>
                    <SaleCheck s={r.comparison?.signals[m.out]} buy={r.comparison?.signals[m.in]} teams={teams}/>
                    {r.ranges?.[m.in] && (
                      <div class="ps-8">
                        <Range r={r.ranges[m.in]} label={rangeLabel} />
                      </div>
                    )}
                  </div>
                  <div class="w-14 shrink-0 rounded-xl bg-card2 py-1.5 text-center">
                    <div class="font-bold text-brand">
                      <Signed v={nextXp(i) - nextXp(o)} tone />
                    </div>
                    <div class="text-[11px] text-mute">نقطة</div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <Row class="!px-0" icon={<IconTile icon="save" tone="info" />} title={<span class="font-semibold">خزّن التبديلة</span>} sub="مفيش تبديلة تستحق أكتر من إنك تحتفظ بيها للجولة الجاية" />
        )}
        <Stats class="mt-2">
          <Stat label="الجولة الجاية" value={`${opt.ftAfter} ${opt.ftAfter === 1 ? 'تبديلة' : 'تبديلات'}`} sub="مجانية" />
          <Stat label="البنك بعدها" value={<Money v={opt.bank} />} />
        </Stats>
        <RecordButton team={st.team?.team} moves={opt.moves} onDone={() => setForce((f) => f + 1)} />
        <Help>
          <p>الرقم جنب كل تبديلة هو فرق توقع اللاعبَين الجولة دي قبل الخصم. تأثير الدكة والكابتن والخصم ظاهر في مقارنة الخطط. الرقم تحت اختيارات الخطة فوق محسوب على الجولات الجاية بوزن أقل للبعيدة.</p>
          <p>"من كذا لـ كذا" = في 80% من المرات نقط اللاعب بتقع في المدى ده. "مدى ضيق" = تفاوت أقل، و"مقامرة" = مدى واسع وسقفه عالي.</p>
        </Help>
      </Card>

      <PlanReview r={r} opt={opt} teams={teams} />
      <Fold id="captain-options" title="الكابتن والنايب" sub={opt.captains.slice(0, 2).map(c => pm.get(c.id)?.name).join(' · ')}>
        <ul class="divide-y divide-line border-t border-line">
          {opt.captains.slice(0, capAll ? undefined : 3).map((c, i) => (
            <li key={c.id} class="flex items-center gap-3 px-4 py-2.5">
              {i < 2 ? <CapBadge v={i === 0 ? 'C' : 'V'} class="!h-7 !min-w-7 !text-xs" /> : <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-card2 text-xs font-bold text-mute">{i + 1}</span>}
              <div class="min-w-0 flex-1">
                <PlayerLine pl={pm.get(c.id)} teams={teams} />
                <Range r={c.range} label={rangeLabel} />
                <CaptainOdds s={r.comparison?.signals[c.id]} />
              </div>
              <div class="shrink-0 text-end">
                <div class="text-lg font-bold leading-tight">{x1(c.xp)}</div>
                <div class="flex items-center justify-end gap-1 text-xs text-mute" title="احتمال 10 نقط أو أكتر">
                  {c.style !== 'safe' && <Badge tone="warn" class="!leading-5">جريء</Badge>}
                  {!r.comparison?.signals[c.id] && <><Icon name="target" class="h-3.5 w-3.5" />{pct(c.pHaul)}</>}
                </div>
              </div>
            </li>
          ))}
        </ul>
        <div class="px-4 pb-3">
          {opt.captains.length > 3 && (
            <button type="button" class="press mt-1 inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-brand" onClick={() => setCapAll(!capAll)} aria-expanded={capAll}>
              {capAll ? 'أقل' : `اعرض الباقي (${opt.captains.length - 3})`}
              <Icon name="down" class={`h-4 w-4 transition-transform ${capAll ? 'rotate-180' : ''}`} />
            </button>
          )}
          <Help>
            <p>الرقم الكبير = النقط المتوقعة (قبل ما تتضاعف).</p>
            <p>علامة الهدف = احتمال 10 نقط أو أكتر.</p>
            <p>"جريء" = نسبة امتلاكه أقل من 20%.</p>
            <p>"من كذا لـ كذا" = في 80% من المرات نقطه بتقع في المدى ده (اتأكدنا منها على المواسم اللي فاتت).</p>
          </Help>
        </div>
      </Fold>

      <Card title={squadChip?.chip === 'freehit' ? 'التشكيلة لو مش هتعمل فري هيت' : 'التشكيلة'}>
        {own && (
          <Segmented
            class="mb-2"
            value={showOwn ? 'mine' : 'plan'}
            onChange={(k) => setLineView(k)}
            options={[
              { value: 'mine' as const, label: 'تشكيلتي' },
              { value: 'plan' as const, label: 'المقترح' },
            ]}
          />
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
        {ldiff && (ldiff.swaps.length > 0 || ldiff.captain || ldiff.vice || ldiff.bench) ? (
          <Note class="mb-2">
            <p class="font-semibold text-ink">عشان تشكيلتك تبقى زي المقترح{opt.moves.length ? ' (بعد التبديلات)' : ''}:</p>
            <ul class="mt-1 space-y-1">
              {ldiff.swaps.map((s) => (
                <li key={`sw${s.start}`}>
                  <span class="text-info">⇄</span> دخّل <Name>{nm(s.start)}</Name> أساسي مكان <Name>{nm(s.sit)}</Name> (يقعد على الدكة){' '}
                  <span class="text-xs">
                    <Signed v={(pm.get(s.start)?.xp[0] ?? 0) - (pm.get(s.sit)?.xp[0] ?? 0)} tone /> نقطة
                  </span>
                </li>
              ))}
              {ldiff.captain && (
                <li>
                  الكابتن: <Name>{nm(ldiff.captain.to)}</Name> بدل <Name>{nm(ldiff.captain.from)}</Name>
                </li>
              )}
              {ldiff.vice && (
                <li>
                  النايب: <Name>{nm(ldiff.vice.to)}</Name> بدل <Name>{nm(ldiff.vice.from)}</Name>
                </li>
              )}
              {ldiff.bench && (
                <li>
                  رتّب الدكة (بعد الحارس):{' '}
                  {ldiff.bench.slice(1).map((id, i) => (
                    <span key={id}>
                      {i > 0 && '، '}
                      {['الأول', 'التاني', 'التالت'][i]} <Name>{nm(id)}</Name>
                    </span>
                  ))}
                </li>
              )}
            </ul>
          </Note>
        ) : ldiff ? (
          <p class="mb-2 text-center text-xs font-semibold text-brand">✓ تشكيلتك نفس المقترح بالظبط</p>
        ) : null}
        <Pitch
          rows={shown.layout.rows.map((row) => row.map((id) => spot(id, shown.lu)))}
          bench={shown.layout.bench.map((id, i) => spot(id, shown.lu, i === 0 ? '🧤' : String(i)))}
          benchTitle="البنش بالترتيب"
        />
        <p class="mt-2 text-xs text-mute">
          التشكيل {shown.layout.formation} · الرقم تحت الاسم = نقطه المتوقعة في الجولة {gw} · C = الكابتن · V = النايب
          {showOwn && sold.size > 0 && (
            <>
              {' '}· <span class="text-bad">↓</span> = هيتباع
            </>
          )}
          {!showOwn && bought.size > 0 && (
            <>
              {' '}· <span class="text-brand">↑</span> = هتشتريه
            </>
          )}
          {swapIds.size > 0 && (
            <>
              {' '}· <span class="text-info">⇄</span> = يتبدل بين الأساسي والدكة
            </>
          )}
        </p>
        {showOwn && me && (
          <p class="mt-1 text-xs text-mute">
            دي تشكيلتك زي ما كانت في ديدلاين الجولة {me.event}
            {st.recorded ? '، ومعاها تبديلاتك المسجلة في أماكن اللي خرجوا' : ''}. لو غيّرت الكابتن أو البنش في FPL بعدها، FPL مش هيورّيهولنا غير بعد ديدلاين الجولة {gw}.
          </p>
        )}
      </Card>

      <Fold id="checklist" title="خطوات التنفيذ في FPL" sub={`${checklist.filter((c) => done[c.k]).length} من ${checklist.length}`}>
        <div class="-mt-1">
          {checklist.map((c) => (
            <Check key={c.k} checked={!!done[c.k]} onChange={() => toggle(c.k)}>
              {c.text}
            </Check>
          ))}
        </div>
        <div class="mt-3 grid grid-cols-2 gap-2">
          <LinkBtn href="https://fantasy.premierleague.com/transfers">صفحة التبديلات</LinkBtn>
          <LinkBtn kind="ghost" href="https://fantasy.premierleague.com/my-team">
            الكابتن والبنش
          </LinkBtn>
        </div>
        {sent && (
          <p class="mt-2 flex items-center justify-center gap-1 text-xs text-brand">
            <Icon name="check" class="h-3.5 w-3.5" stroke={2.6} />
            {sent}
          </p>
        )}
      </Fold>

      {r.season ? <SeasonChips plan={r.season} values={r.seasonValues ?? {}} gw={gw!} name={(id) => pm.get(id)?.name ?? String(id)} used={st.team?.team?.chipsUsed ?? []} /> : <Chips chips={opt.chips} gw={gw!} />}

      <LeaguePlay opt={opt} pm={pm} gw={gw!} teamId={st.team?.team.teamId ?? 0} leagues={leaguesOf(st.team)} />

      <Btn kind="ghost" icon="refresh" class="w-full" onClick={() => setForce((x) => x + 1)}>
        احسبها تاني
      </Btn>
      <p class="text-center text-xs text-faint">
        اتحسبت على موبايلك في {(r.ms / 1000).toFixed(1)} ثانية{r.solver?.kind === 'milp' ? ' بالحل الدقيق' : ''} · بيانات الموديل لحد الجولة {r.upTo} ·{' '}
        <button class="font-semibold text-mute underline underline-offset-2" onClick={() => navigate('/model')}>
          دقة الموديل
        </button>
      </p>
      <Updated at={st.at} offline={st.offline} />
    </Page>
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

const MODE_AR = { lead: 'أنت في المقدمة، فالأفضل تلعب بأمان', chase: 'أنت متأخر، فالأفضل تختار لاعبين منافسيك مش ماسكينهم', mid: 'المنافسة قريبة، فبنمشي على النقط المتوقعة' } as const;

/**
 * اللعب على الدوري (المرحلة 8، D38): ترتيبك من جدول الدوري دلوقتي، والملكية الفعلية (EO) من تشكيلات منافسينك في آخر ديدلاين.
 * الكابتن: متقدم ← اللي معظمهم ماسكينه، بتطارد ← اللي سقفه عالي ومحدش ماسكه. ومعاه الحسبة.
 */
type LeaguePlayProps = { opt: OptionView; pm: Map<number, PlanPlayer>; gw: number; teamId: number; leagues: { id: number; name: string; size: number | null; rank: number | null }[] };

/** مطوي (D61): مش بيحمّل الدوري غير لما تفتحه */
function LeaguePlay(p: LeaguePlayProps) {
  if (!p.leagues.length) return null;
  return (
    <Fold id="plan-league" title="اللعب على الدوري" sub="الكابتن والتبديلات على حسب ترتيبك في الدوري">
      <LeaguePlayBody {...p} />
    </Fold>
  );
}

function LeaguePlayBody(p: LeaguePlayProps) {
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
  const MODE_ICON = { lead: 'shield', chase: 'zap', mid: 'target' } as const;
  const lbl = (l: 'protect' | 'close' | null) =>
    l === 'protect' ? (
      <Badge tone="info">
        <Icon name="shield" class="h-3.5 w-3.5" stroke={2.2} />
        يحميك
      </Badge>
    ) : l === 'close' ? (
      <Badge tone="brand">
        <Icon name="zap" class="h-3.5 w-3.5" stroke={2.2} />
        يقرّبك
      </Badge>
    ) : (
      <Badge>عادي</Badge>
    );
  return (
    <div class="p-4">
      {p.leagues.length > 1 && (
        <ScrollRow class="mb-3">
          {p.leagues.map((l) => (
            <Pill key={l.id} on={l.id === id} onClick={() => setSel(l.id)}>
              <Name>{l.name}</Name>
            </Pill>
          ))}
        </ScrollRow>
      )}
      {!data && <Skeleton h="h-24" />}
      {data && !calc && <p class="text-sm text-mute">ترتيبك في الدوري ده مش متاح دلوقتي.</p>}
      {calc && (
        <div class="space-y-3">
          <Row
            class="!px-0 !py-0"
            icon={<IconTile icon={MODE_ICON[calc.stance.mode]} tone={calc.stance.mode === 'lead' ? 'info' : calc.stance.mode === 'chase' ? 'warn' : 'brand'} />}
            title={<span class="font-semibold">{MODE_AR[calc.stance.mode]}</span>}
            sub={
              <>
                ترتيبك {calc.stance.rank} من {p.leagues.find((l) => l.id === id)?.size ?? calc.stance.members}
                {calc.stance.ahead !== null ? ` · متقدم على الثاني بـ ${calc.stance.ahead} نقطة` : ` · الفرق عن المتصدر: ${calc.stance.behind} نقطة`} · باقي {calc.stance.gwsLeft} جولة
              </>
            }
          />
          {!calc.cap && <Note>تشكيلات منافسيك بتظهر بعد الديدلاين بحوالي 45 دقيقة، والحسبة هتظهر بعدها.</Note>}
          {calc.cap && (
            <>
              <div class="rounded-xl bg-card2 p-3 text-sm">
                <SubHead class="mb-1.5">الكابتن للدوري</SubHead>
                <p class="flex flex-wrap items-center gap-2">
                  <CapBadge v="C" />
                  <span class="text-base font-bold">
                    <Name>{nm(calc.cap.pick.id)}</Name>
                  </span>
                  {calc.cap.pick.label && lbl(calc.cap.pick.label)}
                </p>
                <p class="mt-1.5 leading-relaxed text-mute">
                  امتلاكه عند منافسيك (EO): {x1(calc.cap.pick.eo)}. لو جاب {calc.cap.pick.hi} نقطة وهو الكابتن بتاعك، هتكسب {x1(calc.cap.pick.swingIfCaptain)} نقطة على متوسطهم.
                </p>
                {calc.cap.pick.id === calc.cap.best.id && calc.stance.mode === 'chase' && (
                  <p class="mt-1 leading-relaxed text-mute">مفيش لاعب أقل امتلاكًا قريب منه في المتوقع (في حدود 0.8 نقطة) وفي أعلى نقط ممكنة، فالأعلى في المتوقع هو الأفضل حتى وأنت متأخر.</p>
                )}
                {calc.cap.pick.id === calc.cap.best.id && calc.stance.mode === 'lead' && calc.cap.pick.label !== 'protect' && (
                  <p class="mt-1 leading-relaxed text-mute">مفيش كابتن أكثر امتلاكًا عند منافسيك وقريب منه في المتوقع (في حدود 0.6 نقطة).</p>
                )}
                {calc.cap.pick.id !== calc.cap.best.id && (
                  <p class="mt-1 leading-relaxed text-mute">
                    بدل {nm(calc.cap.best.id)} (الأعلى في المتوقع)، يعني بتتنازل عن {x1(calc.cap.cost)} نقطة متوقعة.
                    {calc.cap.best.swingIfNot < 0 ? ` ولو ${nm(calc.cap.best.id)} جاب ${calc.cap.best.hi} نقطة، هتخسر ${x1(-calc.cap.best.swingIfNot)} نقطة على متوسطهم.` : ''}
                  </p>
                )}
              </div>
              {p.opt.moves.length > 0 && (
                <div>
                  <SubHead class="mb-1">اللاعبين الجداد مقارنة بمنافسيك</SubHead>
                  <ul class="divide-y divide-line">
                    {p.opt.moves.map((m) => {
                      const t = transferLeagueLabel(m.in, calc.ins!.eo);
                      return (
                        <li key={m.in} class="flex items-center justify-between gap-2 py-2 text-sm">
                          <span class="font-semibold">
                            <Name>{nm(m.in)}</Name>
                          </span>
                          <span class="flex items-center gap-2">
                            <span class="text-xs text-mute">EO {x1(t.eo)}</span>
                            {lbl(t.label)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {calc.ins!.threats.filter((x) => !squad.has(x.id)).length > 0 && (
                <Note kind="warn">
                  لاعبين عند منافسيك ومش عندك: {calc.ins!.threats.filter((x) => !squad.has(x.id)).slice(0, 3).map((x) => `${nm(x.id)} (${x1(x.eo)})`).join('، ')}
                </Note>
              )}
            </>
          )}
        </div>
      )}
      <Help label="يعني إيه EO؟">
        <p>EO = متوسط مضاعف اللاعب عند منافسيك (الكابتن بيتحسب 2). لو اللاعب جاب نقط، مكسبك عليهم = (مضاعفك − EO) × نقطه.</p>
      </Help>
    </div>
  );
}

/**
 * خطة الشيبس للموسم كله (المرحلة 8): كل شيبة في أنهي جولة، وبكام، وقدام أحسن جولة تانية.
 * مطوية (D61): كل شيبة في سطر واحد، والسبب ونقط كل جولة ورا "ليه؟".
 */
function SeasonChips(p: { plan: SeasonChipPlan; values: Record<string, { gw: number; gain: number; exact: boolean }[]>; gw: number; name: (id: number) => string; used: { name: string; event: number }[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!p.plan.items.length) return null;
  const firstHalf = p.plan.items.filter((it) => it.stopEvent < 20);
  const lastStop = firstHalf.length ? Math.min(...firstHalf.map((it) => it.stopEvent)) : null;
  const left = lastStop !== null ? lastStop - p.gw + 1 : null;
  const urgent = left !== null && left <= 5;
  const halves: [string, ChipPlanItem[], { name: string; event: number }[]][] = [
    ['النصف الأول (لحد الجولة 19)', firstHalf, p.used.filter((u) => u.event < 20)],
    ['النصف الثاني (من الجولة 20، والشيبس الأربعة بتتجدد)', p.plan.items.filter((it) => it.stopEvent >= 20), p.used.filter((u) => u.event >= 20)],
  ];
  const planned = p.plan.items.filter((it) => !it.open && !it.wait);
  const nowChip = planned.find((it) => it.gw === p.gw);
  const sub = nowChip
    ? `الجولة دي: ${CHIP_AR[nowChip.chip]}`
    : planned.length
      ? planned
          .slice(0, 2)
          .map((it) => `${CHIP_AR[it.chip]} في الجولة ${it.gw}`)
          .join(' · ')
      : 'مفيش شيبة ليها جولة مناسبة لسه';
  const status = (it: ChipPlanItem) =>
    it.open ? (
      <Badge>لسه بدري</Badge>
    ) : it.wait ? (
      <Badge tone="warn">استنى</Badge>
    ) : it.gw === p.gw ? (
      <Badge tone="solid">الجولة دي</Badge>
    ) : (
      <Badge tone="brand">الجولة {it.gw}</Badge>
    );
  return (
    <Fold
      id="plan-chips"
      title="خطة الشيبس للموسم"
      sub={sub}
      open={!!nowChip}
      end={urgent ? <Badge tone="warn">{left === 1 ? 'آخر جولة' : `باقي ${left} جولات`}</Badge> : undefined}
    >
      {halves.map(
        ([title, items, used], hi) =>
          (items.length > 0 || used.length > 0) && (
            <div key={title} class={hi ? 'border-t border-line' : ''}>
              <div class="bg-card2/60 px-4 py-2">
                <SubHead>{title}</SubHead>
              </div>
              {used.length > 0 && (
                <p class="flex items-center gap-2 border-t border-line px-4 py-2.5 text-sm text-mute">
                  <Icon name="check" class="h-4 w-4 text-brand" stroke={2.4} />
                  استخدمت: {used.map((u) => `${CHIP_AR[u.name] ?? u.name} (الجولة ${u.event})`).join('، ')}
                </p>
              )}
              {items.length === 0 && <p class="border-t border-line px-4 py-2.5 text-sm text-mute">مفيش شيبس متبقية في النصف ده.</p>}
              <ul class="divide-y divide-line border-t border-line">
                {items.map((it) => {
                  const key = `${it.chip}:${it.stopEvent}`;
                  const vals = p.values[it.chip]?.filter((v) => v.gw <= it.stopEvent && v.gw >= it.startEvent) ?? [];
                  const max = Math.max(1, ...vals.map((v) => v.gain));
                  const diff = it.alt ? it.gain - it.alt.gain : null;
                  const active = !it.open && !it.wait;
                  const isOpen = open === key;
                  return (
                    <li key={key}>
                      <button class="row-press flex w-full items-center gap-3 px-4 py-2.5 text-start" onClick={() => setOpen(isOpen ? null : key)} aria-expanded={isOpen}>
                        <IconTile icon="ticket" tone={active && it.gw === p.gw ? 'brand' : it.wait ? 'warn' : 'mute'} />
                        <span class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                          <span class="font-semibold">{CHIP_AR[it.chip]}</span>
                          {status(it)}
                          {active && (
                            <span class="text-sm font-bold text-brand">
                              <Signed v={it.gain} />
                              {!it.exact && <span class="ms-1 text-xs font-normal text-mute">تقريبًا</span>}
                            </span>
                          )}
                        </span>
                        <span class="flex shrink-0 items-center gap-0.5 text-xs font-semibold text-mute">
                          ليه؟
                          <Icon name="down" class={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                        </span>
                      </button>
                      {isOpen && (
                        <div class="fade-in space-y-2 px-4 pb-3 text-xs leading-relaxed text-mute">
                          {it.wait && (
                            <p>
                              أحسن جولة ليها لحد دلوقتي هي الجولة {it.gw} بـ +{x1(it.gain)} نقطة بس، وده قليل. الأفضل تستنى جولة فيها دبل أو بلانك، ولو مجتش هننبهك تلعبها قبل ما الجولة {it.stopEvent} تخلص.
                            </p>
                          )}
                          {it.open && <p>مفيش دبل أو بلانك معروف في الفترة دي، فالجولات متقاربة. الجولة المناسبة هتتحدد لما مواعيد الماتشات تتعرف.</p>}
                          {active && it.chip === '3xc' && it.captain && (
                            <p>
                              على {p.name(it.captain.id)} ({x1(it.captain.xp)} نقطة متوقعة)
                              {it.captain.p15 !== null && ` · احتمال 15 نقطة أو أكثر: ${Math.round(it.captain.p15 * 100)}%`}
                              {it.captain.range && ` · المدى المتوقع: ${it.captain.range[0]}–${it.captain.range[1]}`}
                            </p>
                          )}
                          {active && it.afterWc && <p>على فريق الوايلد كارد، لأن الوايلد كارد بيجيب بنش قوي يستفيد من البنش بوست.</p>}
                          {active && diff !== null && it.alt && <p>{diff >= 0.05 ? `أحسن من الجولة ${it.alt.gw} بـ ${x1(diff)} نقطة.` : `قريبة من الجولة ${it.alt.gw}.`}</p>}
                          {vals.length > 0 && (
                            <>
                              <p class="font-semibold">مكسبها في كل جولة:</p>
                              <div class="flex items-end gap-1 rounded-xl bg-card2 p-3" aria-hidden>
                                {vals.map((v) => (
                                  <div key={v.gw} class="flex flex-1 flex-col items-center gap-1">
                                    <div class={`w-full rounded-md ${v.gw === it.gw ? 'bg-brand' : v.exact ? 'bg-line2' : 'bg-line2/50'}`} style={{ height: `${6 + (Math.max(0, v.gain) / max) * 40}px` }} />
                                    <span class="text-[11px] text-mute">{v.gw}</span>
                                  </div>
                                ))}
                              </div>
                            </>
                          )}
                          {it.squad && it.gw === p.gw && <p class="text-sm text-ink">الـ 15: {it.squad.map(p.name).join('، ')}</p>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ),
      )}
      <div class="space-y-3 border-t border-line px-4 py-3">
        {urgent && lastStop !== null && (
          <Note kind="warn">
            شيبس النصف الأول لازم تتلعب لحد الجولة {lastStop}: باقي {left} {left === 1 ? 'جولة' : 'جولات'}.
          </Note>
        )}
        <p class="text-xs text-faint">أول 6 جولات محسوبة من التوقعات، والأبعد تقدير على حسب الدبل والبلانك. الحساب على فريقك الحالي.</p>
      </div>
    </Fold>
  );
}

function Chips(p: { chips: ChipAdvice[]; gw: number }) {
  if (!p.chips.length) return null;
  const stop = p.chips[0]!.stopEvent;
  const left = stop - p.gw + 1;
  return (
    <Fold id="plan-chips" title="الشيبس" sub={`لازم تتلعب لحد الجولة ${stop}`} end={left <= 5 ? <Badge tone="warn">{left === 1 ? 'آخر جولة' : `باقي ${left} جولات`}</Badge> : undefined}>
      <div class="space-y-4 p-4">
        {p.chips.map((c) => {
          const max = Math.max(1, ...c.perGw.map((x) => x.gain));
          return (
            <div key={c.chip}>
              <div class="flex items-center justify-between">
                <span class="font-semibold">{CHIP_AR[c.chip]}</span>
                {c.best ? (
                  <Badge tone="brand">
                    أحسن جولة: {c.best.gw} (<Signed v={c.best.gain} />)
                  </Badge>
                ) : (
                  <Badge>-</Badge>
                )}
              </div>
              <div class="mt-2 flex items-end gap-1.5 rounded-xl bg-card2 p-3" aria-hidden>
                {c.perGw.map((x) => (
                  <div key={x.gw} class="flex flex-1 flex-col items-center gap-1">
                    <div class={`w-full rounded-md ${x.gw === c.best?.gw ? 'bg-brand' : 'bg-line2'}`} style={{ height: `${8 + (x.gain / max) * 40}px` }} />
                    <span class="text-[12px] text-mute">{x.gw}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Fold>
  );
}

/** فريق الفري هيت (أو الوايلد كارد) على الملعب (D59)، والدكة بالترتيب، ومقارنته بالتبديلات العادية بالأرقام */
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
      <Card title={`فريق ${name}`} sub={`الجولة ${p.gw} · ${x1(lineup.points)} نقطة متوقعة`}>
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
          <p class="mb-1 text-sm font-semibold">البنش (بنفس الترتيب ده)</p>
          <ol class="space-y-1 text-sm">
            {lineup.bench.map((id, i) => {
              const pl = pm.get(id);
              return (
                <li key={id} class="flex justify-between gap-2">
                  <span>
                    {i === 0 ? '🧤 حارس البنش' : `${i}. البديل ${['الأول', 'الثاني', 'الثالث'][i - 1]}`}: <Name>{pl?.name ?? ''}</Name>{' '}
                    <span class="text-xs text-mute">{teams[pl?.team ?? 0] ?? ''} · {money(pl?.price ?? 0)}</span>
                  </span>
                  <span class="text-xs text-mute">{x1(xp(id))}</span>
                </li>
              );
            })}
          </ol>
        </div>
        <p class="mt-2 text-xs text-mute">
          تمن الـ 15: <Money v={cost} /> من فلوسك <Money v={p.budget} /> (فلوس بيع فريقك + البنك).
        </p>
      </Card>

      <Card title={`${name} ولا التبديلات المجانية؟`}>
        <Stats cols={3}>
          <Stat label="بالتبديلات" value={x1(viaMoves)} sub={p.rec.moves.length ? `${p.rec.moves.length} ${p.rec.moves.length === 1 ? 'تبديلة' : 'تبديلات'}${p.rec.hits ? ` و-${p.rec.hits * 4}` : ''}` : 'من غير تبديل'} />
          <Stat label={`ب${name}`} value={x1(viaChip)} sub="نقطة" />
          <Stat label="الفرق" value={<Signed v={diff} tone />} sub="الجولة دي" />
        </Stats>
        <ul class="mt-3 space-y-2 text-sm leading-relaxed">
          {fh && <li class="text-mute">الفري هيت للجولة دي بس. بعدها فريقك بيرجع زي ما هو، وتبديلاتك المجانية مش بتضيع. يعني التبديلات المقترحة مش هتروح عليك: هتعملها الجولة الجاية بدل دي.</li>}
          {alt ? (
            <li class="text-mute">لو أجّلته، أحسن جولة تانية ليه هي الجولة {alt.gw}، ومكسبه هناك حوالي +{x1(alt.gain)} بس.</li>
          ) : (
            <li class="text-mute">مفيش جولة تانية قبل ما يضيع (الجولة {chip.stopEvent}) هيجيب فيها أكتر من كده.</li>
          )}
        </ul>
        <Note kind={better > 0 ? 'ok' : 'info'} class="mt-3">
          <span class="font-semibold">
            {better > 0
              ? `الأحسن تلعب ${name} الجولة دي: هتكسب حوالي +${x1(diff)} نقطة متوقعة، وده أكتر من أي جولة تانية بـ ${x1(better)}.`
              : `الفرق قريب من الصفر، فتلعبه الجولة دي أو تستنى مش هيفرق كتير.`}
          </span>
        </Note>
        {fh && better > 0 && diff < 3 && (
          <p class="mt-2 text-xs text-mute">
            الفرق مش كبير (أقل من 3 نقط). لو عاوز تستناه لجولة فيها بلانك أو دبل، المساعد مش شايف واحدة قبل الجولة {chip.stopEvent}، وهو بيضيع بعد ديدلاينها.
          </p>
        )}
      </Card>
    </>
  );
}
