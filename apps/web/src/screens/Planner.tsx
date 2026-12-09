import { useEffect, useMemo, useState } from 'preact/hooks';
import { money, ratingBand, type Move, type PlanPlayer, type Position, type SquadScore } from '@fpl/core';
import { manual, rateSquads, sendPlan, usePlan, useRating } from '../brain';
import { navigate } from '../router';
import type { ManualResult } from '../brainTypes';
import { RecordButton, RecordedBanner } from '../recorded';
import { Btn, Card, ErrorBox, Name, Note, Skeleton } from '../ui';

const POS_ORDER: Position[] = ['GKP', 'DEF', 'MID', 'FWD'];
const POS_LABEL: Record<Position, string> = { GKP: 'حراسة', DEF: 'دفاع', MID: 'وسط', FWD: 'هجوم' };
const x1 = (n: number) => n.toFixed(1);
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function Planner() {
  const [force, setForce] = useState(0);
  const st = usePlan(force);
  // التقييم بيتحسب مرة (أحسن 15 بنفس فلوسك)، وبعدها أي تبديلة بتتقيّم فورًا
  const rt = useRating(null, force);
  const ready = !!rt.result;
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

  // قايمة الاختيار فوق الفريق: نوديك عندها لما تدوس "بدّل"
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
      <main class="pt-safe space-y-3 px-4">
        <h1 class="mt-2 text-lg font-bold">المخطط</h1>
        {st.error && st.error !== 'pending' ? <ErrorBox>{st.error}</ErrorBox> : st.error === 'pending' ? <Note>الموديل بيتجهز لأول مرة. جرّب كمان كام دقيقة.</Note> : <Skeleton h="h-64" />}
      </main>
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
    });
    setMsg(ok ? 'تمام: تذكير الديدلاين هيمشي على الخطة دي ✓' : 'مش قادر أبعتها دلوقتي');
  }

  const diff = res ? res.total - res.baseline : 0;
  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2">
        <h1 class="text-lg font-bold">المخطط</h1>
        <p class="text-xs text-mute">جرّب تبديلات وشوف أثرها على الـ 6 جولات فورًا</p>
      </header>

      <RecordedBanner
        recorded={st.recorded}
        onChange={() => {
          setMoves(r.gws.map(() => []));
          setForce((f) => f + 1);
        }}
      />

      <div class="flex gap-1.5 overflow-x-auto pb-1">
        {r.gws.map((gw, k) => (
          <button
            key={gw}
            onClick={() => {
              setG(k);
              setPicking(null);
            }}
            class={`min-h-11 min-w-14 shrink-0 rounded-xl border px-2 text-sm ${k === g ? 'border-brand bg-brand/15 text-brand' : 'border-line bg-card'}`}
          >
            ج{gw}
            {(moves[k]?.length ?? 0) > 0 && <span class="ms-1 text-xs">({moves[k]!.length})</span>}
          </button>
        ))}
      </div>

      <Card>
        {res && !res.valid && <ErrorBox>{res.error}</ErrorBox>}
        <div class="grid grid-cols-3 gap-2 text-center">
          <div>
            <div class="text-xs text-mute">خطتك</div>
            <div class="text-lg font-bold">{res ? x1(res.total) : '-'}</div>
          </div>
          <div>
            <div class="text-xs text-mute">من غير تبديلات</div>
            <div class="text-lg font-bold">{res ? x1(res.baseline) : '-'}</div>
          </div>
          <div>
            <div class="text-xs text-mute">الفرق</div>
            <div class={`text-lg font-bold ${diff > 0 ? 'text-brand' : diff < 0 ? 'text-bad' : ''}`}>{res ? `${diff >= 0 ? '+' : ''}${x1(diff)}` : '-'}</div>
          </div>
        </div>
        {res?.perGw.length ? (
          <p class="mt-2 text-center text-xs text-mute">
            {res.perGw.map((x) => `ج${x.gw}: ${x1(x.points)}${x.hits ? ` (-${x.hits * 4})` : ''}`).join(' · ')}
          </p>
        ) : null}
        <p class="mt-1 text-center text-xs text-mute">البنك في الجولة {r.gws[g]}: {money(state.bank)} · التبديلات المجانية دلوقتي: {r.ft}</p>
      </Card>

      <RatingBox score={score} ready={ready} error={rt.error} hits={hitsG} moved={(moves[g]?.length ?? 0) > 0} from={r.gws[g]!} to={r.gws[r.gws.length - 1]!} />

      {(moves[g]?.length ?? 0) > 0 && (
        <Card title={`تبديلات الجولة ${r.gws[g]}`}>
          <ul class="divide-y divide-line">
            {moves[g]!.map((m, i) => (
              <li key={i} class="flex items-center justify-between gap-2 py-2">
                <span class="min-w-0 text-sm">
                  <span class="text-brand"><Name>{pm.get(m.in)?.name ?? ''}</Name></span> مكان <span class="text-bad"><Name>{pm.get(m.out)?.name ?? ''}</Name></span>
                </span>
                <button aria-label="شيل التبديلة" class="grid h-11 w-11 place-items-center rounded-full text-mute" onClick={() => removeMove(g, i)}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
          {g === 0 && (
            <RecordButton
              team={team}
              moves={moves[0] ?? []}
              onDone={() => {
                setMoves((m) => [[], ...m.slice(1)]);
                setForce((f) => f + 1);
              }}
            />
          )}
        </Card>
      )}

      {picking !== null && (
        <Card id="picker" title={<span>بدّل <Name>{pm.get(picking)?.name ?? ''}</Name></span>} action={<button class="min-h-11 px-2 text-sm text-mute" onClick={() => setPicking(null)}>إلغاء</button>}>
          <p class="mb-2 text-xs text-mute">جنب كل لاعب: تقييم فريقك لو دخل (والفرق)، و"ن" = فرق نقطه المتوقعة. مترتبين بالتقييم.</p>
          <input
            dir="auto"
            placeholder="دوّر بالاسم (بالإنجليزي)"
            value={q}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
            class="mb-2 min-h-11 w-full rounded-xl border border-line bg-bg px-3 outline-none focus:border-brand"
          />
          <ul class="max-h-80 divide-y divide-line overflow-y-auto">
            {shown.map(({ p, d }) => {
              const cs = candScore.get(p.id);
              const dr = cs !== undefined && baseScore !== null ? cs - baseScore : null;
              return (
                <li key={p.id}>
                  <button class="flex min-h-11 w-full items-center justify-between gap-2 px-1 text-start text-sm" onClick={() => addMove(p.id)}>
                    <span class="min-w-0">
                      <Name>{p.name}</Name> <span class="text-xs text-mute">{teams[p.team]} · {money(p.price)}</span>
                    </span>
                    <span class="flex shrink-0 items-center gap-2">
                      <span class="text-xs text-mute"><bdi dir="ltr">{d >= 0 ? '+' : ''}{x1(d)}</bdi> ن</span>
                      {dr !== null ? (
                        <span class={`min-w-16 rounded-lg px-2 py-0.5 text-center text-xs font-semibold ${dr > 0.05 ? 'bg-brand/15 text-brand' : dr < -0.05 ? 'bg-bad/10 text-bad' : 'bg-card2 text-mute'}`}>
                          {Math.round(cs!)} <bdi dir="ltr">({dr >= 0 ? '+' : ''}{x1(dr)})</bdi>
                        </span>
                      ) : (
                        <span class="min-w-16 text-center text-xs text-mute">…</span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
            {!candidates.length && <li class="py-3 text-center text-sm text-mute">مفيش حد في الميزانية</li>}
          </ul>
        </Card>
      )}

      <Card title={`فريقك في الجولة ${r.gws[g]}`}>
        {POS_ORDER.map((pos) => (
          <div key={pos} class="mb-2">
            <div class="mb-1 text-xs text-mute">{POS_LABEL[pos]}</div>
            <ul class="divide-y divide-line rounded-xl border border-line">
              {state.squad
                .map((id) => pm.get(id)!)
                .filter((p) => p && p.pos === pos)
                .sort((a, b) => b.xp[g]! - a.xp[g]!)
                .map((p) => (
                  <li key={p.id} class={`flex min-h-11 items-center justify-between gap-2 px-3 ${inXi.has(p.id) ? '' : 'opacity-60'}`}>
                    <span class="min-w-0 text-sm">
                      {lineup?.captain === p.id && <span class="me-1 rounded bg-brand px-1 text-[12px] font-bold text-bg">C</span>}
                      <Name>{p.name}</Name> <span class="text-xs text-mute">{teams[p.team]} · {money(state.sell.get(p.id) ?? p.price)}</span>
                    </span>
                    <span class="flex shrink-0 items-center gap-2">
                      <span class="text-sm">{x1(p.xp[g] ?? 0)}</span>
                      <button class="min-h-9 rounded-lg border border-line bg-card2 px-2 text-xs" onClick={() => setPicking(p.id)}>
                        بدّل
                      </button>
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        ))}
        <p class="text-xs text-mute">الباهت = على البنش في الجولة دي.</p>
      </Card>

      <div class="grid grid-cols-2 gap-2">
        <Btn kind="ghost" onClick={() => setMoves(r.gws.map(() => []))}>
          امسح الكل
        </Btn>
        <Btn onClick={useAsPlan} disabled={!res?.valid}>
          خلّي دي خطتي
        </Btn>
      </div>
      {msg && <p class="text-center text-sm text-brand">{msg}</p>}
    </main>
  );
}

const BAND_TEXT = { great: 'text-brand', good: 'text-brand2', ok: 'text-warn', poor: 'text-bad' } as const;
const LINES: [Position, string][] = [['GKP', 'حراسة'], ['DEF', 'دفاع'], ['MID', 'وسط'], ['FWD', 'هجوم']];

/** تقييم فريقك قبل تبديلات الجولة وبعدها: الرقم من 100، والفرق، وبعد الخصم، وكل خط كسب أو خسر كام */
function RatingBox(p: { score: { before: SquadScore; after: SquadScore } | null; ready: boolean; error: string; hits: number; moved: boolean; from: number; to: number }) {
  const title = (
    <span>
      تقييم فريقك <span class="text-xs font-normal text-mute">من 100</span>
    </span>
  );
  const action = (
    <button class="min-h-11 px-1 text-sm text-brand" onClick={() => navigate('/rating')}>
      التفاصيل ←
    </button>
  );
  if (!p.score)
    return (
      <Card title={title} action={action}>
        {p.error && p.error !== 'pending' ? <p class="text-sm text-bad">مش قادر أحسب التقييم: {p.error}</p> : <p class="text-sm text-mute">بحسب أحسن 15 بنفس فلوسك (أول مرة بس، كام ثانية)…</p>}
      </Card>
    );
  const { before: b, after: a } = p.score;
  const d = a.score - b.score;
  const big = (n: number) => <span class={`text-3xl font-bold ${BAND_TEXT[ratingBand(n)]}`}>{Math.round(n)}</span>;
  return (
    <Card title={title} action={action}>
      {p.moved ? (
        <div class="flex items-center justify-center gap-3">
          <div class="text-center">
            <div class="text-xs text-mute">قبل</div>
            {big(b.score)}
          </div>
          <span class="text-xl text-mute">←</span>
          <div class="text-center">
            <div class="text-xs text-mute">بعد تبديلاتك</div>
            {big(a.score)}
          </div>
          <span class={`rounded-xl px-2.5 py-1 text-lg font-bold ${d > 0.05 ? 'bg-brand/15 text-brand' : d < -0.05 ? 'bg-bad/10 text-bad' : 'bg-card2 text-mute'}`}>
            <bdi dir="ltr">{`${d >= 0 ? '+' : ''}${x1(d)}`}</bdi>
          </span>
        </div>
      ) : (
        <div class="flex items-center gap-3">
          {big(a.score)}
          <p class="text-sm text-mute">دوس "بدّل" على أي لاعب، وهتشوف التقييم بيتغير إزاي قبل ما تأكد.</p>
        </div>
      )}
      {p.moved && p.hits > 0 && (
        <p class={`mt-2 text-center text-sm ${a.net >= b.score ? 'text-brand' : 'text-bad'}`}>
          بعد خصم الـ -{p.hits * 4}: {Math.round(a.net)} {a.net >= b.score ? '(لسه أحسن من قبل)' : '(الخصم أكبر من المكسب)'}
        </p>
      )}
      {p.moved && (
        <div class="mt-3 grid grid-cols-4 gap-1.5 text-center">
          {LINES.map(([pos, label]) => {
            const x = a.lines[pos] - b.lines[pos];
            return (
              <div key={pos} class="rounded-xl bg-card2 py-1.5">
                <div class="text-xs text-mute">{label}</div>
                <div class={`text-sm font-semibold ${x > 0.05 ? 'text-brand' : x < -0.05 ? 'text-bad' : 'text-mute'}`}>
                  <bdi dir="ltr">{Math.abs(x) < 0.05 ? '=' : `${x > 0 ? '+' : ''}${x1(x)}`}</bdi>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p class="mt-2 text-xs text-mute">
        قدام أحسن 15 تقدر تجيبهم بنفس فلوسك، على الجولات ج{p.from}–ج{p.to}. وفرق الخطوط بالنقط المتوقعة في الـ 11 (بالكابتن).
      </p>
    </Card>
  );
}

