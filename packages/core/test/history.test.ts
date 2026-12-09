import { describe, expect, it } from 'vitest';
import { backtest, buildSeason, parseCsv, randomSquads, teamAt } from '../src/index';

const fixtures = `code,event,finished,finished_provisional,id,kickoff_time,team_a,team_a_score,team_h,team_h_score,stats
1,1,True,True,1,2024-08-16T19:00:00Z,2,1,1,2,"[{'identifier': 'goals_scored', 'a': [], 'h': [{'value': 1, 'element': 10}]}]"
2,2,True,True,2,2024-08-23T19:00:00Z,1,0,2,0,"[]"
3,3,False,False,3,2024-08-30T19:00:00Z,1,,2,,"[]"
`;
const teams = `id,name,short_name,strength
1,Alpha,ALP,4
2,Beta,BET,2
`;
const playersRaw = `id,web_name,team,element_type,penalties_order,corners_and_indirect_freekicks_order,direct_freekicks_order
10,Striker,2,4,1,,
20,Keeper,1,1,,,
30,Mover,2,3,,2,1
99,Boss,1,5,,,
`;
const merged = `name,position,element,fixture,minutes,starts,goals_scored,assists,clean_sheets,goals_conceded,saves,bonus,bps,yellow_cards,red_cards,expected_goals,expected_assists,total_points,was_home,selected,defensive_contribution,GW
Striker,FWD,10,1,90,1,1,0,0,2,0,3,30,0,0,0.8,0.1,8,True,1000,3,1
Keeper,GK,20,1,90,1,0,0,0,1,4,0,20,0,0,0,0,3,False,500,0,1
Mover,MID,30,1,20,0,0,0,0,0,0,0,5,0,0,0.1,0.2,1,False,10,12,1
Mover,MID,30,2,90,1,0,1,1,0,0,1,25,1,0,0.2,0.4,6,True,10,13,2
Boss,AM,99,1,90,1,0,0,0,0,0,0,0,0,0,0,0,2,True,10,0,1
`;

describe('history: CSV and season conversion (vaastav format)', () => {
  it('reads quoted cells with commas inside', () => {
    const r = parseCsv(fixtures);
    expect(r).toHaveLength(3);
    expect(r[0]!.stats).toContain("'goals_scored'");
    expect(r[0]!.team_h).toBe('1');
  });

  const s = buildSeason('test', { mergedGw: merged, fixtures, playersRaw, teams });

  it('builds player rows per GW with the team from the fixture, not the season-end team', () => {
    expect(s.players.map((p) => p.id).sort()).toEqual([10, 20, 30]); // المساعد المدرب (AM) برا
    const g1 = new Map(s.gws[1]!.map((r) => [r.id, r]));
    expect(g1.get(10)).toMatchObject({ min: 90, st: 1, gs: 1, bn: 3, xg: 0.8, pts: 8, fx: 1, app: 1, m60: 1 });
    expect(g1.get(30)).toMatchObject({ min: 20, st: 0, app: 1, m60: 0, dch: 1 });
    // Striker لعب home في ماتش 1 (team_h = 1)، مع إن فريقه آخر الموسم 2
    expect(s.teamByGw[1]![10]).toBe(1);
    expect(s.teamByGw[2]![30]).toBe(2);
    expect(s.ownByGw[1]![10]).toBe(1000);
  });

  it('builds team matches from finished fixtures with xG from players', () => {
    expect(s.teams).toHaveLength(4);
    const home = s.teams.find((m) => m.fixture === 1 && m.home)!;
    expect(home).toMatchObject({ team: 1, opp: 2, gf: 2, ga: 1 });
    expect(home.xgf).toBeCloseTo(0.8);
    expect(s.hasXg).toBe(true);
    expect(s.hasDc).toBe(true);
    expect(s.prior![1]!.att).toBeGreaterThan(s.prior![2]!.att);
    expect(s.setPieces[10]).toEqual({ pen: 1, corner: null, dfk: null });
  });

  it('player team at prediction time = last team he played for before that GW', () => {
    expect(teamAt(s, 10, 2, 2)).toBe(1);
    expect(teamAt(s, 30, 3, 9)).toBe(2);
    expect(teamAt({ ...s, teamByGw: undefined }, 30, 3, 9)).toBe(9);
  });

  it('backtest runs on a converted season and reports captain points', () => {
    const r = backtest(s, 2, 2, {}, { squads: 5 });
    expect(r.captain.model.gws).toBeLessThanOrEqual(1);
  });
});

describe('random squads (captain metric)', () => {
  it('2/5/5/3 and at most 3 from a team, same seed = same squads', () => {
    const pool = [] as { team: number; type: number; own: number }[];
    for (let t = 1; t <= 10; t++) for (const type of [1, 2, 2, 3, 3, 4]) pool.push({ team: t, type, own: t * 10 });
    const a = randomSquads(pool, 20, 7);
    expect(a).toEqual(randomSquads(pool, 20, 7));
    for (const sq of a) {
      expect(sq).toHaveLength(15);
      const byType = [1, 2, 3, 4].map((ty) => sq.filter((i) => pool[i]!.type === ty).length);
      expect(byType).toEqual([2, 5, 5, 3]);
      const per = new Map<number, number>();
      for (const i of sq) per.set(pool[i]!.team, (per.get(pool[i]!.team) ?? 0) + 1);
      expect(Math.max(...per.values())).toBeLessThanOrEqual(3);
    }
  });
});
