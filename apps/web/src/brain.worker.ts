/// <reference lib="webworker" />
/**
 * الحساب التقيل على الموبايل (D1): الموديل + المساعد (beam أكبر من السيرفر) + Monte Carlo للكباتن + الشيبس،
 * والـ backtest لصفحة دقة الموديل. كله في Web Worker عشان الواجهة ماتقفش.
 */
import {
  backtest, comparePlans, shortRest, nextMatches, singleMoves,
  bestLineup,
  captainPicks,
  chipAdvice,
  evaluateManual,
  expandPlayers,
  fdrTable,
  fitTeamStrength,
  metrics,
  penOrderFromStats,
  planInput,
  planNext,
  planNextMilp,
  type LpSolver,
  type Plan,
  project,
  scoringPts,
  seasonChipPlan,
  chipValues,
  fixtureCounts,
  slimFixture,
  simulate,
  chipWindows,
  type SeasonChipPlan,
  summarizePlan,
  toPlanPlayers,
  unpackFeatures,
  type ModelDataset,
  type Move,
  type PlanInput,
  type PlanPlayer,
  type Projection,
  rateTeam,
  RATING_WEIGHTS,
  scoreSquad,
  swapOptions,
  ratingUpgrades,
  fixtureEase,
  expandStats,
} from '@fpl/core';
import type { AnalysisResult, BrainRequest, ModelInputsView, OptionView, PlanResult, AccuracyResult, RatingResult, RateSquadsResult, SandboxResult, SwapOptionsResult } from './brainTypes';

let last: { input: PlanInput; players: PlanPlayer[] } | null = null;
/** آخر تقييم لفريقك: أحسن 15 والتوقعات، عشان المخطط يقيّم أي تشكيلة بسرعة */
let rateRef: { pm: Map<number, PlanPlayer>; weights: number[]; best: number[] } | null = null;

/**
 * HiGHS (MILP) بيتحمل لما شاشة الخطة تتفتح بس (الـ JS حوالي 170KB والـ wasm حوالي 4MB، ومش في التحميل المسبق).
 * لو فشل التحميل أو الحل، الـ beam search هو الاحتياطي (D33).
 */
let highsP: Promise<LpSolver | null> | null = null;
function loadHighs(): Promise<LpSolver | null> {
  highsP ??= (async () => {
    try {
      const [{ default: loader }, { default: wasmUrl }] = await Promise.all([import('highs'), import('highs/runtime?url')]);
      return (await loader({ locateFile: () => wasmUrl })) as unknown as LpSolver;
    } catch {
      highsP = null;
      return null;
    }
  })();
  return highsP;
}

async function runPlan(req: Extract<BrainRequest, { type: 'plan' }>): Promise<PlanResult> {
  const t0 = performance.now();
  const m = req.model;
  const features = unpackFeatures(m.features);
  const strength = fitTeamStrength(m.matches, m.teamIds, { forGw: m.gws[0]!.id, prior: m.prior, iterations: 20 });
  const slim = expandPlayers(m.players);
  const proj = project({ players: slim, features, strength, fixtures: m.fixtures, gws: m.gws, scoring: m.scoring, penOrder: m.penOrder ?? penOrderFromStats(m.stats), market: m.market, keepFixtures: true });
  const projById = new Map<number, Projection>(proj.map((p) => [p.id, p]));
  const players = toPlanPlayers(proj, slim);
  const allFixtures = loadFixtures();
  const pm = new Map(players.map((p) => [p.id, p]));
  const gws = m.gws.map((g) => g.id);
  const input = planInput(req.team, players, gws, req.prefs, 'device');
  const busy = shortRest(m.fixtures,gws[0]!);
  last = { input, players: input.players };
  let plan: Plan = planNext(input, true);
  let solver: PlanResult['solver'] = { kind: 'beam', ms: Math.round(performance.now() - t0), improved: [] };
  const highs = await loadHighs();
  if (highs) {
    try {
      const m = planNextMilp(input, highs, 40, 8);
      plan = { ...m, byCount: plan.byCount };
      solver = { kind: 'milp', ms: m.milp.ms, improved: m.milp.improved };
    } catch {
      // الـ beam اللي فوق هو اللي هيتعرض
    }
  }
  const pts = scoringPts(m.scoring);
  const haul = new Map<number, number>();
  const ranges = new Map<number, [number, number]>();
  const sim = (id: number) => {
    if (haul.has(id)) return;
    const pr = projById.get(id);
    if (!pr || !pr.next.length) return;
    const s = simulate(pr.next, pr.pos, pts, 3000, id);
    haul.set(id, s.pHaul);
    ranges.set(id, [s.lo, s.hi]);
  };
  const sell = new Map(req.team.squad.map((s) => [s.id, s.sell]));
  const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => pm.get(id)!.pos;

  const options: OptionView[] = plan.options.map((o) => {
    let bank = req.team.bank;
    const sl = new Map(sell);
    let squad = req.team.squad.map((s) => s.id);
    for (const mv of o.moves) {
      bank += (sl.get(mv.out) ?? 0) - (pm.get(mv.in)?.price ?? 0);
      sl.delete(mv.out);
      sl.set(mv.in, pm.get(mv.in)?.price ?? 0);
      squad = squad.map((x) => (x === mv.out ? mv.in : x));
    }
    const lineup = bestLineup(squad, 0, xpOf, posOf);
    for (const id of lineup.xi) sim(id);
    for (const mv of o.moves) sim(mv.in);
    const captains = captainPicks(lineup.xi, pm, haul, ranges);
    const chips = chipAdvice({ ...input, squad: squad.map((id) => ({ id, sell: sl.get(id) ?? 0 })), bank }, req.team.chipsLeft);
    const summary = summarizePlan({ ...plan, recommended: o.kind, lineup, squadAfter: squad }, players, chips, 'device');
    return { ...o, singles: singleMoves(input, o), lineup, captains, squadAfter: squad, bank, summary, chips };
  });

  // خطة الشيبس للموسم كله (المرحلة 8): على فريقك الحالي، بالـ MILP للفري هيت والوايلد كارد، والـ Monte Carlo للتريبل كابتن
  let season: SeasonChipPlan | null = null;
  let seasonValues: PlanResult['seasonValues'] = null;
  try {
    const fx = await allFixtures;
    const windows = chipWindows(req.team, gws[0]!);
    if (fx && windows.length) {
      const haulCache = new Map<string, { p15: number; range: [number, number] } | null>();
      const haulOf = (id: number, g: number) => {
        const key = `${id}:${g}`;
        if (!haulCache.has(key)) {
          const pr = projById.get(id);
          const preds = pr?.byGw?.[g];
          haulCache.set(key, pr && preds && preds.length ? (() => { const s = simulate(preds, pr.pos, pts, 2000, id + g * 7919, 15); return { p15: s.pHaul, range: [s.lo, s.hi] as [number, number] }; })() : null);
        }
        return haulCache.get(key)!;
      };
      const si = { plan: input, chips: windows, fixtureCount: fixtureCounts(fx), haulOf, solver: highs };
      const vals = chipValues(si);
      season = seasonChipPlan(si, vals);
      seasonValues = Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, v.map((x) => ({ gw: x.gw, gain: Math.round(x.gain * 10) / 10, exact: x.exact }))]));
      // التذكير بيقول الشيبة اللي في الخطة (السيرفر بياخد ملخص خطة الموبايل)
      for (const o of options)
        if (o.kind === plan.recommended) {
          o.summary.chips = season.items.map((it) => ({ chip: it.chip, gw: it.open || it.wait ? null : it.gw, gain: Math.round(it.gain * 10) / 10, stopEvent: it.stopEvent }));
          o.summary.chipsPlanned = true;
        }
    }
  } catch {
    // من غير خطة الشيبس: الشاشة بتعرض كارت الشيبس القديم
  }
  const comparison = comparePlans(input, plan, projById, pts, m.penOrder ?? penOrderFromStats(m.stats));
  for (const [id, stat] of expandStats(m.stats ?? [])) {
    const signal = comparison.signals[id];
    if (signal) signal.season = { xg: stat.xg, goals: stat.goals };
  }
  return {
    gws,
    players: input.players,
    facts: m.facts,
    matches: nextMatches(m.fixtures, gws[0]!, m.teamNames ?? {}),
    congested: input.players.filter(p=>busy.has(p.team)).map(p=>p.id),
    comparison,
    playersAt: m.playersAt,
    updates: slim.filter(p=>p.news || (p.chance_of_playing_next_round ?? 100)<100).map(p=>({id:p.id,news:p.news,chance:p.chance_of_playing_next_round})),
    options,
    recommended: plan.recommended,
    ft: input.ft,
    bank: input.bank,
    modelAt: m.modelAt,
    upTo: features.gw,
    solver,
    ranges: Object.fromEntries(ranges),
    season,
    seasonValues,
    ms: Math.round(performance.now() - t0),
  };
}

/** كل ماتشات الموسم (للدبل والبلانك لحد الجولة 38)، من الـ proxy بتاعنا وبكاش */
let fixturesP: Promise<ReturnType<typeof slimFixture>[] | null> | null = null;
function loadFixtures() {
  fixturesP ??= fetch('/api/fpl/fixtures/')
    .then((r) => (r.ok ? r.json() : null))
    .then((rows: Record<string, unknown>[] | null) => (rows ? rows.map(slimFixture) : null))
    .catch(() => {
      fixturesP = null;
      return null;
    });
  return fixturesP;
}

function runAnalysis(m: ModelInputsView): AnalysisResult {
  const t0 = performance.now();
  const features = unpackFeatures(m.features);
  const strength = fitTeamStrength(m.matches, m.teamIds, { forGw: m.gws[0]!.id, prior: m.prior, iterations: 20 });
  const slim = expandPlayers(m.players);
  const proj = project({ players: slim, features, strength, fixtures: m.fixtures, gws: m.gws, scoring: m.scoring, penOrder: m.penOrder ?? penOrderFromStats(m.stats), market: m.market });
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const pts = scoringPts(m.scoring);
  const gws = m.gws.map((g) => g.id);
  return {
    gws,
    fdr: fdrTable(strength, m.fixtures, gws, m.teamIds),
    xp: Object.fromEntries(proj.map((p) => [p.id, p.xp.map(r1)])),
    pStart: Object.fromEntries(proj.map((p) => [p.id, Math.round(p.rates.pStart * (p.avail[0] ?? 1) * 100) / 100])),
    // المدى الصادق للجولة الجاية (للي متوقعه 1.5 أو أكتر بس، عشان الوقت)
    range: Object.fromEntries(
      proj.filter((p) => (p.xp[0] ?? 0) >= 1.5 && p.next.length).map((p) => {
        const s = simulate(p.next, p.pos, pts, 600, p.id);
        return [p.id, [s.lo, s.hi] as [number, number]];
      }),
    ),
    ms: Math.round(performance.now() - t0),
  };
}

/**
 * تقييم الفريق (جلسة التقييم): على الموبايل زي الخطة (D12). الـ MILP لأحسن 15 بنفس الفلوس، ولو مش جاهز: greedy و"تقريبي".
 * التقييم بيقرا التوقعات بس، ومبيغيرش أي حاجة في الخطة.
 */
async function runRating(req: Extract<BrainRequest, { type: 'rating' }>): Promise<RatingResult> {
  const t0 = performance.now();
  const m = req.model;
  const features = unpackFeatures(m.features);
  const strength = fitTeamStrength(m.matches, m.teamIds, { forGw: m.gws[0]!.id, prior: m.prior, iterations: 20 });
  const slim = expandPlayers(m.players);
  const proj = project({ players: slim, features, strength, fixtures: m.fixtures, gws: m.gws, scoring: m.scoring, penOrder: m.penOrder ?? penOrderFromStats(m.stats), market: m.market });
  const players = toPlanPlayers(proj, slim);
  const gws = m.gws.map((g) => g.id);
  const [highs, fx] = await Promise.all([loadHighs(), loadFixtures()]);
  // ميل السعر الليلة من توقع FPL (D26): ±3 أو أكتر = غالبًا هيتغير
  const priceTrend = new Map<number, number>();
  for (const [id, st] of expandStats(m.stats ?? [])) if (Math.abs(st.priceLikelihood) >= 3) priceTrend.set(id, Math.sign(st.priceLikelihood));
  const ease = fixtureEase(fdrTable(strength, m.fixtures, gws, m.teamIds), gws.length);
  const fixtureCount = fx ? fixtureCounts(fx) : undefined;
  // لاعب في الفريق مش في التوقعات (اتشال من اللعبة): بتوقع صفر عشان الحساب يكمل
  const have = new Set(players.map((p) => p.id));
  const POS = ['GKP', 'DEF', 'MID', 'FWD'] as const;
  const extra = (sq: { id: number; sell: number }[]) =>
    sq.filter((s) => !have.has(s.id)).map((s) => {
      const p = slim.find((x) => x.id === s.id);
      have.add(s.id);
      return { id: s.id, name: p?.web_name ?? String(s.id), team: p?.team ?? 0, pos: POS[(p?.element_type ?? 3) - 1] ?? 'MID', price: s.sell, xp: gws.map(() => 0), pStart: 0, owned: 0 };
    });
  for (const t of [req.team, ...(req.rivals ?? [])]) players.push(...extra(t.squad));
  const rate = (t: { squad: { id: number; sell: number }[]; bank: number }) => rateTeam({ players, squad: t.squad, bank: t.bank, gws, solver: highs, priceTrend, fixtureCount, ease });
  const mine = { ...rate(req.team), key: req.team.key, name: req.team.name, approxSell: req.team.approxSell };
  if (req.upgrades) rateRef = { pm: new Map(players.map((p) => [p.id, p])), weights: RATING_WEIGHTS[mine.method].slice(0, gws.length), best: mine.bestSquad };
  let upgrades: RatingResult['upgrades'] = [];
  if (req.upgrades) {
    const input = planInput(req.upgrades, players, gws, req.prefs, 'device');
    upgrades = ratingUpgrades(input, mine, highs);
  }
  const rivals = (req.rivals ?? []).map((t) => ({ ...rate(t), key: t.key, name: t.name, approxSell: t.approxSell }));
  const ids = new Set<number>();
  for (const r of [mine, ...rivals]) {
    for (const id of [...r.bestSquad, ...(r.typical?.squad ?? []), ...r.weak.flatMap((w) => [w.id, w.better ?? 0]), ...(r.bench?.best ?? []), ...r.lines.flatMap((l) => l.best)]) ids.add(id);
  }
  for (const t of [req.team, ...(req.rivals ?? [])]) for (const s of t.squad) ids.add(s.id);
  for (const u of upgrades) for (const mv of u.moves) ids.add(mv.in);
  return { gws, players: players.filter((p) => ids.has(p.id)), mine, upgrades, rivals, exact: mine.exact, ms: Math.round(performance.now() - t0) };
}

function runRateSquads(req: Extract<BrainRequest, { type: 'rateSquads' }>): RateSquadsResult {
  const r = rateRef;
  if (!r) return { ready: false, scores: [] };
  const xpOf = (id: number, g: number) => r.pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => r.pm.get(id)?.pos ?? 'MID';
  return { ready: true, scores: req.squads.map((sq) => scoreSquad(sq, r.best, r.weights, xpOf, posOf, req.from, req.hits)) };
}

/** التجربة على الملعب: تقييم التشكيلة (بالخصم) وأحسن 11 في الجولة الجاية. مبتغيرش أي حاجة في الخطة ولا التقييم */
function runSandbox(req: Extract<BrainRequest, { type: 'sandbox' }>): SandboxResult {
  const r = rateRef;
  if (!r) return { ready: false, score: null, lineup: null, players: [] };
  const xpOf = (id: number, g: number) => r.pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => r.pm.get(id)?.pos ?? 'MID';
  const { value: _v, ...lineup } = bestLineup(req.squad, 0, xpOf, posOf);
  return {
    ready: true,
    score: scoreSquad(req.squad, r.best, r.weights, xpOf, posOf, 0, req.hits),
    lineup,
    players: req.squad.map((id) => r.pm.get(id)).filter((p): p is PlanPlayer => !!p),
  };
}

function runSwapOptions(req: Extract<BrainRequest, { type: 'swapOptions' }>): SwapOptionsResult {
  const r = rateRef;
  if (!r) return { ready: false, options: [], players: [] };
  const options = swapOptions({ players: r.pm, squad: req.squad, out: req.out, budget: req.budget, best: r.best, weights: r.weights, pin: req.pin, query: req.query });
  return { ready: true, options, players: options.map((o) => r.pm.get(o.id)!) };
}

function runManual(moves: Move[][]) {
  if (!last) return { valid: false, error: 'الخطة لسه متحسبتش', perGw: [], total: 0, baseline: 0 };
  return evaluateManual(last.input, moves);
}

async function runAccuracy(token: string): Promise<AccuracyResult> {
  const res = await fetch('/api/dataset', { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = (await res.json()) as ModelDataset & { pending?: boolean; ep: Record<string, Record<string, number>>; ours: Record<string, Record<string, number>> };
  if (d.pending) return { pending: true };
  const gws = Object.keys(d.gws).map(Number).sort((a, b) => a - b);
  const to = gws[gws.length - 1] ?? 0;
  const bt = to >= 6 ? backtest(d, 6, to) : null;
  // مقارنة بتوقعات FPL الرسمية: الجولات اللي عندنا ليها الاتنين والنتيجة الحقيقية (على اللاعبين اللي لعبت)
  const vsFpl = Object.keys(d.ep)
    .map(Number)
    .filter((g) => d.ours[g] && d.gws[g])
    .sort((a, b) => a - b)
    .map((g) => {
      const rows = d.gws[g]!.filter((r) => r.min > 0);
      const ours = rows.map((r) => d.ours[g]![r.id] ?? 0);
      const ep = rows.map((r) => d.ep[g]![r.id] ?? 0);
      const actual = rows.map((r) => r.pts);
      return { gw: g, ours: metrics(ours, actual), fpl: metrics(ep, actual) };
    });
  return { pending: false, backtest: bt, vsFpl, upTo: to };
}

self.onmessage = async (e: MessageEvent<BrainRequest & { id: number }>) => {
  const { id } = e.data;
  try {
    let result: unknown;
    if (e.data.type === 'plan') result = await runPlan(e.data);
    else if (e.data.type === 'manual') result = runManual(e.data.moves);
    else if (e.data.type === 'analysis') result = runAnalysis(e.data.model);
    else if (e.data.type === 'rating') result = await runRating(e.data);
    else if (e.data.type === 'rateSquads') result = runRateSquads(e.data);
    else if (e.data.type === 'sandbox') result = runSandbox(e.data);
    else if (e.data.type === 'swapOptions') result = runSwapOptions(e.data);
    else result = await runAccuracy(e.data.token);
    (self as unknown as Worker).postMessage({ id, ok: true, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) });
  }
};
