import { describe, expect, it } from 'vitest';
import { computeFreeTransfers, purchasePrices, sellingPrice } from '../src/rules/transfers';

// تاريخ حقيقي لفريق (Team 3502303) لحد الجولة 14 — الأبلكيشن الرسمي بيقول 4 تبديلات مجانية للجولة 15
const current = [
  [1, 0, 0], [2, 0, 0], [3, 2, 0], [4, 0, 0], [5, 1, 0], [6, 0, 0], [7, 1, 0],
  [8, 0, 0], [9, 3, 0], [10, 0, 0], [11, 1, 0], [12, 0, 0], [13, 1, 0], [14, 0, 0],
].map(([event, event_transfers, event_transfers_cost]) => ({ event: event!, event_transfers: event_transfers!, event_transfers_cost: event_transfers_cost! }));
const chips = [{ name: 'bboost', event: 1 }, { name: 'wildcard', event: 4 }];

describe('free transfers', () => {
  it('matches the official app for a real team (4 FTs before GW15)', () => {
    const r = computeFreeTransfers({ current, chips, startedEvent: 1, maxExtraFreeTransfers: 4 });
    expect(r.next).toBe(4);
  });

  it('caps at 1 + max_extra_free_transfers', () => {
    const idle = Array.from({ length: 10 }, (_, i) => ({ event: i + 1, event_transfers: 0, event_transfers_cost: 0 }));
    expect(computeFreeTransfers({ current: idle, chips: [], startedEvent: 1, maxExtraFreeTransfers: 4 }).next).toBe(5);
  });

  it('handles hits: paid transfers do not consume free ones twice', () => {
    const h = [
      { event: 1, event_transfers: 0, event_transfers_cost: 0 },
      { event: 2, event_transfers: 3, event_transfers_cost: 8 }, // 1 مجاني + 2 بهيت
    ];
    expect(computeFreeTransfers({ current: h, chips: [], startedEvent: 1, maxExtraFreeTransfers: 4 }).next).toBe(1);
  });

  it('keeps banked transfers through a free hit without +1', () => {
    const h = [
      { event: 1, event_transfers: 0, event_transfers_cost: 0 },
      { event: 2, event_transfers: 0, event_transfers_cost: 0 }, // -> 2
      { event: 3, event_transfers: 0, event_transfers_cost: 0 }, // free hit: يفضل 2
    ];
    const r = computeFreeTransfers({ current: h, chips: [{ name: 'freehit', event: 3 }], startedEvent: 1, maxExtraFreeTransfers: 4 });
    expect(r.next).toBe(2);
  });

  it('late starter: first gameweek is unlimited', () => {
    const h = [5, 6].map((event) => ({ event, event_transfers: 0, event_transfers_cost: 0 }));
    expect(computeFreeTransfers({ current: h, chips: [], startedEvent: 5, maxExtraFreeTransfers: 4 }).next).toBe(2);
  });
});

describe('selling price', () => {
  it('keeps half the profit rounded down, full loss on drops', () => {
    expect(sellingPrice(55, 57)).toBe(56); // كالافيوري 5.5 -> 5.7 = 5.6
    expect(sellingPrice(55, 56)).toBe(55); // لو نزل 5.6 يبقى 5.5
    expect(sellingPrice(61, 64)).toBe(62); // جروس
    expect(sellingPrice(61, 63)).toBe(62); // لو نزل مش هيتأثر
    expect(sellingPrice(40, 39)).toBe(39);
  });

  it('purchase prices ignore free-hit gameweek transfers', () => {
    const t = [
      { element_in: 1, element_in_cost: 50, event: 3, time: '2026-08-30T10:00:00Z' },
      { element_in: 1, element_in_cost: 70, event: 9, time: '2026-10-20T10:00:00Z' }, // فري هيت
      { element_in: 2, element_in_cost: 80, event: 9, time: '2026-10-20T10:00:00Z' }, // فري هيت
    ];
    const p = purchasePrices([1, 2, 3], t, [9], (el) => (el === 2 ? 75 : 45));
    expect(p.get(1)).toBe(50);
    expect(p.get(2)).toBe(75);
    expect(p.get(3)).toBe(45);
  });
});
