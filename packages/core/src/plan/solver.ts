/**
 * المساعد: التبديلات والكابتن والتشكيلة والشيبس على أفق 6 جولات.
 *
 * بدل MILP (HiGHS حجمه ~4.4MB، وده أكبر بكتير من ميزانية الأبلكيشن)، بنعمل بحث beam:
 *  - لكل لاعب في الفريق بنجرب أحسن بدايل في نفس المركز (في الميزانية بفلوس البيع الحقيقية، و3 من كل فريق بالكتير).
 *  - بنوسّع لتبديلين وتلاتة... لحد (التبديلات المجانية + 2)، وبنحتفظ بأحسن B حالة في كل مستوى.
 *  - قيمة الفريق في كل جولة = أحسن 11 بالقواعد (حارس، و3 دفاع على الأقل، و2 وسط، و1 هجوم) + الكابتن + شوية للبنش.
 *  - الهدف = مجموع القيم على الأفق بوزن بيقل − 4 لكل hit + قيمة التبديلات المجانية اللي هتتشال للجولة الجاية.
 * نفس الكود بيشتغل على السيرفر (beam صغير، جولة واحدة) وعلى الموبايل (beam أكبر، والأفق كله جولة بجولة).
 */
import type { Position } from '../scoring/points';

export interface PlanPlayer {
  id: number;
  name: string;
  team: number;
  pos: Position;
  /** سعر الشرا (now_cost) */
  price: number;
  /** النقط المتوقعة لكل جولة في الأفق */
  xp: number[];
  /** احتمال إنه يبدأ (للمخاطرة) */
  pStart: number;
  /** نسبة الملكية % */
  owned: number;
}

export type Risk = 'safe' | 'balanced' | 'bold';

export interface PlanInput {
  players: PlanPlayer[];
  /** الفريق الحالي بفلوس البيع الحقيقية */
  squad: { id: number; sell: number }[];
  bank: number;
  ft: number;
  /** أرقام الجولات في الأفق (بالترتيب) */
  gws: number[];
  weights?: number[];
  locked?: number[];
  banned?: number[];
  /** فلوس لازم تفضل في البنك (بالعشرات زي now_cost) */
  reserve?: number;
  maxFt?: number;
  risk?: Risk;
  /** حجم البحث: الموبايل أكبر من السيرفر */
  beam?: number;
  candidates?: number;
  /** تجارب المرحلة 9: هامش الـ hit بدل هامش ملف المخاطرة */
  hitMargin?: number;
  /**
   * الجريء (فيه -4) ينفع يبقى الاقتراح الأساسي في أي ملف مخاطرة لو عدّى هامشه (المرحلة 9، D41). الافتراضي true.
   * false = القديم: الجريء بيتقترح في ملف "جريء" بس (وده اللي كان مخلي المساعد عمره ما ياخد -4).
   */
  recommendBold?: boolean;
  /** قيمة تخزين التبديلات المجانية بدل FT_VALUE */
  ftValues?: number[];
}

export const HORIZON_WEIGHTS = [1, 0.9, 0.8, 0.7, 0.6, 0.5];
/** قيمة كل تبديلة مجانية بتتشال للجولة الجاية (الأولى أغلى، وبعدين بتقل) */
export const FT_VALUE = [0, 1.6, 1.2, 0.9, 0.6, 0.3];
export const RISK = {
  safe: { hitMargin: 3, minutesWeight: 0.35 },
  // المرحلة 9 (D41): كانت 1.5، والمحاكي (48 موسم) قال 0.75 أحسن بحوالي 30 نقطة في الموسم
  balanced: { hitMargin: 0.75, minutesWeight: 0.2 },
  bold: { hitMargin: 0.5, minutesWeight: 0 },
} as const;

export interface Move {
  out: number;
  in: number;
}

export interface Lineup {
  xi: number[];
  /** البنش بالترتيب: الحارس الاحتياطي الأول، وبعدين اللاعبين بالأولوية */
  bench: number[];
  captain: number;
  vice: number;
  /** النقط المتوقعة (الكابتن مضروب في 2) */
  points: number;
}

export interface PlanOption {
  kind: 'roll' | 'safe' | 'bold';
  moves: Move[];
  hits: number;
  ftAfter: number;
  /** المكسب على الأفق مقارنة بإنك متعملش حاجة (بعد الـ hits) */
  gain: number;
  /** النقط المتوقعة الجولة الجاية بالتشكيلة دي */
  nextPoints: number;
  objective: number;
}

export interface Plan {
  byCount?: PlanOption[];
  gw: number;
  options: PlanOption[];
  recommended: PlanOption['kind'];
  lineup: Lineup;
  squadAfter: number[];
}

interface Ctx {
  p: Map<number, PlanPlayer>;
  w: number[];
  minutesWeight: number;
  /** القيمة المعدلة بالمخاطرة لكل لاعب في كل جولة */
  val: Map<number, number[]>;
  /** مجموع القيمة على الأفق بالأوزان */
  hz?: Map<number, number>;
}

function makeCtx(players: PlanPlayer[], weights: number[], risk: Risk): Ctx {
  const minutesWeight = RISK[risk].minutesWeight;
  const p = new Map(players.map((x) => [x.id, x]));
  const val = new Map(players.map((x) => [x.id, x.xp.map((v) => v * (1 - minutesWeight * (1 - x.pStart)))]));
  return { p, w: weights, minutesWeight, val };
}

/** أحسن تشكيلة لجولة واحدة من 15 لاعب */
export function bestLineup(squad: number[], g: number, xpOf: (id: number, g: number) => number, posOf: (id: number) => Position): Lineup & { value: number } {
  const gk: number[] = [];
  const by: Record<'DEF' | 'MID' | 'FWD', number[]> = { DEF: [], MID: [], FWD: [] };
  for (const id of squad) {
    const pos = posOf(id);
    if (pos === 'GKP') gk.push(id);
    else by[pos].push(id);
  }
  const sortDesc = (a: number[]) => a.sort((x, y) => xpOf(y, g) - xpOf(x, g));
  sortDesc(gk);
  sortDesc(by.DEF);
  sortDesc(by.MID);
  sortDesc(by.FWD);
  const xi: number[] = [gk[0]!, ...by.DEF.slice(0, 3), ...by.MID.slice(0, 2), ...by.FWD.slice(0, 1)].filter((x) => x !== undefined);
  const rest = sortDesc([...by.DEF.slice(3), ...by.MID.slice(2), ...by.FWD.slice(1)]);
  xi.push(...rest.slice(0, 11 - xi.length));
  const inXi = new Set(xi);
  const bench = [...gk.slice(1), ...sortDesc(squad.filter((id) => !inXi.has(id) && posOf(id) !== 'GKP'))];
  const ranked = [...xi].sort((x, y) => xpOf(y, g) - xpOf(x, g));
  const captain = ranked[0]!;
  const vice = ranked[1] ?? captain;
  let points = 0;
  for (const id of xi) points += xpOf(id, g);
  points += xpOf(captain, g);
  const benchVal = bench.slice(1).reduce((a, id, i) => a + xpOf(id, g) * [0.08, 0.04, 0.02][i]!, 0) + (bench[0] ? xpOf(bench[0], g) * 0.02 : 0);
  return { xi, bench, captain, vice, points, value: points + benchVal };
}

/** نسخة سريعة من قيمة التشكيلة (من غير ما نرجّع التشكيلة نفسها): ده اللي البحث بيناديه آلاف المرات */
const POS_IDX: Record<Position, number> = { GKP: 0, DEF: 1, MID: 2, FWD: 3 };
const MIN_XI = [1, 3, 2, 1];
const sel = [new Float64Array(5), new Float64Array(5), new Float64Array(5), new Float64Array(5)];
const cnt = new Int32Array(4);

function insertDesc(a: Float64Array, n: number, v: number) {
  let i = n;
  while (i > 0 && a[i - 1]! < v) {
    a[i] = a[i - 1]!;
    i--;
  }
  a[i] = v;
}

function lineupScore(vals: number[][], pos: Int32Array, g: number): number {
  cnt.fill(0);
  for (let k = 0; k < vals.length; k++) {
    const pi = pos[k]!;
    insertDesc(sel[pi]!, cnt[pi]!, vals[k]![g] ?? 0);
    cnt[pi]!++;
  }
  // الإجباري: حارس + 3 دفاع + 2 وسط + 1 هجوم، والباقي (4) أحسن اللي فاضلين من اللاعيبة
  let total = 0;
  let cap = 0;
  const rest: number[] = [];
  for (let pi = 0; pi < 4; pi++) {
    const a = sel[pi]!;
    for (let j = 0; j < cnt[pi]!; j++) {
      const v = a[j]!;
      if (j < MIN_XI[pi]!) {
        total += v;
        if (v > cap) cap = v;
      } else if (pi > 0) rest.push(v);
      else total += v * 0.02; // الحارس الاحتياطي
    }
  }
  rest.sort((x, y) => y - x);
  for (let j = 0; j < rest.length; j++) {
    const v = rest[j]!;
    if (j < 4) {
      total += v;
      if (v > cap) cap = v;
    } else total += v * ([0.08, 0.04, 0.02][j - 4] ?? 0);
  }
  return total + cap;
}

function squadValue(ctx: Ctx, squad: number[], from = 0): number {
  const vals = squad.map((id) => ctx.val.get(id) ?? []);
  const pos = new Int32Array(squad.map((id) => POS_IDX[ctx.p.get(id)!.pos]));
  let v = 0;
  for (let g = from; g < ctx.w.length; g++) v += ctx.w[g]! * lineupScore(vals, pos, g);
  return v;
}

export function ftValue(n: number, table: number[] = FT_VALUE): number {
  let v = 0;
  for (let k = 1; k <= n && k < table.length; k++) v += table[k]!;
  return v;
}

interface State {
  squad: number[];
  sell: Map<number, number>;
  bank: number;
  moves: Move[];
  value: number;
}

function teamCounts(ctx: Ctx, squad: number[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const id of squad) {
    const t = ctx.p.get(id)!.team;
    m.set(t, (m.get(t) ?? 0) + 1);
  }
  return m;
}

/** كل التبديلات الفردية الممكنة من حالة، مرتبة بالمكسب السريع (مجموع النقط على الأفق) */
function singleMoves(ctx: Ctx, st: State, i: PlanInput, perPos: Map<Position, PlanPlayer[]>): Move[] {
  const locked = new Set(i.locked ?? []);
  const inSquad = new Set(st.squad);
  const counts = teamCounts(ctx, st.squad);
  const reserve = i.reserve ?? 0;
  const out: { m: Move; score: number }[] = [];
  const horizonSum = (id: number) => ctx.hz?.get(id) ?? (ctx.val.get(id) ?? []).reduce((a, v, g) => a + v * (ctx.w[g] ?? 0), 0);
  for (const o of st.squad) {
    if (locked.has(o)) continue;
    const po = ctx.p.get(o)!;
    const budget = st.bank + (st.sell.get(o) ?? po.price) - reserve;
    const base = horizonSum(o);
    for (const c of perPos.get(po.pos) ?? []) {
      if (inSquad.has(c.id) || c.price > budget) continue;
      const tc = (counts.get(c.team) ?? 0) - (po.team === c.team ? 1 : 0);
      if (tc >= 3) continue;
      out.push({ m: { out: o, in: c.id }, score: horizonSum(c.id) - base });
    }
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, i.candidates ?? 60).map((x) => x.m);
}

function apply(ctx: Ctx, st: State, m: Move): State | null {
  if (!st.squad.includes(m.out) || st.squad.includes(m.in)) return null;
  const pin = ctx.p.get(m.in)!;
  const sellOut = st.sell.get(m.out) ?? ctx.p.get(m.out)!.price;
  const bank = st.bank + sellOut - pin.price;
  if (bank < 0) return null;
  const squad = st.squad.map((x) => (x === m.out ? m.in : x));
  const counts = teamCounts(ctx, squad);
  for (const v of counts.values()) if (v > 3) return null;
  const sell = new Map(st.sell);
  sell.delete(m.out);
  sell.set(m.in, pin.price);
  return { squad, sell, bank, moves: [...st.moves, m], value: 0 };
}

/**
 * الهدف بتاع planNext لأي مجموعة تبديلات (نفس الحسبة بالظبط): قيمة الفريق على الأفق − 4 × الـ hits + قيمة التخزين.
 * بنستخدمه نقارن الـ beam search بالـ MILP على نفس المقياس.
 */
export function planObjective(i: PlanInput, moves: Move[]): number {
  const risk = i.risk ?? 'balanced';
  const weights = (i.weights ?? HORIZON_WEIGHTS).slice(0, i.gws.length);
  const ctx = makeCtx(i.players, weights, risk);
  const squad = moves.reduce((sq, m) => sq.map((x) => (x === m.out ? m.in : x)), i.squad.map((s) => s.id));
  const maxFt = i.maxFt ?? 5;
  const n = moves.length;
  const ftAfter = n === 0 ? Math.min(maxFt, i.ft + 1) : n <= i.ft ? Math.min(maxFt, i.ft - n + 1) : 1;
  return squadValue(ctx, squad) - 4 * Math.max(0, n - i.ft) + ftValue(ftAfter, i.ftValues);
}

/** قرار الجولة الجاية: خزّن / آمن (من غير hits) / جريء (hits لو تستاهل) */
export function planNext(i: PlanInput, compare = false): Plan {
  const risk = i.risk ?? 'balanced';
  const weights = (i.weights ?? HORIZON_WEIGHTS).slice(0, i.gws.length);
  const mw = RISK[risk].minutesWeight;
  const banned = new Set(i.banned ?? []);
  const inSquad = new Set(i.squad.map((s) => s.id));
  const maxFt = i.maxFt ?? 5;
  // نقلل المرشحين الأول (أحسن 40 في كل مركز + الفريق)، وبعدين نبني الـ context عليهم بس
  const hz = (p: PlanPlayer) => {
    let v = 0;
    for (let g = 0; g < weights.length; g++) v += (p.xp[g] ?? 0) * weights[g]! * (1 - mw * (1 - p.pStart));
    return v;
  };
  const perPos = new Map<Position, PlanPlayer[]>();
  const hzOf = new Map<number, number>();
  for (const p of i.players) {
    const h = hz(p);
    hzOf.set(p.id, h);
    if (inSquad.has(p.id) || banned.has(p.id) || h <= 0) continue;
    (perPos.get(p.pos) ?? perPos.set(p.pos, []).get(p.pos)!).push(p);
  }
  for (const [k, arr] of perPos) perPos.set(k, arr.sort((a, b) => hzOf.get(b.id)! - hzOf.get(a.id)!).slice(0, 40));
  const keep = new Set<number>(inSquad);
  for (const arr of perPos.values()) for (const p of arr) keep.add(p.id);
  const ctx = makeCtx(i.players.filter((p) => keep.has(p.id)), weights, risk);
  ctx.hz = hzOf;

  const start: State = { squad: i.squad.map((s) => s.id), sell: new Map(i.squad.map((s) => [s.id, s.sell])), bank: i.bank, moves: [], value: 0 };
  start.value = squadValue(ctx, start.squad);
  const ftAfter = (moves: number) => (moves === 0 ? Math.min(maxFt, i.ft + 1) : moves <= i.ft ? Math.min(maxFt, i.ft - moves + 1) : 1);
  const hits = (moves: number) => Math.max(0, moves - i.ft);
  const objective = (s: State) => s.value - 4 * hits(s.moves.length) + ftValue(ftAfter(s.moves.length), i.ftValues);

  const beam = i.beam ?? 12;
  const maxMoves = Math.min(i.ft + 2, 6);
  const all: State[] = [start];
  let level: State[] = [start];
  const seen = new Set<string>([key(start)]);
  for (let d = 1; d <= maxMoves; d++) {
    const next: State[] = [];
    for (const st of level) {
      for (const m of singleMoves(ctx, st, i, perPos)) {
        const ns = apply(ctx, st, m);
        if (!ns) continue;
        const k = key(ns);
        if (seen.has(k)) continue;
        seen.add(k);
        ns.value = squadValue(ctx, ns.squad);
        next.push(ns);
      }
    }
    next.sort((a, b) => objective(b) - objective(a));
    level = next.slice(0, beam);
    all.push(...level);
    if (!level.length) break;
  }
  const margin = i.hitMargin ?? RISK[risk].hitMargin;
  const toOption = (kind: PlanOption['kind'], s: State): PlanOption => {
    const lu = bestLineup(s.squad, 0, (id, g) => ctx.p.get(id)?.xp[g] ?? 0, (id) => ctx.p.get(id)!.pos);
    return {
      kind,
      moves: s.moves,
      hits: hits(s.moves.length),
      ftAfter: ftAfter(s.moves.length),
      gain: s.value - start.value - 4 * hits(s.moves.length),
      nextPoints: lu.points,
      objective: objective(s),
    };
  };
  // كل عدد له أفضل بديل قابل للتنفيذ من البحث، من غير بيع لاعب لسه اشتريناه.
  const byCount: PlanOption[] = [];
  if (compare) {
    const owned = new Set(start.squad);
    const winners = new Map<number, State>();
    for (const s of all) {
      if (s.moves.some(m => !owned.has(m.out) || owned.has(m.in))) continue;
      const n = s.moves.length, old = winners.get(n);
      if (!old || objective(s) > objective(old)) winners.set(n, s);
    }
    for (const [n,s] of winners) byCount.push(toOption(!n ? 'roll' : hits(n) ? 'bold' : 'safe',s));
  }
  const roll = toOption('roll', start);
  const free = all.filter((s) => s.moves.length >= 1 && hits(s.moves.length) === 0).sort((a, b) => objective(b) - objective(a))[0];
  // الجريء: أحسن حالة، والـ hit لازم يجيب أكتر من 4 + هامش المخاطرة
  const boldState = all
    .filter((s) => s.moves.length >= 1)
    .filter((s) => hits(s.moves.length) === 0 || s.value - (free?.value ?? start.value) > hits(s.moves.length) * (4 + margin))
    .sort((a, b) => objective(b) - objective(a))[0];
  const options: PlanOption[] = [roll];
  if (free) options.push(toOption('safe', free));
  if (boldState && (!free || key(boldState) !== key(free))) options.push(toOption('bold', boldState));
  // الموصى بيه: أحسن هدف بين "خزّن" و"آمن". الجريء اختيار جنبهم، ويبقى الموصى بيه بس لو ملف المخاطرة جريء
  const pool = options.filter((o) => o.kind !== 'bold' || risk === 'bold' || (i.recommendBold ?? true));
  const recommended = pool.sort((a, b) => b.objective - a.objective)[0]!.kind;
  const chosen = options.find((o) => o.kind === recommended)!;
  const squadAfter = chosen.moves.reduce((sq, m) => sq.map((x) => (x === m.out ? m.in : x)), start.squad);
  const lu = bestLineup(squadAfter, 0, (id, g) => ctx.p.get(id)?.xp[g] ?? 0, (id) => ctx.p.get(id)!.pos);
  return { gw: i.gws[0]!, options, recommended, lineup: lu, squadAfter, ...(compare ? { byCount } : {}) };
}

function key(s: State): string {
  return [...s.squad].sort((a, b) => a - b).join(',');
}

export interface CaptainPick {
  id: number;
  xp: number;
  pHaul: number | null;
  owned: number;
  style: 'safe' | 'bold';
  /** المدى الصادق للجولة الجاية من الـ Monte Carlo [من، لـ] (قبل المضاعفة) */
  range?: [number, number] | null;
}

/** أحسن 5 كباتن من التشكيلة (pHaul والمدى من الـ Monte Carlo لو متاح) */
export function captainPicks(
  xi: number[], players: Map<number, PlanPlayer>, haul?: Map<number, number>, ranges?: Map<number, [number, number]>,
): CaptainPick[] {
  return xi
    .map((id) => players.get(id)!)
    .filter(Boolean)
    .sort((a, b) => b.xp[0]! - a.xp[0]!)
    .slice(0, 5)
    .map((p) => ({
      id: p.id, xp: p.xp[0]!, pHaul: haul?.get(p.id) ?? null, owned: p.owned, style: p.owned >= 20 ? 'safe' : 'bold',
      range: ranges?.get(p.id) ?? null,
    }));
}

/** المسار الكامل على الأفق: قرار الجولة الأولى، وبعدين نطبقه ونكرر على الجولة اللي بعدها */
export function planPath(i: PlanInput): { gw: number; plan: Plan; option: PlanOption }[] {
  const out: { gw: number; plan: Plan; option: PlanOption }[] = [];
  let squad = i.squad;
  let bank = i.bank;
  let ft = i.ft;
  const players = i.players;
  for (let k = 0; k < i.gws.length; k++) {
    const shifted = players.map((p) => ({ ...p, xp: p.xp.slice(k) }));
    const plan = planNext({ ...i, players: shifted, squad, bank, ft, gws: i.gws.slice(k), weights: (i.weights ?? HORIZON_WEIGHTS).slice(k) });
    const option = plan.options.find((o) => o.kind === plan.recommended)!;
    out.push({ gw: i.gws[k]!, plan, option });
    const pm = new Map(players.map((p) => [p.id, p]));
    const sell = new Map(squad.map((s) => [s.id, s.sell]));
    for (const m of option.moves) {
      bank += (sell.get(m.out) ?? 0) - pm.get(m.in)!.price;
      sell.delete(m.out);
      sell.set(m.in, pm.get(m.in)!.price);
    }
    squad = plan.squadAfter.map((id) => ({ id, sell: sell.get(id)! }));
    ft = option.ftAfter;
  }
  return out;
}

/** تقييم خطة يدوية: تبديلات في كل جولة، والنتيجة على الأفق مقارنة بإنك متعملش حاجة */
export function evaluateManual(i: PlanInput, movesByGw: Move[][]): { perGw: { gw: number; points: number; hits: number; lineup: Lineup }[]; total: number; baseline: number; valid: boolean; error?: string } {
  const pm = new Map(i.players.map((p) => [p.id, p]));
  const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => pm.get(id)!.pos;
  let squad = i.squad.map((s) => s.id);
  const sell = new Map(i.squad.map((s) => [s.id, s.sell]));
  let bank = i.bank;
  let ft = i.ft;
  const maxFt = i.maxFt ?? 5;
  const perGw: { gw: number; points: number; hits: number; lineup: Lineup }[] = [];
  let total = 0;
  let baseline = 0;
  const base = i.squad.map((s) => s.id);
  for (let g = 0; g < i.gws.length; g++) {
    const moves = movesByGw[g] ?? [];
    for (const m of moves) {
      const pin = pm.get(m.in);
      const pout = pm.get(m.out);
      if (!pin || !pout || !squad.includes(m.out) || squad.includes(m.in)) return { perGw, total, baseline, valid: false, error: 'تبديلة مش صالحة' };
      if (pin.pos !== pout.pos) return { perGw, total, baseline, valid: false, error: 'لازم نفس المركز' };
      bank += (sell.get(m.out) ?? pout.price) - pin.price;
      if (bank < 0) return { perGw, total, baseline, valid: false, error: 'الفلوس مش مكفية' };
      sell.delete(m.out);
      sell.set(m.in, pin.price);
      squad = squad.map((x) => (x === m.out ? m.in : x));
      const counts = new Map<number, number>();
      for (const id of squad) counts.set(pm.get(id)!.team, (counts.get(pm.get(id)!.team) ?? 0) + 1);
      if ([...counts.values()].some((v) => v > 3)) return { perGw, total, baseline, valid: false, error: 'أكتر من 3 من نفس الفريق' };
    }
    const hits = Math.max(0, moves.length - ft);
    ft = moves.length === 0 ? Math.min(maxFt, ft + 1) : moves.length <= ft ? Math.min(maxFt, ft - moves.length + 1) : 1;
    const lu = bestLineup(squad, g, xpOf, posOf);
    perGw.push({ gw: i.gws[g]!, points: lu.points - 4 * hits, hits, lineup: lu });
    total += lu.points - 4 * hits;
    baseline += bestLineup(base, g, xpOf, posOf).points;
  }
  return { perGw, total, baseline, valid: true };
}

export interface ChipAdvice {
  chip: 'freehit' | '3xc';
  best: { gw: number; gain: number } | null;
  perGw: { gw: number; gain: number }[];
  /** آخر جولة ينفع يتلعب فيها */
  stopEvent: number;
}

/** التريبل كابتن: المكسب = نقط الكابتن مرة زيادة. الفري هيت: أحسن فريق للجولة دي لوحدها في نفس الميزانية − فريقك */
export function chipAdvice(i: PlanInput, chips: { name: string; stopEvent: number }[], squadByGw?: number[][]): ChipAdvice[] {
  const pm = new Map(i.players.map((p) => [p.id, p]));
  const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => pm.get(id)!.pos;
  const base = i.squad.map((s) => s.id);
  const total = i.bank + i.squad.reduce((a, s) => a + s.sell, 0);
  const out: ChipAdvice[] = [];
  for (const c of chips) {
    if (c.name !== 'freehit' && c.name !== '3xc') continue;
    const perGw: { gw: number; gain: number }[] = [];
    i.gws.forEach((gw, g) => {
      if (gw > c.stopEvent) return;
      const sq = squadByGw?.[g] ?? base;
      const lu = bestLineup(sq, g, xpOf, posOf);
      if (c.name === '3xc') perGw.push({ gw, gain: xpOf(lu.captain, g) });
      else {
        const fh = bestSquadFor(i.players, g, total);
        perGw.push({ gw, gain: Math.max(0, bestLineup(fh, g, xpOf, posOf).points - lu.points) });
      }
    });
    const best = perGw.length ? perGw.reduce((a, b) => (b.gain > a.gain ? b : a)) : null;
    out.push({ chip: c.name as ChipAdvice['chip'], best, perGw, stopEvent: c.stopEvent });
  }
  return out;
}

/** أحسن 15 لجولة واحدة في ميزانية (للفري هيت): بداية greedy وبعدين تحسين بالتبديل */
export function bestSquadFor(players: PlanPlayer[], g: number, budget: number): number[] {
  const need: Record<Position, number> = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };
  const pool = players.filter((p) => p.xp[g] !== undefined);
  const pm = new Map(pool.map((p) => [p.id, p]));
  const xpOf = (id: number) => pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => pm.get(id)!.pos;
  // البداية: أرخص فريق صالح
  const squad: number[] = [];
  const counts = new Map<number, number>();
  for (const pos of ['GKP', 'DEF', 'MID', 'FWD'] as Position[]) {
    const cheap = pool.filter((p) => p.pos === pos).sort((a, b) => a.price - b.price || xpOf(b.id) - xpOf(a.id));
    for (const p of cheap) {
      if (squad.filter((id) => posOf(id) === pos).length >= need[pos]) break;
      if ((counts.get(p.team) ?? 0) >= 3) continue;
      squad.push(p.id);
      counts.set(p.team, (counts.get(p.team) ?? 0) + 1);
    }
  }
  let spent = squad.reduce((a, id) => a + pm.get(id)!.price, 0);
  const val = (sq: number[]) => bestLineup(sq, 0, (id) => xpOf(id), posOf).value;
  const top: Record<Position, PlanPlayer[]> = { GKP: [], DEF: [], MID: [], FWD: [] };
  for (const pos of Object.keys(top) as Position[]) top[pos] = pool.filter((p) => p.pos === pos).sort((a, b) => xpOf(b.id) - xpOf(a.id)).slice(0, 30);
  let cur = val(squad);
  for (let it = 0; it < 60; it++) {
    let bestGain = 1e-6;
    let bestSwap: [number, number] | null = null;
    for (let k = 0; k < squad.length; k++) {
      const o = pm.get(squad[k]!)!;
      for (const c of top[o.pos]) {
        if (squad.includes(c.id)) continue;
        if (spent - o.price + c.price > budget) continue;
        const tc = (counts.get(c.team) ?? 0) - (o.team === c.team ? 1 : 0);
        if (tc >= 3) continue;
        const sq = squad.slice();
        sq[k] = c.id;
        const gain = val(sq) - cur;
        if (gain > bestGain) {
          bestGain = gain;
          bestSwap = [k, c.id];
        }
      }
    }
    if (!bestSwap) break;
    const [k, id] = bestSwap;
    const o = pm.get(squad[k]!)!;
    const c = pm.get(id)!;
    counts.set(o.team, (counts.get(o.team) ?? 0) - 1);
    counts.set(c.team, (counts.get(c.team) ?? 0) + 1);
    spent += c.price - o.price;
    squad[k] = id;
    cur += bestGain;
  }
  return squad;
}
