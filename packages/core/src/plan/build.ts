/**
 * ربط الموديل بالمساعد: من التوقعات + bootstrap + ملخص الفريق لمدخلات الـ solver، ومن نتيجة الـ solver لملخص خطة صغير
 * (ده اللي بيتخزن على السيرفر وبيتبعت في تذكير الديدلاين وإشعار "الخطة اتغيرت").
 */
import type { PlayerSlim } from '../fpl/types';
import type { TeamSummary } from '../fpl/team';
import type { Projection } from '../model/predict';
import { captainPicks, chipAdvice, planNext, type ChipAdvice, type Plan, type PlanInput, type PlanPlayer, type Risk } from './solver';

export function toPlanPlayers(proj: Projection[], players: PlayerSlim[]): PlanPlayer[] {
  const pm = new Map(players.map((p) => [p.id, p]));
  return proj.map((x) => {
    const p = pm.get(x.id)!;
    return {
      id: x.id,
      name: p.web_name,
      team: p.team,
      pos: x.pos,
      price: p.now_cost,
      xp: x.xp,
      pStart: x.rates.pStart * (x.avail[0] ?? 1),
      owned: parseFloat(p.selected_by_percent) || 0,
    };
  });
}

export interface PlanPrefs {
  risk?: Risk;
  locked?: number[];
  banned?: number[];
  reserve?: number;
}

export function planInput(team: TeamSummary, players: PlanPlayer[], gws: number[], prefs: PlanPrefs = {}, effort: 'server' | 'device' = 'device'): PlanInput {
  // لاعب في الفريق مش في قايمة التوقعات (اتشال من اللعبة مثلًا): بيدخل بتوقع صفر عشان الحساب يكمل
  const have = new Set(players.map((p) => p.id));
  const POS = ['GKP', 'DEF', 'MID', 'FWD'] as const;
  const missing: PlanPlayer[] = team.squad
    .filter((s) => !have.has(s.id))
    .map((s) => ({ id: s.id, name: s.name, team: s.team, pos: POS[s.elementType - 1] ?? 'MID', price: s.now, xp: gws.map(() => 0), pStart: 0, owned: 0 }));
  return {
    players: missing.length ? [...players, ...missing] : players,
    squad: team.squad.map((s) => ({ id: s.id, sell: s.sell })),
    bank: team.bank,
    ft: team.freeTransfers.effective,
    gws,
    risk: prefs.risk ?? 'balanced',
    locked: prefs.locked,
    banned: prefs.banned,
    reserve: prefs.reserve,
    beam: effort === 'server' ? 1 : 14,
    candidates: effort === 'server' ? 8 : 70,
  };
}

/** ملخص الخطة اللي بيتخزن ويتبعت في الإشعارات */
export interface PlanSummary {
  gw: number;
  recommended: 'roll' | 'safe' | 'bold';
  moves: { out: number; outName: string; in: number; inName: string }[];
  hits: number;
  gain: number;
  captain: { id: number; name: string; xp: number };
  vice: { id: number; name: string; xp: number };
  nextPoints: number;
  options: { kind: 'roll' | 'safe' | 'bold'; moves: { out: number; in: number }[]; gain: number; hits: number }[];
  chips: { chip: string; gw: number | null; gain: number; stopEvent: number }[];
  /** الشيبس جاية من خطة الموسم (المرحلة 8): الجولة دي مختارة من المساعد، مش أحسن جولة في الأفق وبس */
  chipsPlanned?: boolean;
  /** من فين اتحسبت: السيرفر ولا الموبايل (لو الموبايل بعت خطته) */
  source: 'server' | 'device';
  at: string;
  /**
   * التبديلات اللي كنت سجلتها في الأبلكيشن لما الخطة دي اتحسبت (D66).
   * لو فيها حاجة، الخطة اتحسبت على فريقك بعد التبديلات، فمش هي اللي اقترحناها قبلها.
   * مش موجودة = خطة قديمة (قبل D66) أو من السيرفر.
   */
  done?: { out: number; in: number }[];
}

export function summarizePlan(plan: Plan, players: PlanPlayer[], chips: ChipAdvice[] = [], source: PlanSummary['source'] = 'server'): PlanSummary {
  const pm = new Map(players.map((p) => [p.id, p]));
  const opt = plan.options.find((o) => o.kind === plan.recommended)!;
  const nm = (id: number) => pm.get(id)?.name ?? String(id);
  const xp0 = (id: number) => Math.round((pm.get(id)?.xp[0] ?? 0) * 10) / 10;
  return {
    gw: plan.gw,
    recommended: plan.recommended,
    moves: opt.moves.map((m) => ({ out: m.out, outName: nm(m.out), in: m.in, inName: nm(m.in) })),
    hits: opt.hits,
    gain: Math.round(opt.gain * 10) / 10,
    captain: { id: plan.lineup.captain, name: nm(plan.lineup.captain), xp: xp0(plan.lineup.captain) },
    vice: { id: plan.lineup.vice, name: nm(plan.lineup.vice), xp: xp0(plan.lineup.vice) },
    nextPoints: Math.round(opt.nextPoints * 10) / 10,
    options: plan.options.map((o) => ({ kind: o.kind, moves: o.moves, gain: Math.round(o.gain * 10) / 10, hits: o.hits })),
    chips: chips.map((c) => ({ chip: c.chip, gw: c.best?.gw ?? null, gain: Math.round((c.best?.gain ?? 0) * 10) / 10, stopEvent: c.stopEvent })),
    source,
    at: new Date().toISOString(),
  };
}

/** الفريق بعد تبديلات الخطة، بفلوس البيع (القدام بفلوس بيعهم الحقيقية، والجداد بسعر الشرا) والبنك اللي فاضل */
export function squadAfterPlan(team: TeamSummary, plan: Plan, players: PlanPlayer[]): { squad: { id: number; sell: number }[]; bank: number } {
  const pm = new Map(players.map((p) => [p.id, p]));
  const sell = new Map(team.squad.map((s) => [s.id, s.sell]));
  const opt = plan.options.find((o) => o.kind === plan.recommended)!;
  let bank = team.bank;
  for (const m of opt.moves) {
    bank += (sell.get(m.out) ?? 0) - (pm.get(m.in)?.price ?? 0);
    sell.delete(m.out);
    sell.set(m.in, pm.get(m.in)?.price ?? 0);
  }
  return { squad: plan.squadAfter.map((id) => ({ id, sell: sell.get(id) ?? 0 })), bank };
}

/** الخطة كاملة للسيرفر: قرار الجولة + الكابتن + التريبل كابتن (الفري هيت تقيل، على الموبايل بس) */
export function serverPlan(team: TeamSummary, players: PlanPlayer[], gws: number[], prefs: PlanPrefs = {}): PlanSummary {
  const input = planInput(team, players, gws, prefs, 'server');
  const plan = planNext(input);
  const tc = chipAdvice({ ...input, ...squadAfterPlan(team, plan, players) }, team.chipsLeft.filter((c) => c.name === '3xc'));
  return summarizePlan(plan, players, tc, 'server');
}

export { captainPicks };
