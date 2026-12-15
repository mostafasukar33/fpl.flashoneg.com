import { useEffect, useMemo, useState } from 'preact/hooks';
import { type Move, type PlanPlayer, type Position, type SquadScore } from '@fpl/core';
import { manual, rateSquads, sendPlan, usePlan, useRating } from '../brain';
import { navigate } from '../router';
import type { ManualResult } from '../brainTypes';
import { RecordButton, RecordedBanner } from '../recorded';
import { Badge, Btn, CapBadge, Card, CardLink, ErrorBox, Help, Icon, IconBtn, Name, Note, Page, PageHeader, Money, ScoreRing, ScrollRow, Skeleton, Stat, Stats, SubHead, TeamTag } from '../ui';

const POS_ORDER: Position[] = ['GKP', 'DEF', 'MID', 'FWD'];
const POS_LABEL: Record<Position, string> = { GKP: 'حراسة', DEF: 'دفاع', MID: 'وسط', FWD: 'هجوم' };
const x1 = (n: number) => n.toFixed(1);
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function Planner() {
  const [force, setForce] = useState(0);
  const st = usePlan(force);
  // التقييم بيتحسب مرة (أحسن 15 بنفس فلوسك)، وبعدها أي تبديلة بتتقيّم فورًا
  const rt = useRating(null, force);
  // "جاهز" بعد الحساب الحقيقي، مش بس لما يتعرض آخر تقييم محفوظ (D61)
  const ready = !!rt.result && !rt.loading;
  const r = st.result;
  const team = st.team?.team;
  const teams = st.team?.teams ?? {};
  const storeKey = r && team ? `fpl.planner.${team.teamId}.${r.gws[0]}` : '';
  const [moves, setMoves] = useState<Move[][]>([]);
  const [g, setG] = useState(0);
  const [res, setRes] = useState<ManualResult | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const pm = useMemo(() => new Map((r?.players ?? []).map((p) => [p.id, p])), [r]);

  useEffect(() => {
    if (!storeKey || !r) return;
    const saved = JSON.parse(localStorage.getItem(storeKey) ?? 'null') as Move[][] | null;
    setMoves(saved ?? r.gws.map(() => []));
  }, [storeKey]);

  useEffect(() => {
    if (!r || !moves.length) return;
    if (storeKey) localStorage.setItem(storeKey, JSON.stringify(moves));
    manual(moves).then(setRes).catch(() => {});
  }, [moves, r]);

  // الفريق والبنك في الجولة المختارة بعد كل التبديلات لحد هنا
  const state = useMemo(() => {
    if (!team || !r) return null;
    const sell = new Map(team.squad.map((s) => [s.id, s.sell]));
    let squad = team.squad.map((s) => s.id);
    let before = squad;
    let bank = team.bank;
    for (let k = 0; k <= g; k++) {
      if (k === g) before = squad;
      for (const m of moves[k] ?? []) {
        bank += (sell.get(m.out) ?? 0) - (pm.get(m.in)?.price ?? 0);
        sell.delete(m.out);
        sell.set(m.in, pm.get(m.in)?.price ?? 0);
        squad = squad.map((x) => (x === m.out ? m.in : x));
      }
    }
    return { squad, before, bank, sell };
  }, [team, r, moves, g, pm]);

  // التقييم قبل تبديلات الجولة دي وبعدها (وبعد الخصم)
  const hitsG = res?.perGw[g]?.hits ?? 0;
  const [score, setScore] = useState<{ before: SquadScore; after: SquadScore } | null>(null);
  useEffect(() => {
    if (!ready || !state) return;
    let alive = true;
    Promise.all([rateSquads([state.before], g, 0), rateSquads([state.squad], g, hitsG)]).then(([a, b]) => {
      if (alive && a.ready && b.ready) setScore({ before: a.scores[0]!, after: b.scores[0]! });
    });
    return () => {
      alive = false;
    };
  }, [ready, rt.result, state, hitsG]);

  const fromG = (p: PlanPlayer) => p.xp.slice(g).reduce((a, b) => a + b, 0);

  const candidates = (() => {
    if (picking === null || !r || !state) return [];
    const out = pm.get(picking)!;
    const budget = state.bank + (state.sell.get(picking) ?? out.price);
    const counts = new Map<number, number>();
    for (const id of state.squad) counts.set(pm.get(id)!.team, (counts.get(pm.get(id)!.team) ?? 0) + 1);
    const inSquad = new Set(state.squad);
    return r.players
      .filter((p) => p.pos === out.pos && !inSquad.has(p.id) && p.price <= budget && (counts.get(p.team) ?? 0) - (p.team === out.team ? 1 : 0) < 3)
      .filter((p) => !q.trim() || norm(p.name).includes(norm(q.trim())))
      .map((p) => ({ p, d: fromG(p) - fromG(out) }))
      .sort((a, b) => b.d - a.d)
      .slice(0, 25);
  })();

  // قايمة الاختيار فوق الفريق: نوديك عندها لما تضغط "بدّل"
  useEffect(() => {
    if (picking !== null) document.getElementById('picker')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [picking]);

  const [candScore, setCandScore] = useState<Map<number, number>>(new Map());
  const candKey = picking === null ? '' : `${picking}|${g}|${state?.squad.join(',')}|${candidates.map((c) => c.p.id).join(',')}`;
  useEffect(() => {
    if (!ready || picking === null || !state || !candidates.length) return setCandScore(new Map());
    let alive = true;
    rateSquads(candidates.map((c) => state.squad.map((x) => (x === picking ? c.p.id : x))), g, 0).then((x) => {
      if (alive && x.ready) setCandScore(new Map(candidates.map((c, k) => [c.p.id, x.scores[k]!.score])));
    });
    return () => {
      alive = false;
    };
  }, [candKey, ready, rt.result]);
  const baseScore = score?.after.score ?? null;
  const shown = baseScore !== null && candScore.size ? [...candidates].sort((a, b) => (candScore.get(b.p.id) ?? 0) - (candScore.get(a.p.id) ?? 0)) : candidates;

  if (!r || !team || !state)
    return (
      <Page>
        <PageHeader title="المخطط" back="/plan" />
        {st.error && st.error !== 'pending' ? <ErrorBox>{st.error}</ErrorBox> : st.error === 'pending' ? <Note>الموديل بيتجهز لأول مرة. جرّب بعد دقايق.</Note> : <Skeleton h="h-64" />}
      </Page>
    );

  const lineup = res?.perGw[g]?.lineup;
  const inXi = new Set(lineup?.xi ?? []);

  function addMove(inId: number) {
    if (picking === null) return;
    const n = moves.map((x) => [...x]);
    n[g] = [...(n[g] ?? []), { out: picking, in: inId }];
    setMoves(n);
    setPicking(null);
    setQ('');
  }

  function removeMove(k: number, i: number) {
    // شيل التبديلة دي وأي تبديلة بعدها اعتمدت على اللاعب اللي دخل
    const m = moves[k]![i]!;
    const n = moves.map((x) => [...x]);
    n[k]!.splice(i, 1);
    for (let j = k; j < n.length; j++) n[j] = n[j]!.filter((x) => x.out !== m.in);
    setMoves(n);
  }

  async function useAsPlan() {
    const lu = res?.perGw[0]?.lineup;
    if (!lu) return;
    const ok = await sendPlan({
      gw: r!.gws[0],
      recommended: 'safe',
      moves: (moves[0] ?? []).map((m) => ({ out: m.out, outName: pm.get(m.out)?.name, in: m.in, inName: pm.get(m.in)?.name })),
      hits: res!.perGw[0]!.hits,
      gain: Math.round((res!.total - res!.baseline) * 10) / 10,
      captain: { id: lu.captain, name: pm.get(lu.captain)?.name, xp: Math.round((pm.get(lu.captain)?.xp[0] ?? 0) * 10) / 10 },
      vice: { id: lu.vice, name: pm.get(lu.vice)?.name, xp: Math.round((pm.get(lu.vice)?.xp[0] ?? 0) * 10) / 10 },
      nextPoints: Math.round(lu.points * 10) / 10,
      chips: [],
      // التبديلات اللي سجلتها قبل كده (D66)
      done: (st.recorded?.moves ?? []).map((m) => ({ out: m.out, in: m.in })),
    });
    setMsg(ok ? 'تمام: تذكير الديدلاين هيمشي على الخطة دي' : 'حصلت مشكلة في الإرسال، جرّب تاني');
  }

  const diff = res ? res.total - res.baseline : 0;
  const sgn = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${x1(Math.abs(n))}`;
  return (
    <Page>
      <PageHeader title="المخطط" sub="جرّب تبديلات وشوف أثرها على الـ 6 جولات" back="/plan" />

      <RecordedBanner
        recorded={st.recorded}
        onChange={() => {
          setMoves(r.gws.map(() => []));
          setForce((f) => f + 1);
        }}
      />

      <ScrollRow>
        {r.gws.map((gw, k) => {
          const on = k === g;
          const n = moves[k]?.length ?? 0;
          return (
            <button
              key={gw}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setG(k);
                setPicking(null);
              }}
              class={`press relative min-h-11 min-w-14 shrink-0 rounded-full border px-3.5 text-sm font-semibold ${on ? 'border-ink bg-ink text-bg' : 'border-line bg-card text-ink'}`}
            >
              ج{gw}
              {n > 0 && <span class="absolute -top-1 -end-1 grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1 text-[11px] font-bold text-onbrand">{n}</span>}
            </button>
          );
        })}
      </ScrollRow>

      <Card>
        {res && !res.valid && <div class="mb-3"><ErrorBox>{res.error}</ErrorBox></div>}
        <Stats cols={3}>
          <Stat label="خطتك" value={res ? x1(res.total) : '-'} center />
          <Stat label="من غير تبديلات" value={res ? x1(res.baseline) : '-'} center />
          <Stat label="الفرق" value={res ? <bdi class={`ltr ${diff > 0 ? 'text-brand' : diff < 0 ? 'text-bad' : ''}`}>{sgn(diff)}</bdi> : '-'} center />
        </Stats>
        {res?.perGw.length ? (
          <div class="mt-3 grid grid-cols-6 gap-1 text-center">
            {res.perGw.map((x, k) => (
              <div key={x.gw} class={`rounded-lg py-1 ${k === g ? 'bg-brand/12 ring-1 ring-brand/30' : 'bg-card2'}`}>
                <div class="text-[11px] text-mute">ج{x.gw}</div>
                <div class="text-[13px] font-bold">{x1(x.points)}</div>
                {x.hits > 0 && <div class="ltr text-[11px] font-semibold text-bad">−{x.hits * 4}</div>}
              </div>
            ))}
          </div>
        ) : null}
        <div class="mt-3 flex flex-wrap gap-1.5">
          <Badge>
            <Icon name="wallet" class="h-3.5 w-3.5" />
            البنك في ج{r.gws[g]}: <Money v={state.bank} />
          </Badge>
          <Badge>
            <Icon name="swap" class="h-3.5 w-3.5" />
            مجانية دلوقتي: {r.ft}
          </Badge>
        </div>
      </Card>

      <RatingBox score={score} ready={ready} error={rt.error} hits={hitsG} moved={(moves[g]?.length ?? 0) > 0} from={r.gws[g]!} to={r.gws[r.gws.length - 1]!} />

      {(moves[g]?.length ?? 0) > 0 && (
        <Card title={`تبديلات الجولة ${r.gws[g]}`} flush>
          <ul class="divide-y divide-line border-t border-line">
            {moves[g]!.map((m, i) => (
              <li key={i} class="flex min-h-14 items-center gap-3 px-4 py-2">
                <span class="min-w-0 flex-1 space-y-1 text-sm">
                  <span class="flex items-center gap-2">
                    <span class="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-bad/15 text-bad">
                      <Icon name="up" class="h-3 w-3" stroke={3} />
                    </span>
                    <span class="text-mute"><Name>{pm.get(m.out)?.name ?? ''}</Name></span>
                  </span>
                  <span class="flex items-center gap-2">
                    <span class="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand/15 text-brand">
                      <Icon name="dn" class="h-3 w-3" stroke={3} />
                    </span>
                    <span class="font-semibold"><Name>{pm.get(m.in)?.name ?? ''}</Name></span>
                  </span>
                </span>
                <IconBtn icon="trash" label="شيل التبديلة" onClick={() => removeMove(g, i)} class="h-10 w-10 text-mute" />
              </li>
            ))}
          </ul>
          {g === 0 && (
            <div class="border-t border-line p-4">
              <RecordButton
                team={team}
                moves={moves[0] ?? []}
                onDone={() => {
                  setMoves((m) => [[], ...m.slice(1)]);
                  setForce((f) => f + 1);
                }}
              />
            </div>
          )}
        </Card>
      )}

      {picking !== null && (
        <Card
          id="picker"
          flush
          title={
            <span>
              بدّل <Name>{pm.get(picking)?.name ?? ''}</Name> بمين؟
            </span>
          }
          sub="مترتبين بتقييم فريقك لو دخل"
          action={<IconBtn icon="x" label="إلغاء" onClick={() => setPicking(null)} class="h-10 w-10" />}
        >
          <div class="px-4 pb-3">
            <div class="relative">
              <Icon name="search" class="pointer-events-none absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-mute" />
              <input
                dir="auto"
                type="search"
                placeholder="دوّر بالاسم (بالإنجليزي)"
                value={q}
                onInput={(e) => setQ((e.target as HTMLInputElement).value)}
                class="min-h-12 w-full rounded-xl border border-line bg-card2 ps-10 pe-3 text-base outline-none focus:border-brand"
              />
            </div>
          </div>
          <ul class="max-h-96 divide-y divide-line overflow-y-auto border-t border-line">
            {shown.map(({ p, d }) => {
              const cs = candScore.get(p.id);
              const dr = cs !== undefined && baseScore !== null ? cs - baseScore : null;
              return (
                <li key={p.id}>
                  <button type="button" class="row-press flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start" onClick={() => addMove(p.id)}>
                    <TeamTag class="w-11 shrink-0 text-center">{teams[p.team]}</TeamTag>
                    <span class="min-w-0 flex-1">
                      <span class="block truncate font-semibold"><Name>{p.name}</Name></span>
                      <span class="block text-xs text-mute">
                        <Money v={p.price} /> · نقط <bdi class={`ltr ${d > 0 ? 'text-brand' : d < 0 ? 'text-bad' : ''}`}>{sgn(d)}</bdi>
                      </span>
                    </span>
                    {dr !== null ? (
                      <span class={`min-w-16 shrink-0 rounded-xl px-2 py-1 text-center ${dr > 0.05 ? 'bg-brand/12 text-brand' : dr < -0.05 ? 'bg-bad/10 text-bad' : 'bg-card2 text-mute'}`}>
                        <span class="block text-sm font-bold leading-tight">{Math.round(cs!)}</span>
                        <bdi class="ltr block text-[11px] leading-tight">{sgn(dr)}</bdi>
                      </span>
                    ) : (
                      <span class="min-w-16 shrink-0 text-center text-xs text-faint">…</span>
                    )}
                  </button>
                </li>
              );
            })}
            {!candidates.length && <li class="py-4 text-center text-sm text-mute">مفيش حد في الميزانية</li>}
          </ul>
        </Card>
      )}

      <Card title={`فريقك في الجولة ${r.gws[g]}`} sub="الباهت = على البنش في الجولة دي" flush>
        <div class="space-y-3 px-4 pb-4">
          {POS_ORDER.map((pos) => (
            <div key={pos}>
              <SubHead class="mb-1.5">{POS_LABEL[pos]}</SubHead>
              <ul class="divide-y divide-line rounded-xl border border-line">
                {state.squad
                  .map((id) => pm.get(id)!)
                  .filter((p) => p && p.pos === pos)
                  .sort((a, b) => b.xp[g]! - a.xp[g]!)
                  .map((p) => (
                    <li key={p.id} class={`flex min-h-12 items-center gap-2.5 px-3 py-1.5 ${picking === p.id ? 'bg-brand/8' : ''}`}>
                      <span class={`flex min-w-0 flex-1 items-center gap-2 ${inXi.has(p.id) ? '' : 'opacity-50'}`}>
                        {lineup?.captain === p.id && <CapBadge v="C" />}
                        {lineup?.vice === p.id && <CapBadge v="V" />}
                        <span class="min-w-0">
                          <span class="block truncate text-sm font-semibold"><Name>{p.name}</Name></span>
                          <span class="block text-xs text-mute">
                            <bdi class="ltr">{teams[p.team]}</bdi> · <Money v={state.sell.get(p.id) ?? p.price} />
                          </span>
                        </span>
                      </span>
                      <span class={`w-9 shrink-0 text-center text-sm font-bold ${inXi.has(p.id) ? '' : 'text-mute'}`}>{x1(p.xp[g] ?? 0)}</span>
                      <button
                        type="button"
                        onClick={() => setPicking(p.id)}
                        class={`press inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold ${picking === p.id ? 'border-brand bg-brand text-onbrand' : 'border-line bg-card2 text-ink'}`}
                      >
                        <Icon name="swap" class="h-3.5 w-3.5" />
                        بدّل
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>

      <div class="grid grid-cols-2 gap-2">
        <Btn kind="ghost" icon="trash" onClick={() => setMoves(r.gws.map(() => []))}>
          امسح الكل
        </Btn>
        <Btn icon="check" onClick={useAsPlan} disabled={!res?.valid}>
          خلّي دي خطتي
        </Btn>
      </div>
      {msg && <Note kind={msg.startsWith('تمام') ? 'ok' : 'bad'}>{msg}</Note>}
    </Page>
  );
}

const LINES: [Position, string][] = [['GKP', 'حراسة'], ['DEF', 'دفاع'], ['MID', 'وسط'], ['FWD', 'هجوم']];

/** تقييم فريقك قبل تبديلات الجولة وبعدها: الرقم من 100، والفرق، وبعد الخصم، وكل خط كسب أو خسر كام */
function RatingBox(p: { score: { before: SquadScore; after: SquadScore } | null; ready: boolean; error: string; hits: number; moved: boolean; from: number; to: number }) {
  const title = 'تقييم فريقك';
  const action = <CardLink onClick={() => navigate('/rating')} />;
  if (!p.score)
    return (
      <Card title={title} sub="من 100" action={action}>
        {p.error && p.error !== 'pending' ? <ErrorBox>حصلت مشكلة في حساب التقييم: {p.error}</ErrorBox> : <p class="text-sm text-mute">بحسب أحسن 15 بنفس فلوسك (أول مرة بس، كام ثانية)…</p>}
      </Card>
    );
  const { before: b, after: a } = p.score;
  const d = a.score - b.score;
  const sg = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${x1(Math.abs(n))}`;
  return (
    <Card title={title} sub="من 100" action={action}>
      {p.moved ? (
        <div class="flex items-center justify-center gap-4">
          <div class="text-center">
            <ScoreRing score={b.score} size={72} />
            <div class="mt-1 text-xs text-mute">قبل</div>
          </div>
          <Icon name="chev" class="h-5 w-5 text-faint" stroke={2.4} />
          <div class="text-center">
            <ScoreRing score={a.score} size={72} />
            <div class="mt-1 text-xs text-mute">بعد تبديلاتك</div>
          </div>
          <span class={`rounded-xl px-2.5 py-1 text-lg font-bold ${d > 0.05 ? 'bg-brand/12 text-brand' : d < -0.05 ? 'bg-bad/10 text-bad' : 'bg-card2 text-mute'}`}>
            <bdi class="ltr">{sg(d)}</bdi>
          </span>
        </div>
      ) : (
        <div class="flex items-center gap-4">
          <ScoreRing score={a.score} size={72} />
          <p class="text-sm text-mute">اضغط "بدّل" على أي لاعب، وهتشوف التقييم بيتغير إزاي قبل ما تأكد.</p>
        </div>
      )}
      {p.moved && p.hits > 0 && (
        <Note kind={a.net >= b.score ? 'ok' : 'bad'} class="mt-3">
          بعد خصم الـ <bdi class="ltr">−{p.hits * 4}</bdi>: <b>{Math.round(a.net)}</b> {a.net >= b.score ? '(لسه أحسن من قبل)' : '(الخصم أكبر من المكسب)'}
        </Note>
      )}
      {p.moved && (
        <Stats cols={4} class="mt-3">
          {LINES.map(([pos, label]) => {
            const x = a.lines[pos] - b.lines[pos];
            return (
              <Stat
                key={pos}
                label={label}
                center
                value={<bdi class={`ltr text-base ${x > 0.05 ? 'text-brand' : x < -0.05 ? 'text-bad' : 'text-mute'}`}>{Math.abs(x) < 0.05 ? '=' : sg(x)}</bdi>}
              />
            );
          })}
        </Stats>
      )}
      <Help label="بنقارن بإيه؟">
        <p>قدام أحسن 15 تقدر تجيبهم بنفس فلوسك، على الجولات ج{p.from}–ج{p.to}.</p>
        <p>فرق الخطوط بالنقط المتوقعة في الـ 11 (بالكابتن).</p>
      </Help>
    </Card>
  );
}
