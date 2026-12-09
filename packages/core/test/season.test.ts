import { describe, expect, it } from 'vitest';
import { chipCalendar, chipIdeas, seasonSummary, translateNews, type EntryHistory, type Fixture } from '../src';

describe('news translation', () => {
  it.each([
    ['Knee injury - Unknown return date', 'إصابة في الركبة، ومعروفش هيرجع إمتى'],
    ['Hamstring injury - Expected back 13 Dec', 'إصابة في العضلة الخلفية، راجع 13 ديسمبر'],
    ['Unspecified injury - 75% chance of playing', 'إصابة مش محددة، احتمال يلعب 75%'],
    ['Muscular injury - Expected back 02 Jan', 'إصابة عضلية، راجع 02 يناير'],
    ['Illness - 50% chance of playing', 'عيان، احتمال يلعب 50%'],
    ['Lack of match fitness - 25% chance of playing', 'مش جاهز بدنيًا، احتمال يلعب 25%'],
    ['Knock - 75% chance of playing', 'خبطة، احتمال يلعب 75%'],
    ['Suspended until 21 Dec', 'موقوف لحد 21 ديسمبر'],
    ['Has joined Juventus on loan for the rest of the season', 'راح Juventus إعارة لآخر الموسم'],
    ['has joined Arouca on loan for the rest of the seaon.', 'راح Arouca إعارة لآخر الموسم'],
    ['Has joined Oxford United on loan until January', 'راح Oxford United إعارة لحد يناير'],
    ['Has joined Al Hilal permanently', 'اتباع لـ Al Hilal'],
    ['has departed the club as a free agent.', 'ساب النادي'],
    ['not included in squad.', 'مش في القايمة'],
    ['Shin injury - Unknown return date', 'إصابة في القصبة، ومعروفش هيرجع إمتى'],
  ])('%s', (en, ar) => expect(translateNews(en)).toBe(ar));

  it('unknown text → null (the app shows the English)', () => {
    expect(translateNews('Something odd happened')).toBeNull();
    expect(translateNews('Elbow dislocation - Unknown return date')).toBeNull();
    expect(translateNews('')).toBeNull();
    expect(translateNews(null)).toBeNull();
  });
});

describe('my season', () => {
  const history: EntryHistory = {
    current: [
      { event: 1, points: 60, total_points: 60, rank: 100, overall_rank: 500_000, bank: 0, value: 1000, event_transfers: 0, event_transfers_cost: 0, points_on_bench: 4 },
      { event: 2, points: 40, total_points: 96, rank: 200, overall_rank: 900_000, bank: 0, value: 1000, event_transfers: 2, event_transfers_cost: 4, points_on_bench: 10 },
      { event: 3, points: 80, total_points: 176, rank: 50, overall_rank: 300_000, bank: 0, value: 1000, event_transfers: 1, event_transfers_cost: 0, points_on_bench: 1 },
    ],
    chips: [{ name: '3xc', event: 3 }],
  };
  const pk = (cap: number, vice: number, chip: string | null = null) => ({
    active_chip: chip,
    picks: Array.from({ length: 15 }, (_, i) => ({ element: i + 1, position: i + 1, multiplier: 1, is_captain: i + 1 === cap, is_vice_captain: i + 1 === vice })),
  });
  const pts = {
    1: { 1: [2, 90], 2: [12, 90], 3: [5, 90] },
    2: { 1: [0, 0], 2: [6, 90], 3: [9, 90] }, // الكابتن ملعبش ← النايب
    3: { 1: [10, 90], 2: [3, 90], 12: [20, 90] }, // 12 على البنش: مش من الاختيارات
  } as Record<number, Record<number, [number, number]>>;
  const s = seasonSummary(history, [{ id: 1, avg: 50 }, { id: 2, avg: 45 }, { id: 3, avg: 55 }], { 1: pk(1, 2), 2: pk(1, 2), 3: pk(1, 2, '3xc') }, pts);

  it('captain, vice fallback, triple captain, lost points', () => {
    expect(s.gws[0]!.captain).toEqual({ id: 1, pts: 4, mult: 2 });
    expect(s.gws[0]!.best).toEqual({ id: 2, pts: 12 });
    expect(s.gws[0]!.lost).toBe(10);
    expect(s.gws[1]!.captain).toEqual({ id: 2, pts: 12, mult: 2 });
    expect(s.gws[1]!.lost).toBe(3);
    expect(s.gws[2]!.captain).toEqual({ id: 1, pts: 30, mult: 3 });
    expect(s.gws[2]!.lost).toBe(0);
    expect(s.captainPts).toBe(46);
    expect(s.captainLost).toBe(13);
  });

  it('totals', () => {
    expect(s.total).toBe(176);
    expect(s.overallRank).toBe(300_000);
    expect(s.bestRank).toEqual({ gw: 3, rank: 300_000 });
    expect(s.bestGw!.gw).toBe(3);
    expect(s.worstGw!.gw).toBe(2);
    expect(s.aboveAvg).toBe(2);
    expect(s.hits).toBe(4);
    expect(s.bench).toBe(15);
    expect(s.chips).toEqual([{ name: '3xc', gw: 3, points: 80 }]);
  });

  it('missing picks → no captain data but still the GW', () => {
    const t = seasonSummary(history, [], {}, {});
    expect(t.gws).toHaveLength(3);
    expect(t.gws[0]!.captain).toBeNull();
    expect(t.captainLost).toBe(0);
  });
});

describe('chips calendar', () => {
  const f = (id: number, event: number | null, home: number, away: number): Fixture => ({ id, event, kickoff: null, home, away, hs: null, as: null, finished: false });
  const fixtures = [f(1, 20, 1, 2), f(2, 20, 3, 4), f(3, 21, 1, 3), f(4, 21, 1, 4), f(5, 21, 2, 3), f(6, 22, 1, 2), f(7, null, 3, 4)];
  const cal = chipCalendar(fixtures, [1, 2, 3, 4], 20, 23);

  it('doubles and blanks per GW', () => {
    expect(cal.map((g) => [g.gw, g.doubles, g.blanks])).toEqual([
      [20, [], []],
      [21, [1, 3], []],
      [22, [], [3, 4]],
      [23, [], []], // مفيش ماتشات متسجلة خالص = مش بلانك (لسه متحددتش)
    ]);
  });

  it('ideas: BB/TC at the biggest double, FH needs a big blank', () => {
    const ideas = chipIdeas(cal, [
      { name: 'bboost', stopEvent: 38, startEvent: 20 },
      { name: 'freehit', stopEvent: 38, startEvent: 20 },
      { name: '3xc', stopEvent: 19 },
    ]);
    expect(ideas[0]).toMatchObject({ chip: 'bboost', gw: 21 });
    expect(ideas[1]).toMatchObject({ chip: 'freehit', gw: null });
    expect(ideas[2]).toMatchObject({ chip: '3xc', gw: null });
  });
});
