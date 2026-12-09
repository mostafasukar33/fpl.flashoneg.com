import { describe, expect, it } from 'vitest';
import { buildFixturesAlert, compactStats, expandStats, fdrScore, fdrTable, fixtureChanges, type Fixture, type TeamStrength } from '../src';

const fx = (id: number, event: number | null, home: number, away: number): Fixture => ({ id, event, kickoff: event ? `2026-12-${10 + (event % 10)}T15:00:00Z` : null, home, away, hs: null, as: null, finished: false });

describe('fixture changes (notification 8)', () => {
  const base = [fx(1, 15, 1, 2), fx(2, 15, 3, 4), fx(3, 16, 2, 1), fx(4, 16, 4, 3)];

  it('no change → nothing', () => {
    expect(fixtureChanges(base, base, [15, 16])).toEqual([]);
  });

  it('postponed fixture → postponed + two blanks', () => {
    const next = base.filter((f) => f.id !== 2);
    const c = fixtureChanges(base, next, [15, 16]);
    expect(c).toContainEqual({ kind: 'postponed', fixture: { home: 3, away: 4, from: 15, to: null } });
    expect(c.filter((x) => x.kind === 'blank').map((x) => x.team).sort()).toEqual([3, 4]);
    expect(c).toHaveLength(3);
  });

  it('rescheduled into another GW → moved + double + blank', () => {
    const next = base.map((f) => (f.id === 2 ? { ...f, event: 16 } : f));
    const c = fixtureChanges(base, next, [15, 16]);
    expect(c).toContainEqual({ kind: 'moved', fixture: { home: 3, away: 4, from: 15, to: 16 } });
    expect(c.filter((x) => x.kind === 'double').map((x) => `${x.team}:${x.gw}`).sort()).toEqual(['3:16', '4:16']);
    expect(c.filter((x) => x.kind === 'blank').map((x) => `${x.team}:${x.gw}`).sort()).toEqual(['3:15', '4:15']);
  });

  it('a postponed fixture gets a date → moved from null + double', () => {
    const prev = base;
    const next = [...base, fx(9, 16, 1, 3)];
    const c = fixtureChanges(prev, next, [15, 16]);
    expect(c).toContainEqual({ kind: 'moved', fixture: { home: 1, away: 3, from: null, to: 16 } });
    expect(c.filter((x) => x.kind === 'double').map((x) => x.team).sort()).toEqual([1, 3]);
  });

  it('gameweeks outside the shared horizon are ignored', () => {
    const next = [...base.filter((f) => f.event !== 15), fx(5, 17, 1, 2)];
    expect(fixtureChanges(base, next, [16])).toEqual([]);
  });

  it('alert lists my teams first with a star', () => {
    const next = base.map((f) => (f.id === 2 ? { ...f, event: 16 } : f));
    const c = fixtureChanges(base, next, [15, 16]);
    const names: Record<number, string> = { 1: 'ARS', 2: 'CHE', 3: 'LIV', 4: 'MCI' };
    const a = buildFixturesAlert(c, (id) => names[id]!, new Set([3]))!;
    expect(a.type).toBe('fixtures');
    expect(a.url).toBe('/fdr');
    expect(a.urgency).toBe('high');
    expect(a.title).toContain('دبل وبلانك');
    expect(a.detail!.split('\n')[0]).toMatch(/^⭐/);
    expect(a.detail).toContain('LIV: دبل في الجولة 16');
    expect(a.detail).toContain('LIV × MCI اتنقل من الجولة 15 للجولة 16');
    // نفس التغييرات = نفس المفتاح (مايتبعتش مرتين)
    expect(buildFixturesAlert(c, (id) => names[id]!, new Set())!.key).toBe(a.key);
    expect(buildFixturesAlert([], (id) => names[id]!, new Set())).toBeNull();
  });
});

describe('FDR from the model', () => {
  const s: TeamStrength = { mu: 0.3, home: 0.2, att: { 1: 0.4, 2: -0.2, 3: 0, 4: 0 }, def: { 1: 0.3, 2: -0.3, 3: 0, 4: 0 }, upTo: 14 };
  const fixtures = [fx(1, 15, 1, 2), fx(2, 15, 3, 4), fx(3, 16, 2, 1), fx(4, 16, 4, 3), fx(5, 16, 3, 1)];

  it('per team per GW, with blanks and doubles', () => {
    const t = fdrTable(s, fixtures, [15, 16], [1, 2, 3, 4]);
    const t1 = t.find((r) => r.team === 1)!;
    expect(t1.gws[0]).toHaveLength(1);
    expect(t1.gws[1]).toHaveLength(2); // دبل
    expect(t1.gws[0]![0]!.home).toBe(true);
    expect(t1.gws[0]![0]!.opp).toBe(2);
    // الفريق القوي في البيت قدام الضعيف: أهداف له أكتر وكلين شيت أعلى
    const g = t1.gws[0]![0]!;
    expect(g.xgFor).toBeGreaterThan(g.xgAgainst);
    expect(g.cs).toBeCloseTo(Math.exp(-g.xgAgainst), 10);
    const t2 = t.find((r) => r.team === 2)!;
    expect(t2.gws[0]![0]!.xgFor).toBeCloseTo(g.xgAgainst, 10);
    // الدبل بيجمع
    expect(fdrScore(t1, 2, 'att')).toBeCloseTo(t1.gws.flat().reduce((a, x) => a + x.xgFor, 0), 10);
    expect(fdrScore(t1, 2, 'att')).toBeGreaterThan(fdrScore(t.find((r) => r.team === 4)!, 2, 'att'));
  });
});

describe('player stats rows', () => {
  it('compact and expand round-trip, with nulls and strings', () => {
    const rows = compactStats([
      {
        id: 7, cost_change_start: 3, cost_change_event: -1, transfers_in_event: 1200, transfers_out_event: 50, minutes: 900, starts: 10,
        expected_goals: '4.37', expected_assists: '1.111', defensive_contribution_per_90: 9.876, penalties_order: 1, corners_and_indirect_freekicks_order: null,
        price_change_projections: [{ offset: 0, projected_percent: '104.6', likelihood: 3 }], points_per_game: '6.2', goals_scored: 5, assists: 2, clean_sheets: 3, bonus: 8, selected_rank: 12,
      },
      { id: 8 },
    ]);
    const m = expandStats(rows);
    expect(m.get(7)).toMatchObject({ costChangeStart: 3, costChangeEvent: -1, transfersIn: 1200, xg: 4.37, xa: 1.11, dc90: 9.88, penOrder: 1, cornerOrder: null, priceLikelihood: 3, pricePct: 105, ppg: 6.2 });
    expect(m.get(8)).toMatchObject({ minutes: 0, xg: 0, penOrder: null, priceLikelihood: 0 });
  });
});
