/**
 * سجل القرارات (المرحلة 6): الأبلكيشن اقترح إيه، وانت عملت إيه، وكل واحد فيهم جاب كام.
 *
 * الحساب بالبلدي:
 * - الكابتن: (نقط الكابتن المقترح − نقط الكابتن اللي اخترته) × (المضاعف − 1).
 *   لو الكابتن ملعبش ولا دقيقة، النايب بياخد مكانه (للطرفين، زي قواعد FPL).
 * - التبديلات: (اللي جابوه المقترح شراهم − اللي جابوه المقترح بيعهم − الخصم)
 *   قدام نفس الحسبة لتبديلاتك انت. الحسبة دي تقريبية: بتفترض إن اللي اشتريته بيلعب مكان اللي بعته.
 * - في جولة الوايلد كارد أو الفري هيت: الفريق كله بيتغير، فالتبديلات مش بتتقارن.
 * - لو الخطة المحفوظة اتحسبت بعد ما سجّلت تبديلاتك (D66): مش معروف كنا بنقترح إيه قبلها،
 *   فالتبديلات مش بتتقارن، والكابتن بس هو اللي بيتحسب.
 */
import type { PlanSummary } from '../plan/build';

/** تبديلة من FPL (بتبان بعد الديدلاين): الجولة والوقت بس هما اللي بيلزموا هنا */
export interface TransferTime {
  event: number;
  time: string;
}

/**
 * الخطة دي اتحسبت بعد ما بدأت تبديلاتك للجولة؟ (D66)
 * - خطة جديدة من الموبايل: فيها `done` (التبديلات اللي كانت متسجلة ساعتها).
 * - خطة قديمة من الموبايل (قبل D66، زي الجولة 15): لو فيه تبديلة للجولة دي اتعملت قبل ما الخطة تتبعت.
 * - خطة السيرفر: لأ دايمًا، لأن السيرفر مش بيشوف تبديلاتك قبل الديدلاين.
 */
export function planAfterTransfers(plan: PlanSummary, transfers?: TransferTime[] | null): boolean {
  if (plan.done) return plan.done.length > 0;
  if (plan.source !== 'device' || !transfers?.length) return false;
  const at = Date.parse(plan.at);
  if (!Number.isFinite(at)) return false;
  return transfers.some((t) => t.event === plan.gw && Date.parse(t.time) < at);
}

/**
 * الموبايل بعت خطة قبل الديدلاين: نعمل فيها إيه في السجل؟ (D66)
 * - `write`: نكتبها، وتبقى هي خطة الجولة (والسيرفر ما يكتبش فوقها).
 * - `weak`: نكتبها عشان مفيش غيرها، بس السيرفر يقدر يكتب فوقها بخطته (اللي محسوبة على فريقك قبل التبديلات).
 * - `keep`: نسيب الخطة اللي قبلها، لأن دي اتحسبت بعد تبديلاتك.
 */
export function planLogAction(plan: Pick<PlanSummary, 'done'>, hasLogged: boolean): 'write' | 'weak' | 'keep' {
  if (!plan.done?.length) return 'write';
  return hasLogged ? 'keep' : 'weak';
}

/** تشكيلتك في الجولة (بتتحفظ من الـ picks قبل ما الجولة اللي بعدها تبدأ) */
export interface SquadSnapshot {
  gw: number;
  /** [id, multiplier, captain, vice] */
  picks: [number, number, boolean, boolean][];
  chip: string | null;
}

/** نتيجة الجولة الرسمية من history */
export interface GwResult {
  points: number;
  /** نقط الخصم (4 لكل تبديلة زيادة) */
  hitsCost: number;
}

/** نقط ودقايق كل لاعب في الجولة (اللي مش موجود = صفر) */
export type GwPoints = Map<number, { pts: number; min: number }>;

export interface LedgerMove {
  out: number;
  outName?: string;
  outPts: number;
  in: number;
  inName?: string;
  inPts: number;
}

export interface LedgerEntry {
  unchangedPoints?: number | null;
  audit?: ReturnType<typeof import('./audit').auditTransfers>;
  gw: number;
  status: 'pending' | 'done';
  /** الخطة اتعملت فين: السيرفر ولا الموبايل */
  source: PlanSummary['source'];
  /** نقطك الحقيقية بعد الخصم */
  actual: number | null;
  captain: {
    planned: number;
    plannedName?: string;
    /** الكابتن الفعلي في الحسبة بعد قاعدة النايب */
    plannedEffective: number;
    plannedPts: number | null;
    actual: number | null;
    actualName?: string;
    actualEffective: number | null;
    actualPts: number | null;
    mult: number;
    followed: boolean;
    /** الخطة − انت (موجب = الخطة كانت هتكسبك) */
    delta: number | null;
  };
  transfers: {
    planned: LedgerMove[];
    plannedHits: number;
    mine: LedgerMove[];
    myHitsCost: number;
    /** التبديلات المقترحة اللي نفذتها */
    followedCount: number;
    /** null = مش بتتقارن (وايلد كارد / فري هيت / مفيش تشكيلة قديمة / الخطة اتحسبت بعد تبديلاتك) */
    delta: number | null;
    skipReason?: 'wildcard' | 'freehit' | 'no_prev' | 'after_transfers';
  };
  chip: { planned: string | null; actual: string | null };
  /** كل حاجة زي الخطة */
  followed: boolean;
  /** نقط الخطة التقريبية = actual + الفرق */
  planPoints: number | null;
  /** الخطة − انت */
  delta: number | null;
  /** المكسب من اللي نفذته من اقتراحاتنا (التبديلات المنفذة + الكابتن لو مشيت عليه، قدام لو كنت خزّنت) */
  followedGain: number | null;
}

export interface LedgerInput {
  plan: PlanSummary;
  prevSquad: number[] | null;
  squad: SquadSnapshot | null;
  result: GwResult | null;
  points: GwPoints | null;
  names?: Map<number, string>;
  /** تبديلاتك من FPL بمواعيدها (عشان نعرف لو الخطة اتحسبت بعدها) */
  transfers?: TransferTime[] | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** الكابتن الفعلي: لو الكابتن ملعبش ولا دقيقة والنايب لعب، النايب ياخد مكانه */
function effective(cap: number, vice: number | null, points: GwPoints): number {
  const c = points.get(cap);
  if (c && c.min > 0) return cap;
  if (vice !== null && (points.get(vice)?.min ?? 0) > 0) return vice;
  return cap;
}

export function ledgerEntry(i: LedgerInput): LedgerEntry {
  const { plan, prevSquad, squad, result, points } = i;
  const nm = (id: number) => i.names?.get(id);
  const pts = (id: number) => points?.get(id)?.pts ?? 0;
  const done = !!(points && result && squad);

  const cap = squad?.picks.find((p) => p[2]) ?? null;
  const vice = squad?.picks.find((p) => p[3]) ?? null;
  const chipActual = squad?.chip ?? null;
  const plannedChip = plan.chips.find((c) => c.gw === plan.gw && c.gain >= 6)?.chip ?? null;
  const mult = chipActual === '3xc' ? 3 : 2;

  // ── الكابتن
  const plannedEff = points ? effective(plan.captain.id, plan.vice?.id ?? null, points) : plan.captain.id;
  const actualEff = cap && points ? effective(cap[0], vice?.[0] ?? null, points) : (cap?.[0] ?? null);
  const plannedPts = done ? pts(plannedEff) : null;
  const actualPts = done && actualEff !== null ? pts(actualEff) : null;
  const capDelta = plannedPts !== null && actualPts !== null ? (plannedPts - actualPts) * (mult - 1) : null;

  // ── التبديلات
  const squadIds = new Set(squad?.picks.map((p) => p[0]) ?? []);
  const move = (out: number, inn: number): LedgerMove => ({ out, outName: nm(out), outPts: pts(out), in: inn, inName: nm(inn), inPts: pts(inn) });
  const planned = plan.moves.map((m) => ({ ...move(m.out, m.in), outName: m.outName || nm(m.out), inName: m.inName || nm(m.in) }));
  let mine: LedgerMove[] = [];
  if (prevSquad && squad) {
    const ins = squad.picks.map((p) => p[0]).filter((id) => !prevSquad.includes(id));
    const outs = prevSquad.filter((id) => !squadIds.has(id));
    // بنوصّل كل داخل بخارج بالترتيب (الترتيب مش بيفرق في المجموع)
    mine = ins.map((id, k) => move(outs[k] ?? 0, id));
  }
  const followedCount = squad ? plan.moves.filter((m) => squadIds.has(m.in) && !squadIds.has(m.out)).length : 0;
  const sum = (ms: LedgerMove[]) => ms.reduce((s, m) => s + m.inPts - m.outPts, 0);
  let skipReason: LedgerEntry['transfers']['skipReason'];
  if (chipActual === 'wildcard') skipReason = 'wildcard';
  else if (chipActual === 'freehit') skipReason = 'freehit';
  else if (planAfterTransfers(plan, i.transfers)) skipReason = 'after_transfers';
  else if (!prevSquad) skipReason = 'no_prev';
  const myHitsCost = result?.hitsCost ?? 0;
  const trDelta = done && !skipReason ? sum(planned) - 4 * plan.hits - (sum(mine) - myHitsCost) : null;

  const capFollowed = cap !== null && cap[0] === plan.captain.id;
  // لو الخطة اتحسبت بعد تبديلاتك، مش معروف مشيت عليها ولا لأ
  const followed = !!squad && skipReason !== 'after_transfers' && capFollowed && followedCount === plan.moves.length && mine.length === followedCount && plannedChip === chipActual;

  const delta = capDelta !== null ? capDelta + (trDelta ?? 0) : null;
  const actual = result ? result.points - result.hitsCost : null;

  // اللي كسبته من اللي نفذته: التبديلات المقترحة المنفذة (قدام إنك كنت تخزّن)
  let followedGain: number | null = null;
  if (done && !skipReason) {
    followedGain = planned.filter((m) => squadIds.has(m.in) && !squadIds.has(m.out)).reduce((s, m) => s + m.inPts - m.outPts, 0);
  }

  return {
    gw: plan.gw,
    status: done ? 'done' : 'pending',
    source: plan.source,
    actual,
    captain: {
      planned: plan.captain.id,
      plannedName: plan.captain.name || nm(plan.captain.id),
      plannedEffective: plannedEff,
      plannedPts,
      actual: cap?.[0] ?? null,
      actualName: cap ? nm(cap[0]) : undefined,
      actualEffective: actualEff,
      actualPts,
      mult,
      followed: capFollowed,
      delta: capDelta !== null ? r1(capDelta) : null,
    },
    transfers: {
      planned,
      plannedHits: plan.hits,
      mine,
      myHitsCost,
      followedCount,
      delta: trDelta !== null ? r1(trDelta) : null,
      skipReason,
    },
    chip: { planned: plannedChip, actual: chipActual },
    followed,
    planPoints: actual !== null && delta !== null ? r1(actual + delta) : null,
    delta: delta !== null ? r1(delta) : null,
    followedGain: followedGain !== null ? r1(followedGain) : null,
  };
}

export interface LedgerSummary {
  captainOnly?: number;
  /** الجولات اللي خلصت واتحسبت */
  gws: number;
  /** مجموع (الخطة − انت): لو موجب، الخطة كانت هتكسبك النقط دي */
  delta: number;
  captainDelta: number;
  transfersDelta: number;
  /** مجموع المكسب من التبديلات المقترحة اللي نفذتها */
  followedGain: number;
  /** عدد الجولات اللي مشيت فيها على الخطة بالكامل */
  followedGws: number;
  /** عدد الجولات اللي الخطة كانت فيها أحسن / انت أحسن / زي بعض */
  planBetter: number;
  youBetter: number;
  same: number;
}

export function summarizeLedger(entries: LedgerEntry[]): LedgerSummary {
  const done = entries.filter((e) => e.status === 'done' && e.delta !== null);
  const s: LedgerSummary = { gws: done.length, delta: 0, captainDelta: 0, transfersDelta: 0, followedGain: 0, followedGws: 0, planBetter: 0, youBetter: 0, same: 0 };
  s.captainOnly = done.filter(e=>e.transfers.skipReason).length;
  for (const e of done) {
    s.delta += e.delta!;
    s.captainDelta += e.captain.delta ?? 0;
    s.transfersDelta += e.transfers.delta ?? 0;
    s.followedGain += e.followedGain ?? 0;
    if (e.transfers.skipReason) continue;
    if (e.followed) s.followedGws++;
    if (e.delta! > 0) s.planBetter++;
    else if (e.delta! < 0) s.youBetter++;
    else s.same++;
  }
  s.delta = r1(s.delta);
  s.captainDelta = r1(s.captainDelta);
  s.transfersDelta = r1(s.transfersDelta);
  s.followedGain = r1(s.followedGain);
  return s;
}
