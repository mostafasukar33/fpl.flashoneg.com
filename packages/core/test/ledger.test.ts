import { describe, expect, it } from 'vitest';
import { ledgerEntry, planAfterTransfers, planLogAction, summarizeLedger, type GwPoints, type PlanSummary, type SquadSnapshot } from '../src';

// فريق صغير للتجربة: 1..15 في التشكيلة القديمة
const prev = Array.from({ length: 15 }, (_, k) => k + 1);

function plan(p: Partial<PlanSummary> = {}): PlanSummary {
  return {
    gw: 15,
    recommended: 'safe',
    moves: [{ out: 5, outName: 'Out5', in: 100, inName: 'In100' }],
    hits: 0,
    gain: 3,
    captain: { id: 1, name: 'Cap1', xp: 7 },
    vice: { id: 2, name: 'Vice2', xp: 6 },
    nextPoints: 55,
    options: [],
    chips: [],
    source: 'device',
    at: '2026-12-12T10:00:00Z',
    ...p,
  };
}

function squad(ids: number[], cap: number, vice: number, chip: string | null = null): SquadSnapshot {
  return { gw: 15, picks: ids.map((id) => [id, id === cap ? (chip === '3xc' ? 3 : 2) : 1, id === cap, id === vice]), chip };
}

function pts(m: Record<number, [number, number]>): GwPoints {
  return new Map(Object.entries(m).map(([id, [p, min]]) => [Number(id), { pts: p, min }]));
}

describe('سجل القرارات', () => {
  it('مشيت على الخطة بالظبط: الفرق صفر، والمكسب من التبديلة محسوب', () => {
    const now = [...prev.filter((x) => x !== 5), 100];
    const e = ledgerEntry({
      plan: plan(),
      prevSquad: prev,
      squad: squad(now, 1, 2),
      result: { points: 60, hitsCost: 0 },
      points: pts({ 1: [10, 90], 2: [2, 90], 5: [1, 90], 100: [8, 90] }),
    });
    expect(e.status).toBe('done');
    expect(e.followed).toBe(true);
    expect(e.delta).toBe(0);
    expect(e.planPoints).toBe(60);
    expect(e.followedGain).toBe(7); // 8 - 1
    expect(e.transfers.followedCount).toBe(1);
  });

  it('كابتن مختلف: الفرق = (نقط كابتننا − نقط كابتنك) × 1', () => {
    const now = [...prev.filter((x) => x !== 5), 100];
    const e = ledgerEntry({
      plan: plan(),
      prevSquad: prev,
      squad: squad(now, 3, 2),
      result: { points: 50, hitsCost: 0 },
      points: pts({ 1: [12, 90], 3: [2, 90], 100: [3, 90] }),
    });
    expect(e.captain.followed).toBe(false);
    expect(e.captain.delta).toBe(10);
    expect(e.delta).toBe(10);
    expect(e.planPoints).toBe(60);
    expect(e.followed).toBe(false);
  });

  it('التريبل كابتن بيضاعف فرق الكابتن مرتين', () => {
    const e = ledgerEntry({
      plan: plan({ moves: [] }),
      prevSquad: prev,
      squad: squad(prev, 3, 2, '3xc'),
      result: { points: 50, hitsCost: 0 },
      points: pts({ 1: [10, 90], 3: [4, 90] }),
    });
    expect(e.captain.mult).toBe(3);
    expect(e.captain.delta).toBe(12);
  });

  it('الكابتن المقترح ملعبش: النايب بياخد مكانه في الحسبة', () => {
    const e = ledgerEntry({
      plan: plan({ moves: [] }),
      prevSquad: prev,
      squad: squad(prev, 3, 4),
      result: { points: 40, hitsCost: 0 },
      points: pts({ 1: [0, 0], 2: [6, 90], 3: [5, 90] }),
    });
    expect(e.captain.plannedEffective).toBe(2);
    expect(e.captain.delta).toBe(1); // 6 - 5
  });

  it('تبديلات مختلفة بخصم: الخصم بيتحسب على اللي عمله', () => {
    // الخطة: 5 ← 100. انت: 5 ← 200 و6 ← 201 بـ -4
    const now = [...prev.filter((x) => x !== 5 && x !== 6), 200, 201];
    const e = ledgerEntry({
      plan: plan(),
      prevSquad: prev,
      squad: squad(now, 1, 2),
      result: { points: 64, hitsCost: 4 },
      points: pts({ 1: [6, 90], 5: [2, 90], 6: [1, 90], 100: [9, 90], 200: [3, 90], 201: [5, 90] }),
    });
    // الخطة: 9 - 2 = 7. انت: (3 + 5) - (2 + 1) - 4 = 1. الفرق 6
    expect(e.transfers.delta).toBe(6);
    expect(e.actual).toBe(60);
    expect(e.planPoints).toBe(66);
    expect(e.followedGain).toBe(0);
  });

  it('الوايلد كارد: التبديلات مش بتتقارن، والكابتن بس', () => {
    const now = [101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 1];
    const e = ledgerEntry({
      plan: plan(),
      prevSquad: prev,
      squad: squad(now, 1, 101, 'wildcard'),
      result: { points: 70, hitsCost: 0 },
      points: pts({ 1: [8, 90] }),
    });
    expect(e.transfers.delta).toBeNull();
    expect(e.transfers.skipReason).toBe('wildcard');
    expect(e.delta).toBe(0);
  });

  it('الجولة لسه مخلصتش: pending من غير أرقام', () => {
    const e = ledgerEntry({ plan: plan(), prevSquad: prev, squad: squad(prev, 1, 2), result: null, points: null });
    expect(e.status).toBe('pending');
    expect(e.delta).toBeNull();
    expect(e.captain.followed).toBe(true);
  });

  it('الملخص بيجمع الجولات اللي خلصت بس', () => {
    const a = ledgerEntry({ plan: plan({ moves: [] }), prevSquad: prev, squad: squad(prev, 3, 2), result: { points: 50, hitsCost: 0 }, points: pts({ 1: [10, 90], 3: [2, 90] }) });
    const b = ledgerEntry({ plan: plan({ gw: 16, moves: [] }), prevSquad: prev, squad: squad(prev, 1, 2), result: { points: 50, hitsCost: 0 }, points: pts({ 1: [3, 90] }) });
    const c = ledgerEntry({ plan: plan({ gw: 17 }), prevSquad: prev, squad: null, result: null, points: null });
    const s = summarizeLedger([a, b, c]);
    expect(s.gws).toBe(2);
    expect(s.delta).toBe(8);
    expect(s.planBetter).toBe(1);
    expect(s.same).toBe(1);
    expect(s.followedGws).toBe(1);
  });
});

// D66: الخطة اللي اتحسبت بعد ما سجّلت تبديلاتك ما ينفعش تتقارن بتبديلاتك
describe('سجل القرارات: خطة اتحسبت بعد تبديلاتك (D66)', () => {
  const tr = (event: number, time: string) => ({ event, time });

  it('خطة جديدة من الموبايل: done هي اللي بتحكم، مش مواعيد التبديلات', () => {
    expect(planAfterTransfers(plan({ done: [{ out: 5, in: 100 }] }))).toBe(true);
    // من غير تبديلات متسجلة: الموبايل كان لسه شايف فريقك القديم، حتى لو عملت تبديلات في FPL قبلها
    expect(planAfterTransfers(plan({ done: [] }), [tr(15, '2026-12-11T19:00:00Z')])).toBe(false);
  });

  it('خطة قديمة (قبل D66): بنعرف من مواعيد تبديلاتك في FPL', () => {
    const p = plan({ at: '2026-12-12T10:00:00Z' });
    expect(planAfterTransfers(p, [tr(15, '2026-12-11T19:01:55Z')])).toBe(true); // التبديلة قبل الخطة
    expect(planAfterTransfers(p, [tr(15, '2026-12-12T11:00:00Z')])).toBe(false); // التبديلة بعد الخطة
    expect(planAfterTransfers(p, [tr(14, '2026-12-01T10:00:00Z')])).toBe(false); // تبديلة جولة تانية
    expect(planAfterTransfers(p, null)).toBe(false);
    // خطة السيرفر محسوبة على فريقك قبل التبديلات دايمًا
    expect(planAfterTransfers(plan({ source: 'server' }), [tr(15, '2026-12-11T19:01:55Z')])).toBe(false);
  });

  it('الموبايل بعت خطة: تتكتب، ولا تتكتب مؤقت، ولا نسيب اللي قبلها', () => {
    expect(planLogAction(plan(), true)).toBe('write'); // موبايل قديم
    expect(planLogAction(plan({ done: [] }), true)).toBe('write');
    expect(planLogAction(plan({ done: [{ out: 5, in: 100 }] }), true)).toBe('keep');
    expect(planLogAction(plan({ done: [{ out: 5, in: 100 }] }), false)).toBe('weak');
  });

  it('زي الجولة 15: الخطة اتسجلت بعد 4 تبديلات، فالتبديلات مش بتتقارن والكابتن بس هو اللي بيتحسب', () => {
    const now = [...prev.filter((x) => x < 12), 100, 101, 102, 103];
    const e = ledgerEntry({
      plan: plan({ moves: [], at: '2026-12-12T10:00:00Z' }),
      prevSquad: prev,
      squad: squad(now, 1, 2),
      result: { points: 46, hitsCost: 0 },
      points: pts({ 1: [6, 90], 12: [20, 90], 13: [6, 90], 14: [7, 90], 15: [5, 90], 100: [2, 90], 101: [3, 90], 102: [2, 90], 103: [2, 90] }),
      transfers: [tr(15, '2026-12-09T20:09:29Z'), tr(15, '2026-12-11T19:01:55Z')],
    });
    expect(e.transfers.skipReason).toBe('after_transfers');
    expect(e.transfers.delta).toBeNull();
    expect(e.transfers.mine).toHaveLength(4); // تبديلاتك بتفضل باينة
    expect(e.captain.followed).toBe(true);
    expect(e.delta).toBe(0); // الكابتن زي الخطة، والتبديلات برّه الحسبة (مش −29)
    expect(e.followed).toBe(false);
    expect(e.followedGain).toBeNull();
    const s = summarizeLedger([e]);
    expect(s.transfersDelta).toBe(0);
    expect(s.captainOnly).toBe(1);
    expect(s.same).toBe(0);
    expect(s.planBetter).toBe(0);
  });

  it('خطة قبل التبديلات: الحسبة العادية زي ما هي', () => {
    const now = [...prev.filter((x) => x !== 5), 100];
    const e = ledgerEntry({
      plan: plan({ done: [] }),
      prevSquad: prev,
      squad: squad(now, 1, 2),
      result: { points: 60, hitsCost: 0 },
      points: pts({ 1: [10, 90], 5: [1, 90], 100: [8, 90] }),
      transfers: [tr(15, '2026-12-11T19:00:00Z')],
    });
    expect(e.transfers.skipReason).toBeUndefined();
    expect(e.followed).toBe(true);
    expect(e.followedGain).toBe(7);
  });
});

import { auditTransfers, unchanged, type Position } from '../src';
describe('حاسب المساعد',()=>{
  it('الخصم مرة واحدة، ولا تقييم لفترة فيها جولة ناقصة أو خطة ضايعة',()=>{
    const points=pts({5:[2,90],100:[5,90]});
    const e=ledgerEntry({plan:plan({hits:1}),prevSquad:prev,squad:squad(prev,1,2),result:{points:40,hitsCost:0},points});
    expect(auditTransfers(e,()=>points).map(a=>a.net)).toEqual([-1,5,14]);
    expect(auditTransfers(e,g=>g===16?null:points)).toHaveLength(1);
    e.transfers.skipReason='after_transfers';
    expect(auditTransfers(e,()=>points)).toEqual([]);
  });
  it('الدكة والنايب في الفريق القديم، واستبعاد الفري هيت والنسخة الناقصة',()=>{
    const pos:Position[]=['GKP','DEF','DEF','DEF','MID','MID','MID','MID','FWD','FWD','FWD','GKP','MID','DEF','DEF'];
    const byId=new Map(prev.map(id=>[id,pos[id-1]!]));
    const s=squad(prev,2,5);
    const points=pts({1:[1,90],5:[4,90],13:[20,90],14:[-2,90]});
    // باقي الأساسيين لعبوا بصفر عشان مفيش غير تبديل المدافع
    for(let id=3;id<=11;id++) if(id!==5) points.set(id,{min:90,pts:0});
    expect(unchanged(s,16,points,byId)).toBe(7);
    expect(unchanged({...s,chip:'freehit'},16,points,byId)).toBeNull();
    expect(unchanged(s,17,points,byId)).toBeNull();
  });
});
