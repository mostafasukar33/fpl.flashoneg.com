/**
 * تقييم الفريق (جلسة "تقييم الفريق"):
 *  - الرقم الكلي من 100 = نقط أحسن 11 لفريقك (بالكابتن) على الأفق بالأوزان ÷ نقط أحسن 15 ممكن تتبني بنفس فلوسك
 *    (فلوس البيع + البنك) بالـ MILP (`bestSquad`). لو مفيش solver: greedy، والنتيجة "تقريبي".
 *  - قدام الفريق "النمطي" (أكتر 15 لاعب اختيارًا في حدود نفس الفلوس والمراكز و3 من كل فريق).
 *  - كل خط (الحارس، والدفاع، والوسط، والهجوم) قدام أحسن خط بنفس فلوس الخط ده.
 *  - نقط الضعف: اللعيبة اللي تبديلهم بأحسن واحد بفلوسهم بيعلّي نقط الفريق أكتر، ولكل واحد السبب.
 *  - البنش، والاعتماد على كابتن واحد، وصعوبة الماتشات، والفلوس.
 *
 * الحسبة دي مبتغيرش أي حاجة في المساعد ولا الخطة: بتقرا التوقعات وبس.
 */
import type { Position } from '../scoring/points';
import { bestLineup, HORIZON_WEIGHTS, planNext, type Lineup, type Move, type PlanInput, type PlanPlayer } from './solver';
import { bestSquad } from './chips';
import { planNextMilp, type LpSolver } from './milp';
import { fdrScore, type FdrRow } from '../analysis/analysis';

/**
 * طرق الحساب اللي اتجربت في (ب):
 *  - ratio: نسبة نقط فريقك من نقط الأحسن، بأوزان الأفق العادية (1، 0.9، ... 0.5).
 *  - diff: الفرق بالنقط قدام الأحسن (100 + الفرق).
 *  - ratioSteep: نفس النسبة، بس الجولات البعيدة وزنها أقل (1، 0.75، 0.55، 0.4، 0.3، 0.2).
 */
export type RatingMethod = 'ratio' | 'diff' | 'ratioSteep';
export const RATING_WEIGHTS: Record<RatingMethod, number[]> = {
  ratio: HORIZON_WEIGHTS,
  diff: HORIZON_WEIGHTS,
  ratioSteep: [1, 0.75, 0.55, 0.4, 0.3, 0.2],
};
/** الطريقة اللي دخلت الأبلكيشن (اتختارت بالأرقام في `npm run rating-check`، الجدول في docs/MODEL.md) */
export const RATING_METHOD: RatingMethod = 'ratio';

export type WeakReason = 'injury' | 'blank' | 'fixtures' | 'overpriced' | 'falling' | 'better';

export interface RatingInput {
  players: PlanPlayer[];
  /** الفريق بفلوس البيع */
  squad: { id: number; sell: number }[];
  bank: number;
  gws: number[];
  method?: RatingMethod;
  solver?: LpSolver | null;
  /** ميل السعر الليلة: موجب = هيعلى، سالب = هينزل (توقع FPL، D26). 0 أو مش موجود = ثابت */
  priceTrend?: Map<number, number>;
  /** عدد ماتشات كل فريق في كل جولة (البلانك والدبل) */
  fixtureCount?: Record<number, Record<number, number>>;
  /** سهولة ماتشات كل فريق في الأفق (0 أصعب، 1 أسهل)، من جدول الصعوبة بتاعنا (`fixtureEase`) */
  ease?: Map<number, { att: number; def: number }>;
  /** الرقم الكلي بس (للتجارب): من غير الخطوط ونقط الضعف والبنش */
  light?: boolean;
}

export interface LineRating {
  pos: Position;
  /** من 100 */
  score: number;
  pts: number;
  bestPts: number;
  /** فلوس الخط (فلوس البيع) */
  budget: number;
  /** عدد الأساسيين اللي اتقارنوا (من تشكيلتك في الجولة الجاية) */
  starters: number;
  players: number[];
  /** أحسن خط بنفس الفلوس (الأساسيين بس) */
  best: number[];
}

export interface WeakSpot {
  id: number;
  /** النقط اللي فريقك بيخسرها على الأفق (بالأوزان) قدام أحسن بديل بفلوسه */
  loss: number;
  reasons: WeakReason[];
  /** أحسن بديل بنفس الفلوس */
  better: number | null;
}

export interface TeamRating {
  /** من 100 */
  score: number;
  /** بالـ MILP (true) ولا greedy (تقريبي) */
  exact: boolean;
  method: RatingMethod;
  /** نقط أحسن 11 لفريقك (بالكابتن) على الأفق بالأوزان */
  teamPts: number;
  bestPts: number;
  bestSquad: number[];
  /** الفلوس كلها: فلوس البيع + البنك */
  budget: number;
  /** مجموع النقط المتوقعة على الأفق من غير أوزان (للعرض) */
  teamRaw: number;
  bestRaw: number;
  typical: { pts: number; diff: number; squad: number[]; score: number } | null;
  lines: LineRating[];
  weak: WeakSpot[];
  bench: { ids: number[]; pts: number; bestPts: number; score: number; best: number[] } | null;
  captain: { perGw: { gw: number; first: number; second: number; firstXp: number; secondXp: number; gap: number }[]; avgGap: number; reliant: boolean; mainId: number } | null;
  fixtures: { score: number; blanks: number; doubles: number } | null;
  money: { value: number; sell: number; bank: number; rising: number[]; falling: number[] };
}

const POS: Position[] = ['GKP', 'DEF', 'MID', 'FWD'];
const COUNT: Record<Position, number> = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };

/** نقط أحسن 11 (بالكابتن) لفريق على الأفق بالأوزان */
export function squadPoints(squad: number[], weights: number[], xpOf: (id: number, g: number) => number, posOf: (id: number) => Position): number {
  let v = 0;
  for (let g = 0; g < weights.length; g++) if (weights[g]) v += weights[g]! * bestLineup(squad, g, xpOf, posOf).points;
  return v;
}

/** سهولة ماتشات كل فريق على أول n جولة: ترتيبه بين الفرق من 0 (أصعب) لـ 1 (أسهل)، للهجوم والدفاع */
export function fixtureEase(fdr: FdrRow[], n: number): Map<number, { att: number; def: number }> {
  const rank = (kind: 'att' | 'def') => {
    const s = fdr.map((r) => ({ team: r.team, v: fdrScore(r, n, kind) })).sort((a, b) => a.v - b.v);
    return new Map(s.map((x, k) => [x.team, s.length > 1 ? k / (s.length - 1) : 0.5]));
  };
  const a = rank('att');
  const d = rank('def');
  return new Map(fdr.map((r) => [r.team, { att: a.get(r.team)!, def: d.get(r.team)! }]));
}

/** الفريق "النمطي": أكتر 15 اختيارًا (الملكية) في حدود الفلوس والمراكز و3 من كل فريق */
export function typicalSquad(players: PlanPlayer[], budget: number): number[] {
  const byPrice = [...players].sort((a, b) => a.price - b.price);
  // أرخص طريقة نكمّل بيها الأماكن الفاضية (بقاعدة 3 من كل فريق ومن غير اللي اخترناهم)
  const fillCost = (need: Record<Position, number>, counts: Map<number, number>, taken: Set<number>) => {
    const n = { ...need };
    const c = new Map(counts);
    let cost = 0;
    let left = POS.reduce((a, pos) => a + n[pos], 0);
    for (const p of byPrice) {
      if (!left) break;
      if (n[p.pos] <= 0 || taken.has(p.id) || (c.get(p.team) ?? 0) >= 3) continue;
      n[p.pos]--;
      left--;
      cost += p.price;
      c.set(p.team, (c.get(p.team) ?? 0) + 1);
    }
    return left ? Infinity : cost;
  };
  const need: Record<Position, number> = { ...COUNT };
  const counts = new Map<number, number>();
  const taken = new Set<number>();
  let spent = 0;
  for (const p of [...players].sort((a, b) => b.owned - a.owned || b.price - a.price)) {
    if (need[p.pos] <= 0 || (counts.get(p.team) ?? 0) >= 3) continue;
    need[p.pos]--;
    counts.set(p.team, (counts.get(p.team) ?? 0) + 1);
    taken.add(p.id);
    if (spent + p.price + fillCost(need, counts, taken) <= budget) {
      spent += p.price;
      if (taken.size === 15) break;
      continue;
    }
    need[p.pos]++;
    counts.set(p.team, counts.get(p.team)! - 1);
    taken.delete(p.id);
  }
  return [...taken];
}

/** أحسن k لاعبين (بقيمتهم) من مرشحين في حدود فلوس (knapsack بالظبط على الفلوس بالعشرات) */
function bestK(cands: { id: number; cost: number; v: number }[], k: number, budget: number): { v: number; ids: number[] } {
  if (k <= 0) return { v: 0, ids: [] };
  const B = Math.max(0, Math.floor(budget));
  // dp[j][b] = أحسن قيمة لـ j لاعب بفلوس b بالظبط أو أقل
  const NEG = -1e9;
  let dp: Float64Array[] = Array.from({ length: k + 1 }, (_, j) => new Float64Array(B + 1).fill(j === 0 ? 0 : NEG));
  const choice: Int32Array[][] = [];
  cands.forEach((c, i) => {
    const nd = dp.map((row) => row.slice());
    const ch = Array.from({ length: k + 1 }, () => new Int32Array(B + 1).fill(-1));
    for (let j = 1; j <= k; j++)
      for (let b = c.cost; b <= B; b++) {
        const v = dp[j - 1]![b - c.cost]! + c.v;
        if (v > nd[j]![b]!) {
          nd[j]![b] = v;
          ch[j]![b] = i;
        }
      }
    choice.push(ch);
    dp = nd;
  });
  let bestB = -1;
  for (let b = 0; b <= B; b++) if (dp[k]![b]! > NEG / 2 && (bestB < 0 || dp[k]![b]! > dp[k]![bestB]!)) bestB = b;
  if (bestB < 0) return { v: 0, ids: [] };
  // نرجع ورا عشان نعرف مين اتختار
  const ids: number[] = [];
  let j = k;
  let b = bestB;
  for (let i = cands.length - 1; i >= 0 && j > 0; i--) {
    if (choice[i]![j]![b] === i) {
      ids.push(cands[i]!.id);
      b -= cands[i]!.cost;
      j--;
    }
  }
  return { v: dp[k]![bestB]!, ids };
}

export function rateTeam(i: RatingInput): TeamRating {
  const method = i.method ?? RATING_METHOD;
  const weights = RATING_WEIGHTS[method].slice(0, i.gws.length);
  const pm = new Map(i.players.map((p) => [p.id, p]));
  const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => pm.get(id)?.pos ?? 'MID';
  const sell = new Map(i.squad.map((s) => [s.id, s.sell]));
  const ids = i.squad.map((s) => s.id);
  const budget = i.bank + i.squad.reduce((a, s) => a + s.sell, 0);
  const costOf = (p: PlanPlayer) => sell.get(p.id) ?? p.price;
  const hz = (id: number) => weights.reduce((a, w, g) => a + w * xpOf(id, g), 0);
  const raw = (sq: number[]) => squadPoints(sq, i.gws.map(() => 1), xpOf, posOf);

  const teamPts = squadPoints(ids, weights, xpOf, posOf);
  const best = bestSquad(i.players, { budget, weights, costOf }, i.solver);
  let bestPts = squadPoints(best.squad, weights, xpOf, posOf);
  let bestIds = best.squad;
  // الأحسن عمره ما يقل عن فريقك نفسه (فريقك ممكن يتبني بنفس الفلوس)
  if (teamPts > bestPts) {
    bestPts = teamPts;
    bestIds = ids;
  }
  const score = method === 'diff' ? Math.max(0, 100 + (teamPts - bestPts)) : bestPts > 0 ? Math.min(100, (100 * teamPts) / bestPts) : 0;

  const money = {
    value: ids.reduce((a, id) => a + (pm.get(id)?.price ?? 0), 0),
    sell: budget - i.bank,
    bank: i.bank,
    rising: ids.filter((id) => (i.priceTrend?.get(id) ?? 0) > 0),
    falling: ids.filter((id) => (i.priceTrend?.get(id) ?? 0) < 0),
  };
  const out: TeamRating = {
    score, exact: best.exact, method, teamPts, bestPts, bestSquad: bestIds, budget, teamRaw: raw(ids), bestRaw: raw(bestIds),
    typical: null, lines: [], weak: [], bench: null, captain: null, fixtures: null, money,
  };
  if (i.light) return out;

  // ── الفريق النمطي ──
  const typ = typicalSquad(i.players, budget);
  if (typ.length === 15) {
    const t = squadPoints(typ, weights, xpOf, posOf);
    out.typical = { pts: t, diff: teamPts - t, squad: typ, score: bestPts > 0 ? Math.min(100, (100 * t) / bestPts) : 0 };
  }

  // ── الخطوط ──
  const lu0 = bestLineup(ids, 0, xpOf, posOf);
  const byPos = new Map<Position, PlanPlayer[]>();
  for (const p of i.players) (byPos.get(p.pos) ?? byPos.set(p.pos, []).get(p.pos)!).push(p);
  const priced = (p: PlanPlayer) => ({ id: p.id, cost: costOf(p), v: hz(p.id) });
  for (const pos of POS) {
    const mine = ids.filter((id) => posOf(id) === pos);
    const k = Math.max(1, lu0.xi.filter((id) => posOf(id) === pos).length);
    const lineBudget = mine.reduce((a, id) => a + (sell.get(id) ?? 0), 0);
    const all = byPos.get(pos) ?? [];
    // البنش في الخط: أرخص لعيبة في المركز (عشان الأحسن يتبني بنفس فلوس الخط كله)
    const fodder = all.map((p) => p.price).sort((a, b) => a - b).slice(0, COUNT[pos] - k).reduce((a, b) => a + b, 0);
    const cands = [...all].sort((a, b) => hz(b.id) - hz(a.id)).slice(0, 45);
    for (const id of mine) if (!cands.some((c) => c.id === id) && pm.get(id)) cands.push(pm.get(id)!);
    const bk = bestK(cands.map(priced), k, lineBudget - fodder);
    const mineTop = [...mine].sort((a, b) => hz(b) - hz(a)).slice(0, k);
    const pts = mineTop.reduce((a, id) => a + hz(id), 0);
    const bestLine = Math.max(bk.v, pts);
    out.lines.push({ pos, score: bestLine > 0 ? Math.min(100, (100 * pts) / bestLine) : 100, pts, bestPts: bestLine, budget: lineBudget, starters: k, players: mine, best: bk.v >= pts ? bk.ids : mineTop });
  }

  // ── نقط الضعف: أحسن بديل بفلوس اللاعب (فلوس بيعه + البنك)، والمكسب على نقط الفريق كله ──
  const teamCount = new Map<number, number>();
  for (const id of ids) teamCount.set(pm.get(id)?.team ?? -1, (teamCount.get(pm.get(id)?.team ?? -1) ?? 0) + 1);
  const inSquad = new Set(ids);
  const blanksOf = (team: number) => (i.fixtureCount ? i.gws.filter((g) => i.fixtureCount![g] && (i.fixtureCount![g]![team] ?? 0) === 0).length : 0);
  // متوسط متوقع اللعيبة اللي في نفس السعر تقريبًا (±0.5 مليون) ونفس المركز: عشان "غالي على متوقعه"
  const peerHz = (p: PlanPlayer) => {
    const peers = (byPos.get(p.pos) ?? []).filter((q) => Math.abs(q.price - p.price) <= 5 && q.pStart >= 0.5).map((q) => hz(q.id)).sort((a, b) => a - b);
    return peers.length >= 3 ? peers[Math.floor(peers.length / 2)]! : null;
  };
  const weak: WeakSpot[] = [];
  for (const id of ids) {
    const p = pm.get(id);
    if (!p) continue;
    const money = (sell.get(id) ?? p.price) + i.bank;
    const alts = (byPos.get(p.pos) ?? [])
      .filter((c) => !inSquad.has(c.id) && c.price <= money && (teamCount.get(c.team) ?? 0) - (c.team === p.team ? 1 : 0) < 3)
      .sort((a, b) => hz(b.id) - hz(a.id))
      .slice(0, 6);
    let bestAlt: number | null = null;
    let gain = 0;
    for (const c of alts) {
      const g = squadPoints(ids.map((x) => (x === id ? c.id : x)), weights, xpOf, posOf) - teamPts;
      if (g > gain) {
        gain = g;
        bestAlt = c.id;
      }
    }
    const reasons: WeakReason[] = [];
    if (p.pStart < 0.5) reasons.push('injury');
    if (blanksOf(p.team) > 0) reasons.push('blank');
    else if (i.ease) {
      const e = i.ease.get(p.team);
      if (e && (p.pos === 'GKP' || p.pos === 'DEF' ? e.def : e.att) < 0.25) reasons.push('fixtures');
    }
    const ph = peerHz(p);
    if (p.price >= 65 && ph !== null && hz(id) < 0.75 * ph) reasons.push('overpriced');
    if ((i.priceTrend?.get(id) ?? 0) < 0) reasons.push('falling');
    if (!reasons.length) reasons.push('better');
    weak.push({ id, loss: gain, reasons, better: bestAlt });
  }
  weak.sort((a, b) => b.loss - a.loss);
  const sig = weak.filter((w) => w.loss >= 0.5);
  out.weak = (sig.length >= 3 ? sig.slice(0, 5) : weak.filter((w) => w.loss > 0).slice(0, 3));

  // ── البنش: متوقعه على الأفق، قدام أحسن بنش بنفس فلوسه (حارس + 3) ──
  const benchIds = lu0.bench;
  if (benchIds.length === 4) {
    const benchPts = (sq: number[]) => {
      let v = 0;
      for (let g = 0; g < weights.length; g++) for (const id of bestLineup(sq, g, xpOf, posOf).bench) v += weights[g]! * xpOf(id, g);
      return v;
    };
    const pts = benchPts(ids);
    const benchBudget = benchIds.reduce((a, id) => a + (sell.get(id) ?? 0), 0);
    const outfield = i.players.filter((p) => p.pos !== 'GKP').sort((a, b) => hz(b.id) - hz(a.id)).slice(0, 80).map(priced);
    let bestB = { v: 0, ids: [] as number[] };
    for (const gk of (byPos.get('GKP') ?? []).sort((a, b) => hz(b.id) - hz(a.id)).slice(0, 12)) {
      const r = bestK(outfield, 3, benchBudget - costOf(gk));
      if (r.ids.length === 3 && r.v + hz(gk.id) > bestB.v) bestB = { v: r.v + hz(gk.id), ids: [gk.id, ...r.ids] };
    }
    const bp = Math.max(bestB.v, pts);
    out.bench = { ids: benchIds, pts, bestPts: bp, score: bp > 0 ? Math.min(100, (100 * pts) / bp) : 100, best: bestB.ids };
  }

  // ── الكابتن: الفرق بين أحسن كابتن والتاني في كل جولة ──
  const perGw = i.gws.map((gw, g) => {
    const lu = bestLineup(ids, g, xpOf, posOf);
    const r = [...lu.xi].sort((a, b) => xpOf(b, g) - xpOf(a, g));
    const f = r[0]!;
    const s = r[1] ?? f;
    return { gw, first: f, second: s, firstXp: xpOf(f, g), secondXp: xpOf(s, g), gap: xpOf(f, g) - xpOf(s, g) };
  });
  const avgGap = perGw.reduce((a, x) => a + x.gap, 0) / Math.max(1, perGw.length);
  const freq = new Map<number, number>();
  for (const x of perGw) freq.set(x.first, (freq.get(x.first) ?? 0) + 1);
  const [mainId, mainN] = [...freq.entries()].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  out.captain = { perGw, avgGap, mainId, reliant: mainN >= Math.ceil(perGw.length * 0.66) && avgGap >= 1.5 };

  // ── الماتشات ──
  let blanks = 0;
  let doubles = 0;
  if (i.fixtureCount)
    for (const g of i.gws)
      for (const id of ids) {
        const c = i.fixtureCount[g];
        if (!c) continue;
        const n = c[pm.get(id)?.team ?? -1] ?? 0;
        if (n === 0) blanks++;
        if (n >= 2) doubles++;
      }
  if (i.ease) {
    const e = lu0.xi.map((id) => {
      const x = i.ease!.get(pm.get(id)?.team ?? -1);
      return x ? (posOf(id) === 'GKP' || posOf(id) === 'DEF' ? x.def : x.att) : 0.5;
    });
    out.fixtures = { score: Math.round((100 * e.reduce((a, b) => a + b, 0)) / Math.max(1, e.length)), blanks, doubles };
  } else if (i.fixtureCount) out.fixtures = { score: 50, blanks, doubles };

  return out;
}

/** لون الرقم: أخضر 90 أو أكتر، أصفر من 80، برتقالي من 70، وأحمر أقل من كده */
export function ratingBand(score: number): 'great' | 'good' | 'ok' | 'poor' {
  return score >= 90 ? 'great' : score >= 80 ? 'good' : score >= 70 ? 'ok' : 'poor';
}

export const WEAK_LABEL: Record<WeakReason, string> = {
  injury: 'مصاب أو مش أكيد يبدأ',
  blank: 'فريقه عنده بلانك',
  fixtures: 'ماتشات صعبة',
  overpriced: 'غالي على متوقعه',
  falling: 'سعره هينزل',
  better: 'فيه أحسن منه بفلوسه',
};

export interface RatingUpgrade {
  kind: 'one' | 'two' | 'hit';
  moves: Move[];
  hits: number;
  /** التقييم بعد التبديلات (قدام نفس "الأحسن"، لأن الفلوس كلها مبتتغيرش بالتبديل) */
  score: number;
  /** نقط زيادة على الأفق بالأوزان (قبل الـ -4) */
  gain: number;
}

/**
 * "علّي تقييمك" (د): من غير أي حسبة جديدة، بالمساعد نفسه (planNextMilp لو فيه solver، وإلا planNext):
 *  - تبديلة واحدة: اختيار "آمن" لو عندك تبديلة مجانية واحدة.
 *  - تبديلتين: اختيار "آمن" لو عندك اتنين.
 *  - "-4؟": اختيار "جريء" بتبديلاتك المجانية الحقيقية، لو فيه -4 وعدّى هامش المساعد (D41).
 */
export function ratingUpgrades(i: PlanInput, rating: Pick<TeamRating, 'bestPts' | 'teamPts' | 'method'>, solver?: LpSolver | null): RatingUpgrade[] {
  const weights = RATING_WEIGHTS[rating.method].slice(0, i.gws.length);
  const pm = new Map(i.players.map((p) => [p.id, p]));
  const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => pm.get(id)?.pos ?? 'MID';
  // نفس عدد التبديلات المجانية = نفس الحسبة: مرة واحدة بس
  const memo = new Map<number, ReturnType<typeof planNext>>();
  const run = (ft: number) => memo.get(ft) ?? memo.set(ft, solve(ft)).get(ft)!;
  const solve = (ft: number) => {
    const inp = { ...i, ft };
    try {
      return solver ? planNextMilp(inp, solver, 40, 8) : planNext(inp);
    } catch {
      return planNext(inp);
    }
  };
  const after = (moves: Move[]) => moves.reduce((sq, m) => sq.map((x) => (x === m.out ? m.in : x)), i.squad.map((s) => s.id));
  const make = (kind: RatingUpgrade['kind'], moves: Move[], hits: number): RatingUpgrade => {
    const pts = squadPoints(after(moves), weights, xpOf, posOf);
    return { kind, moves, hits, gain: pts - rating.teamPts, score: rating.bestPts > 0 ? Math.min(100, (100 * pts) / rating.bestPts) : 0 };
  };
  const out: RatingUpgrade[] = [];
  const key = (m: Move[]) => m.map((x) => `${x.out}>${x.in}`).sort().join(',');
  const one = run(1).options.find((o) => o.kind === 'safe' && o.moves.length === 1);
  if (one) out.push(make('one', one.moves, 0));
  const two = run(2).options.find((o) => o.kind === 'safe' && o.moves.length === 2);
  if (two && (!one || key(two.moves) !== key(one.moves))) out.push(make('two', two.moves, 0));
  const bold = run(i.ft).options.find((o) => o.kind === 'bold' && o.hits > 0);
  if (bold) out.push(make('hit', bold.moves, bold.hits));
  return out;
}

// ───────────── تقييم تشكيلة بسرعة (للمخطط) ─────────────

export interface SquadScore {
  /** من 100 قدام أحسن 15 (من غير الخصم) */
  score: number;
  /** بعد خصم الـ -4 */
  net: number;
  pts: number;
  /** نقط كل خط في الـ 11 (بالكابتن وبأوزان الأفق) */
  lines: Record<Position, number>;
}

/**
 * يقيّم تشكيلة قدام أحسن 15 اللي اتحسبت مرة في التقييم، من غير MILP تاني (سريع: ينفع لـ 25 بديل مرة واحدة).
 * from: أول جولة بتتحسب (تبديلات جولة متأخرة في المخطط)، وhits: عدد الـ -4 في الجولة دي.
 */
export function scoreSquad(
  squad: number[], best: number[], weights: number[], xpOf: (id: number, g: number) => number, posOf: (id: number) => Position, from = 0, hits = 0,
): SquadScore {
  const w = weights.map((x, g) => (g >= from ? x : 0));
  const pts = squadPoints(squad, w, xpOf, posOf);
  const bestPts = Math.max(squadPoints(best, w, xpOf, posOf), pts);
  const lines: Record<Position, number> = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
  for (let g = 0; g < w.length; g++) {
    if (!w[g]) continue;
    const lu = bestLineup(squad, g, xpOf, posOf);
    for (const id of lu.xi) lines[posOf(id)] += w[g]! * xpOf(id, g) * (id === lu.captain ? 2 : 1);
  }
  const pen = 4 * hits * (w[from] ?? 0);
  return {
    score: bestPts > 0 ? Math.min(100, (100 * pts) / bestPts) : 0,
    net: bestPts > 0 ? Math.max(0, Math.min(100, (100 * (pts - pen)) / bestPts)) : 0,
    pts,
    lines,
  };
}

// ───────────── التجربة على الملعب ("تقييمي"، D58) ─────────────

/** بديل للاعب في التجربة: تقييم فريقك لو دخل مكانه، والفلوس */
export interface SwapOption {
  id: number;
  /** تقييم فريقك لو دخل مكانه (من 100، من غير الخصم) */
  score: number;
  /** الفلوس الناقصة عشان تجيبه (0 = فلوسك تكفي) */
  short: number;
  /** عندك 3 من ناديه (FPL مبيسمحش بأكتر) */
  club: boolean;
  /** نقطه المتوقعة على الأفق (من غير أوزان، للعرض) */
  raw: number;
  /** ده اللي الأبلكيشن كان مقترحه للاعب ده */
  pin: boolean;
}

export interface SwapOptionsInput {
  players: Map<number, PlanPlayer>;
  /** تشكيلتك في التجربة دلوقتي (15) */
  squad: number[];
  /** اللاعب اللي هيخرج */
  out: number;
  /** الفلوس المتاحة للداخل: فلوس بيع الخارج + البنك */
  budget: number;
  /** أحسن 15 بنفس فلوسك (من التقييم) */
  best: number[];
  weights: number[];
  /** اقتراح الأبلكيشن (أحسن بديل في نقط الضعف أو "علّي تقييمك"): بيطلع الأول */
  pin?: number | null;
  /** بحث بالاسم: بيرجّع كل اللي اسمهم فيه الكلمة (حتى اللي فلوسك مش هتكفيهم أو ناديهم مليان) */
  query?: string;
  /** عدد البدايل في فلوسك (افتراضي 20) */
  fits?: number;
  /** عدد الأقوى اللي فلوسك مش هتكفيهم (افتراضي 6) */
  over?: number;
}

const normName = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * البدايل لما تشيل لاعب في التجربة: اقتراح الأبلكيشن الأول، وبعده أحسن اللي في فلوسك (مترتبين بتقييم فريقك لو دخلوا)،
 * وبعدهم الأقوى اللي فلوسك مش هتكفيهم (بس اللي هيعلّوا تقييمك عن دلوقتي)، وكل واحد بالفلوس الناقصة.
 * مبتغيرش أي حاجة: بتقرا التوقعات وبس.
 */
export function swapOptions(i: SwapOptionsInput): SwapOption[] {
  const out = i.players.get(i.out);
  if (!out) return [];
  const xpOf = (id: number, g: number) => i.players.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => i.players.get(id)?.pos ?? 'MID';
  const inSquad = new Set(i.squad);
  const clubs = new Map<number, number>();
  for (const id of i.squad) if (id !== i.out) clubs.set(i.players.get(id)?.team ?? -1, (clubs.get(i.players.get(id)?.team ?? -1) ?? 0) + 1);
  const hz = (p: PlanPlayer) => p.xp.reduce((a, x, g) => a + (i.weights[g] ?? 0) * x, 0);
  const make = (p: PlanPlayer, pin = false): SwapOption => ({
    id: p.id,
    score: scoreSquad(i.squad.map((x) => (x === i.out ? p.id : x)), i.best, i.weights, xpOf, posOf).score,
    short: Math.max(0, p.price - i.budget),
    club: (clubs.get(p.team) ?? 0) >= 3,
    raw: p.xp.reduce((a, b) => a + b, 0),
    pin,
  });
  const byScore = (a: SwapOption, b: SwapOption) => b.score - a.score || b.raw - a.raw;
  const pool = [...i.players.values()].filter((p) => p.pos === out.pos && !inSquad.has(p.id));
  const q = normName((i.query ?? '').trim());
  if (q) {
    return pool
      .filter((p) => normName(p.name).includes(q))
      .sort((a, b) => hz(b) - hz(a))
      .slice(0, 30)
      .map((p) => make(p, p.id === i.pin))
      .sort(byScore);
  }
  const pinP = i.pin != null ? i.players.get(i.pin) : undefined;
  const pinned = pinP && pinP.pos === out.pos && !inSquad.has(pinP.id) ? make(pinP, true) : null;
  const ok = pool.filter((p) => (clubs.get(p.team) ?? 0) < 3 && p.id !== pinned?.id);
  const top = (list: PlanPlayer[], n: number) => list.sort((a, b) => hz(b) - hz(a)).slice(0, n * 2).map((p) => make(p)).sort(byScore).slice(0, n);
  const fits = top(ok.filter((p) => p.price <= i.budget), i.fits ?? 20);
  const now = scoreSquad(i.squad, i.best, i.weights, xpOf, posOf).score;
  const over = top(ok.filter((p) => p.price > i.budget), i.over ?? 6).filter((o) => o.score > now + 0.05);
  return [...(pinned ? [pinned] : []), ...fits, ...over];
}

/**
 * ترتيب الملعب: الأساسيين صفوف (حارس، دفاع، وسط، هجوم) بنفس ترتيبهم في التشكيلة
 * (عشان البديل ياخد مكان اللي خرج بالظبط)، والبنش بالترتيب، والخطة (4-4-2 مثلًا).
 */
export function pitchRows(squad: number[], xi: number[], bench: number[], posOf: (id: number) => Position): { rows: number[][]; bench: number[]; formation: string } {
  const inXi = new Set(xi);
  const rows = POS.map((pos) => squad.filter((id) => inXi.has(id) && posOf(id) === pos));
  return { rows, bench: bench.filter((id) => squad.includes(id)), formation: `${rows[1]!.length}-${rows[2]!.length}-${rows[3]!.length}` };
}

/**
 * تشكيلتك زي ما انت حاططها (D60): الأساسيين والبنش بالترتيب والكابتن والنايب، من مكان كل لاعب في آخر ديدلاين (1–11 أساسي، 12–15 بنش).
 * swap: لاعب خرج ← لاعب دخل. اللي بيدخل بياخد مكان اللي خرج بالظبط (ولو كان كابتن ياخد الشارة)، زي الأبلكيشن الرسمي.
 * null لو الأماكن مش كاملة (11 + 4).
 */
export function ownLineup(
  squad: { id: number; position: number; isCaptain: boolean; isVice: boolean }[],
  swap: Map<number, number> = new Map(),
): { xi: number[]; bench: number[]; captain: number; vice: number } | null {
  const sorted = [...squad].sort((a, b) => a.position - b.position);
  const now = (s: { id: number }) => swap.get(s.id) ?? s.id;
  const xi = sorted.filter((s) => s.position >= 1 && s.position <= 11).map(now);
  const bench = sorted.filter((s) => s.position >= 12 && s.position <= 15).map(now);
  if (xi.length !== 11 || bench.length !== 4) return null;
  const cap = sorted.find((s) => s.isCaptain && s.position <= 11);
  const vice = sorted.find((s) => s.isVice && s.position <= 11);
  return { xi, bench, captain: cap ? now(cap) : xi[0]!, vice: vice ? now(vice) : xi[1]! };
}

export interface LineupDiff {
  /** مين يدخل أساسي (من الدكة) مكان مين (يقعد على الدكة). متوصلين بالمركز لو ينفع */
  swaps: { start: number; sit: number }[];
  /** الكابتن لو اتغير: من ← لـ */
  captain: { from: number; to: number } | null;
  vice: { from: number; to: number } | null;
  /** ترتيب الدكة بعد التبديلات لو مختلف عن ترتيب المقترح (الحارس الاحتياطي ثابت في الأول) */
  bench: number[] | null;
}

/**
 * الفرق بين تشكيلتك (بعد التبديلات المقترحة، كل داخل في مكان اللي خرج) والتشكيلة المقترحة (D65):
 * مين يدخل أساسي مكان مين، والكابتن والنايب، وترتيب الدكة. اللاعيبة لازم يبقوا نفس الـ 15، وإلا null.
 * التبديل بين الأساسي والدكة زي الأبلكيشن الرسمي: اللي بيقعد بياخد مكان اللي دخل على الدكة.
 */
type Places = Pick<Lineup, 'xi' | 'bench' | 'captain' | 'vice'>;
export function lineupDiff(mine: Places, plan: Places, posOf: (id: number) => Position): LineupDiff | null {
  const all = (l: Places) => [...l.xi, ...l.bench].sort((a, b) => a - b).join(',');
  if (all(mine) !== all(plan)) return null;
  const planXi = new Set(plan.xi);
  const mineXi = new Set(mine.xi);
  const start = plan.xi.filter((id) => !mineXi.has(id)); // على دكتك ولازم يلعب
  const sit = mine.xi.filter((id) => !planXi.has(id)); // بيلعب عندك ولازم يقعد
  // التوصيل: نفس المركز الأول (حارس بحارس، دفاع بدفاع...)، والباقي بالترتيب (لو التشكيل نفسه اتغير)
  const left = [...sit];
  const pairs: { start: number; sit: number }[] = [];
  const rest: number[] = [];
  for (const s of start) {
    const k = left.findIndex((o) => posOf(o) === posOf(s));
    if (k >= 0) pairs.push({ start: s, sit: left.splice(k, 1)[0]! });
    else rest.push(s);
  }
  rest.forEach((s, k) => pairs.push({ start: s, sit: left[k]! }));
  // الدكة بعد التبديل: اللي قعد بياخد مكان اللي دخل
  const benchAfter = mine.bench.map((id) => pairs.find((p) => p.start === id)?.sit ?? id);
  const sameBench = benchAfter.length === plan.bench.length && benchAfter.every((id, k) => id === plan.bench[k]);
  return {
    swaps: pairs,
    captain: mine.captain !== plan.captain ? { from: mine.captain, to: plan.captain } : null,
    vice: mine.vice !== plan.vice ? { from: mine.vice, to: plan.vice } : null,
    bench: sameBench ? null : [...plan.bench],
  };
}
