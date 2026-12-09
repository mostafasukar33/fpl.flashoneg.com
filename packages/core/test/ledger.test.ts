import { describe, expect, it } from 'vitest';
import { ledgerEntry, summarizeLedger, type GwPoints, type PlanSummary, type SquadSnapshot } from '../src';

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
