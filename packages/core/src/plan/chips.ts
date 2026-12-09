/**
 * الشيبس على الموسم كله (المرحلة 8، D36 وD37):
 *  - أحسن 15 بالـ MILP: للفري هيت (جولة واحدة، من غير قيود فريقك، بفلوسك كلها) وللوايلد كارد (8 جولات، بفلوس البيع الحقيقية).
 *  - قيمة كل شيبة في كل جولة: جوه أفق الموديل (6 جولات) بالتوقعات نفسها، وبعده بتقدير من عدد الماتشات (الدبل والبلانك).
 *  - خطة الموسم: أنهي شيبة في أنهي جولة (شيبة واحدة في الجولة)، ومكسب كل واحدة قدام أحسن جولة تانية ليها.
 *
 * الحل نفسه بمكتبة HiGHS (نفس واجهة LpSolver)، ولو مش موجودة (السيرفر أو فشل التحميل) فيه بديل greedy.
 */
import type { Position } from '../scoring/points';
import { bestLineup, bestSquadFor, planPath, type PlanInput, type PlanPlayer } from './solver';
import type { LpSolver } from './milp';
import { SECOND_HALF_FROM } from '../live/league';

const POS_COUNT: Record<Position, number> = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };
const XI_MIN: Record<Position, number> = { GKP: 1, DEF: 3, MID: 2, FWD: 1 };
const XI_MAX: Record<Position, number> = { GKP: 1, DEF: 5, MID: 5, FWD: 3 };
/** وزن البنش العادي (من غير بنش بوست): ربع نقطة تقريبًا من كل 10 */
const BENCH_SMALL = 0.03;
/** أفق الوايلد كارد */
export const WC_HORIZON = 8;
/** أوزان الوايلد كارد على 8 جولات (الأقرب أهم) */
export const WC_WEIGHTS = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65];
/** مكسب الوايلد كارد = الفرق قدام فريقك × الرقم ده (التبديلات العادية كانت هتجيب جزء من الفرق، D37 وD42) */
export const WC_SCALE = 0.5;
/** المرحلة 10 (D46): التشكيلة والكابتن مرنين في الـ MILP بتاع أحسن 15 لو الأفق أكتر من جولة (الوايلد كارد: أسرع، ونفس الحل). الفري هيت (جولة واحدة) أسرع بالقديم */
export const RELAX_LINEUP = true;

export type ChipName = 'wildcard' | 'freehit' | 'bboost' | '3xc';

export interface SquadSpec {
  /** الفلوس كلها (البنك + فلوس البيع أو قيمة الفريق) */
  budget: number;
  /** وزن كل جولة في الأفق (0 = متتحسبش) */
  weights: number[];
  /** الجولات اللي البنش فيها بيتحسب كامل (بنش بوست) */
  benchFull?: boolean[];
  /** تمن اللاعب لو اتختار: لاعيبتك بفلوس البيع، والباقي بسعر الشرا */
  costOf?: (p: PlanPlayer) => number;
  /** كام مرشح من كل مركز */
  perPosition?: number;
  /**
   * المرحلة 10 (د): التشكيلة والكابتن متغيرات مرنة (من 0 لـ 1) بدل "آه أو لأ"، والـ 15 بس اللي "آه أو لأ".
   * لما الـ 15 بيتحددوا، أحسن تشكيلة وكابتن بيطلعوا أرقام صحيحة لوحدهم، فالحل نفسه بس أسرع بكتير.
   * لو طلع أي كسر (نادر)، بيتحل تاني بالطريقة القديمة. false = القديم.
   */
  relaxLineup?: boolean;
}

/** المسألة كنص CPLEX LP: اختار 15 (2/5/5/3، و3 من كل فريق) في الميزانية، وتشكيلة وكابتن كل جولة */
export function buildSquadMilp(players: PlanPlayer[], spec: SquadSpec): { lp: string; ids: number[] } {
  const G = spec.weights.length;
  const per = spec.perPosition ?? 35;
  const cost = spec.costOf ?? ((p: PlanPlayer) => p.price);
  const hz = (p: PlanPlayer) => spec.weights.reduce((a, w, g) => a + w * (p.xp[g] ?? 0), 0);
  const byPos = new Map<Position, PlanPlayer[]>();
  for (const p of players) if (hz(p) > 0) (byPos.get(p.pos) ?? byPos.set(p.pos, []).get(p.pos)!).push(p);
  const cands: PlanPlayer[] = [];
  for (const [pos, arr] of byPos) {
    const sorted = arr.sort((a, b) => hz(b) - hz(a));
    // أحسن N، وكمان أرخص 6 كويسين (عشان البنش والفلوس)
    const top = sorted.slice(0, per);
    const cheap = sorted.slice(per).sort((a, b) => cost(a) - cost(b) || hz(b) - hz(a)).slice(0, pos === 'GKP' ? 3 : 6);
    cands.push(...top, ...cheap);
  }
  const f = (x: number) => (Math.round(x * 1e6) / 1e6).toString();
  const obj: string[] = [];
  const cons: string[] = [];
  const bin: string[] = [];
  let ci = 0;
  const c = (s: string) => cons.push(` c${ci++}: ${s}`);
  const relax = spec.relaxLineup ?? (RELAX_LINEUP && spec.weights.filter((w) => w > 0).length > 1);
  const bounds: string[] = [];
  cands.forEach((_, k) => bin.push(`x${k}`));
  for (let g = 0; g < G; g++) {
    const w = spec.weights[g]!;
    if (w <= 0) continue;
    const bw = spec.benchFull?.[g] ? 1 : BENCH_SMALL;
    cands.forEach((p, k) => {
      const v = w * (p.xp[g] ?? 0);
      if (relax) bounds.push(` 0 <= s${k}_${g} <= 1`, ` 0 <= c${k}_${g} <= 1`);
      else bin.push(`s${k}_${g}`, `c${k}_${g}`);
      // الأساسي بياخد v، والكابتن v زيادة، والبنش (x − s) بياخد bw × v
      obj.push(`${f(v * (1 - bw))} s${k}_${g}`, `${f(v)} c${k}_${g}`, `${f(v * bw)} x${k}`);
      c(`s${k}_${g} - x${k} <= 0`);
      c(`c${k}_${g} - s${k}_${g} <= 0`);
    });
    c(`${cands.map((_, k) => `s${k}_${g}`).join(' + ')} = 11`);
    c(`${cands.map((_, k) => `c${k}_${g}`).join(' + ')} = 1`);
    for (const pos of ['GKP', 'DEF', 'MID', 'FWD'] as Position[]) {
      const t = cands.map((p, k) => (p.pos === pos ? `s${k}_${g}` : '')).filter(Boolean);
      if (!t.length) continue;
      c(`${t.join(' + ')} >= ${XI_MIN[pos]}`);
      c(`${t.join(' + ')} <= ${XI_MAX[pos]}`);
    }
  }
  for (const pos of ['GKP', 'DEF', 'MID', 'FWD'] as Position[]) {
    const t = cands.map((p, k) => (p.pos === pos ? `x${k}` : '')).filter(Boolean);
    c(`${t.length ? t.join(' + ') : '0 x0'} = ${POS_COUNT[pos]}`);
  }
  const teams = new Map<number, number[]>();
  cands.forEach((p, k) => (teams.get(p.team) ?? teams.set(p.team, []).get(p.team)!).push(k));
  for (const ks of teams.values()) if (ks.length > 3) c(`${ks.map((k) => `x${k}`).join(' + ')} <= 3`);
  c(`${cands.map((p, k) => `${cost(p)} x${k}`).join(' + ')} <= ${spec.budget}`);
  const lp = ['Maximize', ` obj: ${obj.join(' + ')}`, 'Subject To', ...cons, ...(bounds.length ? ['Bounds', ...bounds] : []), 'Binary', ` ${bin.join(' ')}`, 'End'].join('\n');
  return { lp, ids: cands.map((p) => p.id) };
}

/** أحسن 15 بالـ MILP، ولو مفيش solver أو فشل: greedy على مجموع الجولات بالأوزان */
export function bestSquad(players: PlanPlayer[], spec: SquadSpec, solver?: LpSolver | null, timeLimit = 6): { squad: number[]; exact: boolean } {
  if (solver) {
    try {
      const m = buildSquadMilp(players, spec);
      const sol = solver.solve(m.lp, { time_limit: timeLimit, mip_rel_gap: 1e-4 });
      const squad = m.ids.filter((_, k) => (sol.Columns[`x${k}`]?.Primal ?? 0) > 0.5);
      // التشكيلة المرنة: لو فيها كسر، نحل تاني بالقديم (الـ 15 نفسهم دايمًا "آه أو لأ")
      const frac = (spec.relaxLineup ?? (RELAX_LINEUP && spec.weights.filter((w) => w > 0).length > 1)) && Object.entries(sol.Columns).some(([k, c]) => (k[0] === 's' || k[0] === 'c') && Math.abs(c.Primal - Math.round(c.Primal)) > 1e-6);
      if (frac) return bestSquad(players, { ...spec, relaxLineup: false }, solver, timeLimit);
      if (squad.length === 15) return { squad, exact: true };
    } catch {
      // الـ greedy تحت
    }
  }
  // greedy: نجمع الأفق في جولة واحدة بالأوزان، ونستخدم bestSquadFor القديم
  const flat = players.map((p) => ({ ...p, xp: [spec.weights.reduce((a, w, g) => a + w * (p.xp[g] ?? 0), 0)], price: (spec.costOf ?? ((x: PlanPlayer) => x.price))(p) }));
  return { squad: bestSquadFor(flat, 0, spec.budget), exact: false };
}

// ───────────────────────── قيمة الشيبس ─────────────────────────

export interface ChipGwValue {
  gw: number;
  /** المكسب المتوقع (نقط) لو الشيبة اتلعبت في الجولة دي */
  gain: number;
  /** من التوقعات نفسها (جوه الأفق) ولا تقدير بعدد الماتشات */
  exact: boolean;
  /** للتريبل كابتن: مين، واحتمال 15 نقطة أو أكتر، والمدى */
  captain?: { id: number; xp: number; p15: number | null; range: [number, number] | null };
  /** للفري هيت والوايلد كارد: الـ 15 المقترحين */
  squad?: number[];
}

export interface ChipWindow {
  name: ChipName;
  /** أول وآخر جولة ينفع تتلعب فيها */
  startEvent: number;
  stopEvent: number;
}

export interface SeasonInput {
  /** المدخلات العادية للمساعد (الفريق، والفلوس، والتوقعات على الأفق) */
  plan: PlanInput;
  /** الشيبس اللي لسه ممكن تتلعب (النص ده والنص الجاي) */
  chips: ChipWindow[];
  /** عدد ماتشات كل فريق في كل جولة لحد آخر الموسم (للتقدير بعد الأفق) */
  fixtureCount: Record<number, Record<number, number>>;
  lastGw?: number;
  /** احتمال 15 نقطة أو أكتر والمدى للاعب في جولة من الأفق (من الـ Monte Carlo، على الموبايل) */
  haulOf?: (id: number, g: number) => { p15: number; range: [number, number] } | null;
  solver?: LpSolver | null;
  /** تجارب المرحلة 9: بدل WC_SCALE */
  wcScale?: number;
  /** المرحلة 9 (D43): لو البنش بوست في الخطة بعد الوايلد كارد جوه أفقه، فريق الوايلد كارد بيتبني والبنش محسوب كامل في جولة البنش بوست. false = القديم */
  bbAfterWc?: boolean;
}

/** فريق الوايلد كارد من الجولة رقم k في الأفق الممدود (8 جولات، بفلوس البيع). benchAt: جولة (في الأفق) البنش بيتحسب فيها كامل */
function wcSquadAt(i: SeasonInput, ext: { players: PlanPlayer[]; gws: number[] }, k: number, exact: boolean, benchAt?: number) {
  const sell = new Map(i.plan.squad.map((s) => [s.id, s.sell]));
  const budget = i.plan.bank + i.plan.squad.reduce((a, s) => a + s.sell, 0);
  const w = ext.gws.map((_, j) => (j >= k && j < k + WC_HORIZON ? WC_WEIGHTS[j - k]! : 0));
  const benchFull = benchAt === undefined ? undefined : ext.gws.map((_, j) => j === benchAt);
  return bestSquad(ext.players, { budget, weights: w, benchFull, costOf: (p) => sell.get(p.id) ?? p.price, perPosition: 30 }, exact ? i.solver : null);
}

/** التوقعات بعد الأفق: متوسط اللاعب لكل ماتش في الأفق × عدد ماتشات فريقه في الجولة */
export function extendXp(players: PlanPlayer[], gws: number[], fixtureCount: SeasonInput['fixtureCount'], toGw: number): { players: PlanPlayer[]; gws: number[]; exactUpTo: number } {
  const last = gws[gws.length - 1] ?? 0;
  // جولة مش في القايمة خالص = مش معروفة (ماتش واحد)، وفريق مش في جولة معروفة = بلانك (صفر)
  const cnt = (g: number, team: number) => (fixtureCount[g] ? fixtureCount[g]![team] ?? 0 : 1);
  const far: number[] = [];
  for (let g = last + 1; g <= toGw; g++) far.push(g);
  const out = players.map((p) => {
    let pts = 0;
    let n = 0;
    gws.forEach((g, k) => {
      const c = cnt(g, p.team);
      pts += p.xp[k] ?? 0;
      n += c;
    });
    // الجولات الأبعد بنقللها شوية (الإصابات والدقايق بتتغير)
    const perMatch = n ? (pts / n) * 0.95 : 0;
    return { ...p, xp: [...p.xp, ...far.map((g) => perMatch * cnt(g, p.team))] };
  });
  return { players: out, gws: [...gws, ...far], exactUpTo: last };
}

/** قيمة كل شيبة في كل جولة في مداها (لحد آخر الموسم) */
export function chipValues(i: SeasonInput): Record<ChipName, ChipGwValue[]> {
  const toGw = Math.min(i.lastGw ?? 38, Math.max(...i.chips.map((c) => c.stopEvent), i.plan.gws[i.plan.gws.length - 1] ?? 0));
  const ext = extendXp(i.plan.players, i.plan.gws, i.fixtureCount, toGw);
  const pm = new Map(ext.players.map((p) => [p.id, p]));
  const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number) => pm.get(id)!.pos;
  const squad = i.plan.squad.map((s) => s.id);
  const sell = new Map(i.plan.squad.map((s) => [s.id, s.sell]));
  const budget = i.plan.bank + i.plan.squad.reduce((a, s) => a + s.sell, 0);
  const idx = new Map(ext.gws.map((g, k) => [g, k]));
  // الفريق في كل جولة من الأفق بعد تبديلات المساعد (عشان شيبة الجولة 3 تتحسب على فريق الجولة 3)
  const pathSquads: number[][] = [];
  try {
    const path = planPath({ ...i.plan, beam: Math.min(i.plan.beam ?? 4, 4), candidates: Math.min(i.plan.candidates ?? 30, 30) });
    for (const st of path) pathSquads.push(st.plan.squadAfter);
  } catch {
    // من غير المسار: الفريق الحالي
  }
  const squadAt = (k: number) => pathSquads[Math.min(k, pathSquads.length - 1)] ?? squad;
  const out: Record<ChipName, ChipGwValue[]> = { wildcard: [], freehit: [], bboost: [], '3xc': [] };
  for (const ch of i.chips) {
    for (let gw = ch.startEvent; gw <= ch.stopEvent; gw++) {
      const k = idx.get(gw);
      if (k === undefined) continue;
      const exact = gw <= ext.exactUpTo;
      const sq = squadAt(k);
      const lu = bestLineup(sq, k, xpOf, posOf);
      if (ch.name === '3xc') {
        // المكسب = المتوقع للكابتن (مرة زيادة)، ومعاه تفضيل صغير للسقف: + احتمال الـ 15 نقطة (من 0 لـ 1) من الـ Monte Carlo.
        // يعني لو جولتين قريبين في المتوقع، اللي فرصة الجولة الكبيرة فيها أعلى تكسب (D36)
        let capId = lu.captain;
        let hb = exact ? i.haulOf?.(capId, k) ?? null : null;
        if (exact && i.haulOf) {
          // أحسن 3 في التشكيلة بالمتوقع، ونختار اللي المتوقع + احتمال الـ 15 عنده أعلى
          for (const id of lu.xi.slice().sort((a, b) => xpOf(b, k) - xpOf(a, k)).slice(0, 3)) {
            const h = i.haulOf(id, k);
            if (h && xpOf(id, k) + h.p15 > xpOf(capId, k) + (hb?.p15 ?? 0)) {
              capId = id;
              hb = h;
            }
          }
        }
        out['3xc'].push({ gw, gain: xpOf(capId, k) + (hb?.p15 ?? 0), exact, captain: { id: capId, xp: xpOf(capId, k), p15: hb?.p15 ?? null, range: hb?.range ?? null } });
      } else if (ch.name === 'bboost') {
        out.bboost.push({ gw, gain: lu.bench.reduce((a, id) => a + xpOf(id, k), 0), exact });
      } else if (ch.name === 'freehit') {
        const w = ext.gws.map((_, j) => (j === k ? 1 : 0));
        const fh = bestSquad(ext.players, { budget, weights: w }, exact ? i.solver : null);
        out.freehit.push({ gw, gain: Math.max(0, bestLineup(fh.squad, k, xpOf, posOf).points - lu.points), exact, squad: exact ? fh.squad : undefined });
      } else {
        // الوايلد كارد: أحسن 15 على 8 جولات من الجولة دي (بفلوس البيع)، قدام فريقك على نفس الجولات
        const wc = wcSquadAt(i, ext, k, exact);
        let gain = 0;
        for (let j = k; j < Math.min(ext.gws.length, k + WC_HORIZON); j++) {
          gain += WC_WEIGHTS[j - k]! * (bestLineup(wc.squad, j, xpOf, posOf).points - bestLineup(squadAt(j), j, xpOf, posOf).points);
        }
        // التبديلات المجانية كانت هتعوّض جزء من الفرق ده من غير الشيبة: بناخد النص (تقدير، D37)
        out.wildcard.push({ gw, gain: Math.max(0, gain * (i.wcScale ?? WC_SCALE)), exact, squad: exact ? wc.squad : undefined });
      }
    }
  }
  return out;
}

/**
 * المرحلة 10 (ب): حاجات غير "الفرق المتوقع" ممكن تقول إن الوايلد كارد مستاهل دلوقتي.
 * كلها من اللي معروف وقت القرار: فريقك، والتوقعات، وعدد الماتشات الجاية.
 */
export interface WcSignals {
  /** لاعيبة في فريقك احتمال إنهم يبدأوا أقل من 30% (مصاب أو مش بيلعب) */
  dead: number;
  /** لاعيبة في فريقك متوقعهم في الجولة دي أقل من نقطتين */
  weak: number;
  /** مجموع جولات البلانك للاعيبة فريقك في الـ 8 جولات الجاية */
  squadBlanks: number;
  /** مجموع جولات الدبل للاعيبة فريقك في الـ 8 جولات الجاية */
  squadDoubles: number;
  /** عدد (فريق × جولة) دبل في الدوري كله في الـ 8 جولات الجاية: فرصة للوايلد كارد */
  leagueDoubles: number;
  /** عدد (فريق × جولة) بلانك في الدوري كله في الـ 8 جولات الجاية */
  leagueBlanks: number;
  /** التبديلات المجانية دلوقتي */
  ft: number;
}

export function wcSignals(plan: PlanInput, fixtureCount: Record<number, Record<number, number>>, horizon = WC_HORIZON): WcSignals {
  const pm = new Map(plan.players.map((p) => [p.id, p]));
  const g0 = plan.gws[0] ?? 0;
  const ids = plan.squad.map((s) => s.id);
  const out: WcSignals = { dead: 0, weak: 0, squadBlanks: 0, squadDoubles: 0, leagueDoubles: 0, leagueBlanks: 0, ft: plan.ft };
  for (const id of ids) {
    const p = pm.get(id);
    if (!p) continue;
    if (p.pStart < 0.3) out.dead++;
    if ((p.xp[0] ?? 0) < 2) out.weak++;
  }
  const teams = new Set<number>();
  for (const c of Object.values(fixtureCount)) for (const t of Object.keys(c)) teams.add(Number(t));
  for (let g = g0; g < g0 + horizon && g <= 38; g++) {
    const c = fixtureCount[g];
    if (!c) continue;
    for (const t of teams) {
      const n = c[t] ?? 0;
      if (n === 0) out.leagueBlanks++;
      if (n >= 2) out.leagueDoubles++;
    }
    for (const id of ids) {
      const n = c[pm.get(id)?.team ?? -1] ?? 0;
      if (n === 0) out.squadBlanks++;
      if (n >= 2) out.squadDoubles++;
    }
  }
  return out;
}

export interface ChipPlanItem {
  chip: ChipName;
  gw: number;
  gain: number;
  exact: boolean;
  /** أحسن جولة تانية ليها، وبكام */
  alt: { gw: number; gain: number } | null;
  captain?: ChipGwValue['captain'];
  squad?: number[];
  /** لسه بدري: تقدير، وأحسن جولة تانية بنفس المكسب تقريبًا (مفيش دبل أو بلانك يفرق)، فالجولة مش محددة بجد */
  open?: boolean;
  /** استنى: المكسب صغير (أقل من CHIP_MIN_GAIN) ولسه فيه جولات قبل ما تضيع، فمتتلعبش دلوقتي */
  wait?: boolean;
  /** البنش بوست ده محسوب على فريق الوايلد كارد اللي اتبنى ليه (D43) */
  afterWc?: boolean;
  /** مدى النسخة دي من الشيبة (النص الأول أو التاني) */
  startEvent: number;
  stopEvent: number;
}

export interface SeasonChipPlan {
  items: ChipPlanItem[];
  total: number;
}

/** توزيع الشيبس على الجولات: كل شيبة في جولة، ومفيش شيبتين في نفس الجولة، وأعلى مجموع */
/** أقل مكسب (نقط) عشان نقول "العبها" قبل آخر جولة ليها. أقل من كده: استنى، يمكن يجي دبل أو بلانك */
export const CHIP_MIN_GAIN = 4;

/** الشيبة اللي المفروض تتلعب في الجولة دي فعلًا (مش "لسه بدري" ولا "استنى") */
export function chipToPlay(plan: SeasonChipPlan | null | undefined, gw: number): ChipPlanItem | null {
  return plan?.items.find((it) => it.gw === gw && !it.open && !it.wait) ?? null;
}

export function seasonChipPlan(i: SeasonInput, values = chipValues(i)): SeasonChipPlan {
  const chips = i.chips.filter((c) => values[c.name].length);
  let best: { items: ChipPlanItem[]; total: number } = { items: [], total: -1 };
  const used = new Set<number>();
  // كل نسخة من الشيبة (النص الأول والتاني) ليها مداها: بنشيل الـ window مع الاختيار
  const pick: { chip: ChipName; v: ChipGwValue; w: ChipWindow }[] = [];
  const rec = (n: number, total: number) => {
    if (n === chips.length) {
      if (total > best.total) {
        best = {
          total,
          items: pick.map((p) => ({ chip: p.chip, gw: p.v.gw, gain: p.v.gain, exact: p.v.exact, alt: null, captain: p.v.captain, squad: p.v.squad, startEvent: p.w.startEvent, stopEvent: p.w.stopEvent })),
        };
      }
      return;
    }
    const ch = chips[n]!;
    for (const v of values[ch.name]) {
      if (v.gw < ch.startEvent || v.gw > ch.stopEvent || used.has(v.gw)) continue;
      used.add(v.gw);
      pick.push({ chip: ch.name, v, w: ch });
      rec(n + 1, total + v.gain);
      pick.pop();
      used.delete(v.gw);
    }
  };
  rec(0, 0);
  // أحسن جولة تانية لكل شيبة (عشان "مكسبها هنا قدام هناك")
  // (من الجولات الفاضية بس: لو الجولة الأحسن واخدها شيبة تانية، ده مش بديل حقيقي)
  const taken = new Set(best.items.map((x) => x.gw));
  for (const it of best.items) {
    const others = values[it.chip].filter((v) => !taken.has(v.gw) && v.gw >= it.startEvent && v.gw <= it.stopEvent).sort((a, b) => b.gain - a.gain);
    it.alt = others[0] ? { gw: others[0].gw, gain: others[0].gain } : null;
    it.open = !it.exact && !!it.alt && it.gain - it.alt.gain < 0.05;
    it.wait = !it.open && it.gain < CHIP_MIN_GAIN && it.gw < it.stopEvent;
  }
  // البنش بوست بعد الوايلد كارد (D43): نعيد بناء فريق الوايلد كارد والبنش محسوب كامل في جولة البنش بوست.
  // (الـ MILP بيعظّم نفس الهدف + البنش، فالفريق الجديد عمره ما يبقى أسوأ في المجموع)
  const wcIt = best.items.find((x) => x.chip === 'wildcard' && x.squad);
  const bbIt = wcIt && best.items.find((x) => x.chip === 'bboost' && x.gw > wcIt.gw && x.gw < wcIt.gw + WC_HORIZON);
  if (wcIt && bbIt && i.bbAfterWc !== false) {
    const toGw = Math.min(i.lastGw ?? 38, Math.max(...i.chips.map((c) => c.stopEvent), i.plan.gws[i.plan.gws.length - 1] ?? 0));
    const ext = extendXp(i.plan.players, i.plan.gws, i.fixtureCount, toGw);
    const k = ext.gws.indexOf(wcIt.gw);
    const j = ext.gws.indexOf(bbIt.gw);
    if (k >= 0 && j > k) {
      const sq = wcSquadAt(i, ext, k, true, j);
      if (sq.exact) {
        const pm = new Map(ext.players.map((p) => [p.id, p]));
        const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
        const lu = bestLineup(sq.squad, j, xpOf, (id) => pm.get(id)!.pos);
        const bench = lu.bench.reduce((a, id) => a + xpOf(id, j), 0);
        // البنش بوست هيتلعب على فريق الوايلد كارد ده، فمكسبه = بنشه هو (مش بنش الفريق القديم)
        wcIt.squad = sq.squad;
        best.total += bench - bbIt.gain;
        bbIt.gain = bench;
        bbIt.afterWc = true;
      }
    }
  }
  best.items.sort((a, b) => a.gw - b.gw);
  return { items: best.items, total: Math.max(0, best.total) };
}

/**
 * تحذير "آخر فرصة": الشيبة لسه ما اتلعبتش، والجولة الجاية آخر جولة ليها (أو قبلها بجولة)، والخطة مش حاططاها قبلها.
 * بيتبعت في إشعار الـ 24 ساعة.
 */
export function chipDeadlineWarnings(chips: { name: string; stopEvent: number }[], nextGw: number, plan?: SeasonChipPlan): { chip: string; stopEvent: number; lastChance: boolean }[] {
  return chips
    .filter((c) => c.stopEvent >= nextGw && c.stopEvent - nextGw <= 1)
    .filter((c) => !plan || !plan.items.some((it) => it.chip === c.name && it.gw < nextGw))
    .map((c) => ({ chip: c.name, stopEvent: c.stopEvent, lastChance: c.stopEvent === nextGw }));
}

/** عدد ماتشات كل فريق في كل جولة من قايمة الماتشات */
export function fixtureCounts(fixtures: { event: number | null; home: number; away: number }[]): Record<number, Record<number, number>> {
  const out: Record<number, Record<number, number>> = {};
  for (const f of fixtures) {
    if (f.event === null) continue;
    const m = (out[f.event] ??= {});
    m[f.home] = (m[f.home] ?? 0) + 1;
    m[f.away] = (m[f.away] ?? 0) + 1;
  }
  return out;
}

/** الشيبس اللي لسه ممكن تتلعب: نسخة النص ده (من الجولة الجاية)، ونسخة النص التاني لو لسه ما بدأش */
export function chipWindows(team: { chipsLeft: { name: string; stopEvent: number }[]; chipsUsed: { name: string; event: number }[] }, next: number): ChipWindow[] {
  const ok = (n: string): n is ChipWindow['name'] => ['wildcard', 'freehit', 'bboost', '3xc'].includes(n);
  const out: ChipWindow[] = team.chipsLeft.filter((c) => ok(c.name)).map((c) => ({ name: c.name as ChipWindow['name'], startEvent: next, stopEvent: c.stopEvent }));
  if (next < SECOND_HALF_FROM) {
    const used2 = new Set(team.chipsUsed.filter((c) => c.event >= SECOND_HALF_FROM).map((c) => c.name));
    for (const n of ['wildcard', 'freehit', 'bboost', '3xc'] as const) if (!used2.has(n)) out.push({ name: n, startEvent: SECOND_HALF_FROM, stopEvent: 38 });
  }
  return out;
}

