/**
 * نفس حسبة المساعد (planNext) بالظبط، بس بالـ MILP (برمجة خطية بأعداد صحيحة) بدل الـ beam search:
 * بيلاقي أحسن تبديلات للجولة الجاية مضمونة رياضيًا (على نفس المرشحين ونفس الهدف):
 *   الهدف = Σ وزن الجولة × (أحسن 11 + الكابتن + البنش بالأوزان الصغيرة) − 4 × الـ hits + قيمة التبديلات المجانية اللي هتتشال
 * بالقيود: 15 لاعب (2/5/5/3)، 3 من كل فريق، الفلوس بفلوس البيع الحقيقية والاحتياطي، والقفل والمنع،
 * والتشكيلة كل جولة (حارس، و3–5 دفاع، و2–5 وسط، و1–3 هجوم) والكابتن منها.
 *
 * الكود ده بيبني المسألة كنص بصيغة CPLEX LP بس، والحل نفسه بيحصل بمكتبة HiGHS (WebAssembly) على الموبايل
 * في الـ Web Worker، وبتتحمل لما شاشة الخطة تتفتح بس (D23 اتحدث في D33).
 */
import type { Position } from '../scoring/points';
import {
  bestLineup, FT_VALUE, ftValue, HORIZON_WEIGHTS, planNext, planObjective, RISK, type Move, type Plan, type PlanInput, type PlanOption, type PlanPlayer,
} from './solver';

export interface MilpModel {
  lp: string;
  /** المرشحين بالترتيب (رقم المتغير = مكانه هنا) */
  ids: number[];
  maxMoves: number;
}

/** أي مكتبة بتحل LP بنفس واجهة highs-js */
export interface LpSolver {
  solve(lp: string, opts?: Record<string, unknown>): { Status: string; ObjectiveValue: number; Columns: Record<string, { Primal: number }> };
}

const POS_COUNT: Record<Position, number> = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };
const XI_MIN: Record<Position, number> = { GKP: 1, DEF: 3, MID: 2, FWD: 1 };
const XI_MAX: Record<Position, number> = { GKP: 1, DEF: 5, MID: 5, FWD: 3 };
const BENCH_W = [0.08, 0.04, 0.02];

/** نفس اختيار المرشحين بتاع planNext: الفريق + أحسن N في كل مركز على الأفق (بالمخاطرة) */
export function milpCandidates(i: PlanInput, perPosition = 40): PlanPlayer[] {
  const weights = (i.weights ?? HORIZON_WEIGHTS).slice(0, i.gws.length);
  const mw = RISK[i.risk ?? 'balanced'].minutesWeight;
  const banned = new Set(i.banned ?? []);
  const inSquad = new Set(i.squad.map((s) => s.id));
  const hz = (p: PlanPlayer) => weights.reduce((a, w, g) => a + (p.xp[g] ?? 0) * w * (1 - mw * (1 - p.pStart)), 0);
  const per = new Map<Position, { p: PlanPlayer; h: number }[]>();
  for (const p of i.players) {
    if (inSquad.has(p.id) || banned.has(p.id)) continue;
    const h = hz(p);
    if (h <= 0) continue;
    (per.get(p.pos) ?? per.set(p.pos, []).get(p.pos)!).push({ p, h });
  }
  const out = i.players.filter((p) => inSquad.has(p.id));
  for (const arr of per.values()) out.push(...arr.sort((a, b) => b.h - a.h).slice(0, perPosition).map((x) => x.p));
  return out;
}

export function buildMilp(i: PlanInput, perPosition = 40, range: { min?: number; max?: number } = {}): MilpModel {
  const risk = i.risk ?? 'balanced';
  const weights = (i.weights ?? HORIZON_WEIGHTS).slice(0, i.gws.length);
  const mw = RISK[risk].minutesWeight;
  const cands = milpCandidates(i, perPosition);
  const ids = cands.map((p) => p.id);
  const owned = new Map(i.squad.map((s) => [s.id, s.sell]));
  const locked = new Set(i.locked ?? []);
  const maxFt = i.maxFt ?? 5;
  const maxMoves = Math.min(range.max ?? i.ft + 2, 6);
  const minMoves = range.min ?? 0;
  const G = weights.length;
  const val = (p: PlanPlayer, g: number) => (p.xp[g] ?? 0) * (1 - mw * (1 - p.pStart));
  const f = (x: number) => (Math.round(x * 1e6) / 1e6).toString();

  const obj: string[] = [];
  const cons: string[] = [];
  const bin: string[] = [];
  let ci = 0;
  const c = (s: string) => cons.push(` c${ci++}: ${s}`);

  // x_k: اللاعب k في الفريق بعد التبديلات (نفس الفريق للأفق كله، زي planNext)
  for (let k = 0; k < cands.length; k++) bin.push(`x${k}`);
  // s_k_g: أساسي، c_k_g: كابتن، b_k_g_j: البنش رقم j (لاعبين الملعب)، q_k_g: الحارس الاحتياطي
  for (let g = 0; g < G; g++) {
    const w = weights[g]!;
    for (let k = 0; k < cands.length; k++) {
      const p = cands[k]!;
      const v = val(p, g);
      bin.push(`s${k}_${g}`, `c${k}_${g}`);
      obj.push(`${f(w * v)} s${k}_${g}`, `${f(w * v)} c${k}_${g}`);
      c(`s${k}_${g} - x${k} <= 0`);
      c(`c${k}_${g} - s${k}_${g} <= 0`);
      if (p.pos === 'GKP') {
        bin.push(`q${k}_${g}`);
        obj.push(`${f(w * v * 0.02)} q${k}_${g}`);
        c(`q${k}_${g} + s${k}_${g} - x${k} <= 0`);
      } else {
        for (let j = 0; j < BENCH_W.length; j++) {
          bin.push(`b${k}_${g}_${j}`);
          obj.push(`${f(w * v * BENCH_W[j]!)} b${k}_${g}_${j}`);
        }
        c(`${BENCH_W.map((_, j) => `b${k}_${g}_${j}`).join(' + ')} + s${k}_${g} - x${k} <= 0`);
      }
    }
    const all = cands.map((_, k) => `s${k}_${g}`);
    c(`${all.join(' + ')} = 11`);
    c(`${cands.map((_, k) => `c${k}_${g}`).join(' + ')} = 1`);
    for (const pos of ['GKP', 'DEF', 'MID', 'FWD'] as Position[]) {
      const t = cands.map((p, k) => (p.pos === pos ? `s${k}_${g}` : '')).filter(Boolean);
      c(`${t.join(' + ')} >= ${XI_MIN[pos]}`);
      c(`${t.join(' + ')} <= ${XI_MAX[pos]}`);
    }
    for (let j = 0; j < BENCH_W.length; j++) {
      const t = cands.map((p, k) => (p.pos !== 'GKP' ? `b${k}_${g}_${j}` : '')).filter(Boolean);
      c(`${t.join(' + ')} <= 1`);
    }
    c(`${cands.map((p, k) => (p.pos === 'GKP' ? `q${k}_${g}` : '')).filter(Boolean).join(' + ')} <= 1`);
  }
  // الفريق: 15 لاعب بالمراكز، و3 بالكتير من كل فريق
  for (const pos of ['GKP', 'DEF', 'MID', 'FWD'] as Position[]) {
    c(`${cands.map((p, k) => (p.pos === pos ? `x${k}` : '')).filter(Boolean).join(' + ')} = ${POS_COUNT[pos]}`);
  }
  const teams = new Map<number, number[]>();
  cands.forEach((p, k) => (teams.get(p.team) ?? teams.set(p.team, []).get(p.team)!).push(k));
  for (const ks of teams.values()) if (ks.length > 3) c(`${ks.map((k) => `x${k}`).join(' + ')} <= 3`);
  // الفلوس: فلوس البيع للي بتبيعه، وسعر الشرا للي بتشتريه، والبنك بعدها >= الاحتياطي
  //   Σ(اللي جاي) سعر − Σ(اللي ماشي) فلوس بيع <= البنك − الاحتياطي
  //   اللي ماشي = 1 − x لكل لاعب في الفريق
  const buy = cands.map((p, k) => (owned.has(p.id) ? '' : `${p.price} x${k}`)).filter(Boolean);
  const keepSell = cands.map((p, k) => (owned.has(p.id) ? `${owned.get(p.id)} x${k}` : '')).filter(Boolean);
  const sellAll = [...owned.values()].reduce((a, b) => a + b, 0);
  c(`${[...buy, ...keepSell].join(' + ')} <= ${i.bank - (i.reserve ?? 0) + sellAll}`);
  // القفل والمنع
  cands.forEach((p, k) => {
    if (locked.has(p.id) && owned.has(p.id)) c(`x${k} = 1`);
  });
  // عدد التبديلات = عدد اللي داخلين؛ وz_n = 1 لو عملنا n تبديلات بالظبط (عشان الـ hits وقيمة التخزين)
  const ins = cands.map((p, k) => (owned.has(p.id) ? '' : `x${k}`)).filter(Boolean);
  const zs: string[] = [];
  for (let n = minMoves; n <= maxMoves; n++) {
    bin.push(`z${n}`);
    zs.push(`z${n}`);
    const hits = Math.max(0, n - i.ft);
    const ftAfter = n === 0 ? Math.min(maxFt, i.ft + 1) : n <= i.ft ? Math.min(maxFt, i.ft - n + 1) : 1;
    let ftv = 0;
    for (let q = 1; q <= ftAfter && q < FT_VALUE.length; q++) ftv += FT_VALUE[q]!;
    obj.push(`${f(ftv - 4 * hits)} z${n}`);
  }
  c(`${zs.join(' + ')} = 1`);
  c(`${ins.length ? ins.join(' + ') : '0 x0'} - ${zs.map((z, k) => `${k + minMoves} ${z}`).join(' - ')} = 0`);

  const lp = [
    'Maximize',
    ` obj: ${obj.join(' + ')}`,
    'Subject To',
    ...cons,
    'Binary',
    ` ${bin.join(' ')}`,
    'End',
  ].join('\n');
  return { lp, ids, maxMoves };
}

export interface MilpResult {
  status: string;
  moves: Move[];
  squad: number[];
  objective: number;
  ms: number;
}

/** يحل المسألة ويرجّع التبديلات (اللي ماشي من الفريق ← اللي جاي)، بالترتيب حسب المركز */
export function solveMilp(i: PlanInput, solver: LpSolver, perPosition = 40, timeLimit = 8, range: { min?: number; max?: number } = {}): MilpResult {
  const t0 = Date.now();
  const m = buildMilp(i, perPosition, range);
  const sol = solver.solve(m.lp, { time_limit: timeLimit, mip_rel_gap: 1e-6 });
  const picked = new Set(m.ids.filter((_, k) => (sol.Columns[`x${k}`]?.Primal ?? 0) > 0.5));
  const before = i.squad.map((s) => s.id);
  const pos = new Map(i.players.map((p) => [p.id, p.pos]));
  const outs = before.filter((id) => !picked.has(id));
  const ins = [...picked].filter((id) => !before.includes(id));
  const moves: Move[] = [];
  for (const o of outs) {
    const k = ins.findIndex((x) => pos.get(x) === pos.get(o));
    if (k >= 0) moves.push({ out: o, in: ins.splice(k, 1)[0]! });
  }
  return { status: sol.Status, moves, squad: before.map((id) => moves.find((mv) => mv.out === id)?.in ?? id), objective: sol.ObjectiveValue, ms: Date.now() - t0 };
}

function ftAfterOf(i: PlanInput, n: number): number {
  const maxFt = i.maxFt ?? 5;
  return n === 0 ? Math.min(maxFt, i.ft + 1) : n <= i.ft ? Math.min(maxFt, i.ft - n + 1) : 1;
}

/** قيمة الفريق على الأفق من غير الـ hits وقيمة التخزين (نفس s.value في planNext) */
function squadValueOf(i: PlanInput, moves: Move[]): number {
  const n = moves.length;
  return planObjective(i, moves) + 4 * Math.max(0, n - i.ft) - ftValue(ftAfterOf(i, n));
}

function optionOf(i: PlanInput, kind: PlanOption['kind'], moves: Move[], startValue: number): PlanOption {
  const p = new Map(i.players.map((x) => [x.id, x]));
  const squad = moves.reduce((sq, m) => sq.map((x) => (x === m.out ? m.in : x)), i.squad.map((s) => s.id));
  const lu = bestLineup(squad, 0, (id, g) => p.get(id)?.xp[g] ?? 0, (id) => p.get(id)!.pos);
  const hits = Math.max(0, moves.length - i.ft);
  return {
    kind,
    moves,
    hits,
    ftAfter: ftAfterOf(i, moves.length),
    gain: squadValueOf(i, moves) - startValue - 4 * hits,
    nextPoints: lu.points,
    objective: planObjective(i, moves),
  };
}

/**
 * المساعد بالـ MILP: نفس اختيارات planNext (خزّن / آمن / جريء) ونفس قواعد الاختيار، بس كل اختيار بياخد
 * الأحسن بين الـ beam والـ MILP على نفس الهدف. يعني عمره ما يبقى أسوأ من الـ beam، والـ beam احتياطي لو الـ MILP فشل.
 */
export function planNextMilp(i: PlanInput, solver: LpSolver, perPosition = 40, timeLimit = 8): Plan & { milp: { ms: number; improved: string[] } } {
  const t0 = Date.now();
  const beam = planNext(i);
  const risk = i.risk ?? 'balanced';
  const startValue = squadValueOf(i, []);
  const improved: string[] = [];
  const byKind = new Map(beam.options.map((o) => [o.kind, o]));
  // آمن: من 1 لحد عدد التبديلات المجانية (من غير hits)
  if (i.ft >= 1) {
    const r = solveMilp(i, solver, perPosition, timeLimit, { min: 1, max: i.ft });
    const cur = byKind.get('safe');
    if (r.moves.length && (!cur || planObjective(i, r.moves) > cur.objective + 1e-6)) {
      byKind.set('safe', optionOf(i, 'safe', r.moves, startValue));
      improved.push('safe');
    }
  }
  // جريء: أي عدد، والـ hit لازم يجيب أكتر من 4 + هامش المخاطرة (نفس قاعدة planNext)
  const r = solveMilp(i, solver, perPosition, timeLimit, { min: 1 });
  const safe = byKind.get('safe');
  const margin = RISK[risk].hitMargin;
  const hits = Math.max(0, r.moves.length - i.ft);
  const okBold = r.moves.length && (hits === 0 || squadValueOf(i, r.moves) - (safe ? squadValueOf(i, safe.moves) : startValue) > hits * (4 + margin));
  const curBold = byKind.get('bold');
  if (okBold && (!curBold || planObjective(i, r.moves) > curBold.objective + 1e-6)) {
    const key = (m: Move[]) => m.map((x) => `${x.out}>${x.in}`).sort().join(',');
    if (!safe || key(safe.moves) !== key(r.moves)) {
      byKind.set('bold', optionOf(i, 'bold', r.moves, startValue));
      improved.push('bold');
    } else if (curBold) byKind.delete('bold');
  }
  const options = (['roll', 'safe', 'bold'] as const).map((k) => byKind.get(k)).filter((o): o is PlanOption => !!o);
  const pool = options.filter((o) => o.kind !== 'bold' || risk === 'bold');
  const recommended = [...pool].sort((a, b) => b.objective - a.objective)[0]!.kind;
  const chosen = options.find((o) => o.kind === recommended)!;
  const squadAfter = chosen.moves.reduce((sq, m) => sq.map((x) => (x === m.out ? m.in : x)), i.squad.map((s) => s.id));
  const p = new Map(i.players.map((x) => [x.id, x]));
  const lineup = bestLineup(squadAfter, 0, (id, g) => p.get(id)?.xp[g] ?? 0, (id) => p.get(id)!.pos);
  return { gw: beam.gw, options, recommended, lineup, squadAfter, milp: { ms: Date.now() - t0, improved } };
}
